import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Loader2, RotateCcw, Maximize2, Grid, Eye, Box } from 'lucide-react'
import { cn } from '../lib/utils'

export interface ModelGeometryProps {
  length_mm: number | null
  width_mm: number | null
  height_mm: number | null
  volume_cm3: number | null
  surface_area_cm2: number | null
}

export type ModelFileType = 'stl' | 'obj' | 'glb' | 'gltf' | 'step_stl'

interface Props {
  fileUrl: string
  fileName: string
  fileType: ModelFileType
  onPropertiesExtracted?: (props: ModelGeometryProps) => void
}

function calcVolumeMm3(geo: THREE.BufferGeometry): number {
  const pos = geo.attributes.position as THREE.BufferAttribute
  if (!pos) return 0
  let vol = 0
  const v1 = new THREE.Vector3()
  const v2 = new THREE.Vector3()
  const v3 = new THREE.Vector3()
  for (let i = 0; i < pos.count; i += 3) {
    v1.fromBufferAttribute(pos, i)
    v2.fromBufferAttribute(pos, i + 1)
    v3.fromBufferAttribute(pos, i + 2)
    vol += v1.dot(v2.clone().cross(v3)) / 6
  }
  return Math.abs(vol)
}

function calcSurfaceAreaMm2(geo: THREE.BufferGeometry): number {
  const pos = geo.attributes.position as THREE.BufferAttribute
  if (!pos) return 0
  let area = 0
  const tri = new THREE.Triangle()
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i)
    b.fromBufferAttribute(pos, i + 1)
    c.fromBufferAttribute(pos, i + 2)
    tri.set(a, b, c)
    area += tri.getArea()
  }
  return area
}

type RenderMode = 'shaded' | 'wireframe' | 'xray'
type ViewPreset = 'iso' | 'front' | 'top' | 'right'

export default function ModelViewer3D({ fileUrl, fileName, fileType, onPropertiesExtracted }: Props) {
  const mountRef      = useRef<HTMLDivElement>(null)
  const rendererRef   = useRef<THREE.WebGLRenderer | null>(null)
  const sceneRef      = useRef<THREE.Scene | null>(null)
  const cameraRef     = useRef<THREE.PerspectiveCamera | null>(null)
  const controlsRef   = useRef<InstanceType<typeof OrbitControls> | null>(null)
  const meshRef       = useRef<THREE.Mesh | THREE.Group | null>(null)
  const frameRef      = useRef<number>(0)

  const [loading, setLoading]     = useState(true)
  const [error, setError]         = useState<string | null>(null)
  const [renderMode, setRenderMode] = useState<RenderMode>('shaded')

  // Setup Three.js scene
  useEffect(() => {
    if (!mountRef.current) return
    const el = mountRef.current
    const w = el.clientWidth || 600
    const h = el.clientHeight || 420

    const scene    = new THREE.Scene()
    scene.background = new THREE.Color(0xf4f6f9)
    sceneRef.current = scene

    const camera = new THREE.PerspectiveCamera(45, w / h, 0.01, 50000)
    camera.position.set(100, 80, 150)
    cameraRef.current = camera

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setSize(w, h)
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    el.appendChild(renderer.domElement)
    rendererRef.current = renderer

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controlsRef.current = controls

    // Lights
    const ambient = new THREE.AmbientLight(0xffffff, 0.6)
    scene.add(ambient)
    const dir = new THREE.DirectionalLight(0xffffff, 0.9)
    dir.position.set(200, 300, 200)
    dir.castShadow = true
    scene.add(dir)
    const fill = new THREE.DirectionalLight(0xddeeff, 0.3)
    fill.position.set(-100, -100, -100)
    scene.add(fill)

    // Grid
    const grid = new THREE.GridHelper(500, 20, 0xcccccc, 0xe8e8e8)
    scene.add(grid)

    // Animation loop
    const animate = () => {
      frameRef.current = requestAnimationFrame(animate)
      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    // Resize
    const ro = new ResizeObserver(() => {
      const nw = el.clientWidth
      const nh = el.clientHeight
      camera.aspect = nw / nh
      camera.updateProjectionMatrix()
      renderer.setSize(nw, nh)
    })
    ro.observe(el)

    return () => {
      cancelAnimationFrame(frameRef.current)
      ro.disconnect()
      renderer.dispose()
      if (el.contains(renderer.domElement)) el.removeChild(renderer.domElement)
    }
  }, [])

  // Load model
  useEffect(() => {
    if (!sceneRef.current || !cameraRef.current || !controlsRef.current) return
    setLoading(true)
    setError(null)

    // Remove previous mesh
    if (meshRef.current) {
      sceneRef.current.remove(meshRef.current)
      meshRef.current = null
    }

    const scene   = sceneRef.current
    const camera  = cameraRef.current
    const controls = controlsRef.current

    const onGeometryLoaded = (geometry: THREE.BufferGeometry) => {
      geometry.computeVertexNormals()
      geometry.computeBoundingBox()

      const bbox = geometry.boundingBox!
      const size = new THREE.Vector3()
      bbox.getSize(size)
      const center = new THREE.Vector3()
      bbox.getCenter(center)

      const vol_mm3 = calcVolumeMm3(geometry)
      const sa_mm2  = calcSurfaceAreaMm2(geometry)

      onPropertiesExtracted?.({
        length_mm:       parseFloat(size.x.toFixed(3)),
        width_mm:        parseFloat(size.y.toFixed(3)),
        height_mm:       parseFloat(size.z.toFixed(3)),
        volume_cm3:      parseFloat((vol_mm3 / 1000).toFixed(4)),
        surface_area_cm2: parseFloat((sa_mm2 / 100).toFixed(4)),
      })

      const material = new THREE.MeshPhongMaterial({ color: 0x4a90e2, shininess: 60, specular: 0x444444 })
      const mesh = new THREE.Mesh(geometry, material)
      mesh.castShadow = true
      mesh.receiveShadow = true
      scene.add(mesh)
      meshRef.current = mesh

      // Fit camera to object
      const maxDim = Math.max(size.x, size.y, size.z)
      const dist = maxDim * 2.2
      camera.position.set(center.x + dist * 0.6, center.y + dist * 0.5, center.z + dist * 0.8)
      camera.lookAt(center)
      controls.target.copy(center)
      controls.update()
      setLoading(false)
    }

    const onError = (e: unknown) => {
      console.error('Model load error', e)
      setError('Failed to load model. The file may be corrupted or in an unsupported format.')
      setLoading(false)
    }

    const ft = fileType === 'step_stl' ? 'stl' : fileType

    if (ft === 'stl') {
      const loader = new STLLoader()
      loader.load(fileUrl, onGeometryLoaded, undefined, onError)
    } else if (ft === 'obj') {
      const loader = new OBJLoader()
      loader.load(fileUrl, (group) => {
        const meshes: THREE.Mesh[] = []
        group.traverse(c => { if ((c as THREE.Mesh).isMesh) meshes.push(c as THREE.Mesh) })
        if (meshes.length === 0) { onError('No meshes found'); return }
        // Merge for property calculation
        const geo = meshes[0].geometry as THREE.BufferGeometry
        onGeometryLoaded(geo)
        scene.add(group)
        meshRef.current = group
        // Remove the mesh we added in onGeometryLoaded since we add the full group
        // Actually onGeometryLoaded adds a mesh — remove it
        const added = meshRef.current
        if (added && added !== group) scene.remove(added)
      }, undefined, onError)
    } else if (ft === 'glb' || ft === 'gltf') {
      const loader = new GLTFLoader()
      loader.load(fileUrl, (gltf) => {
        const meshes: THREE.Mesh[] = []
        gltf.scene.traverse(c => { if ((c as THREE.Mesh).isMesh) meshes.push(c as THREE.Mesh) })
        if (meshes.length === 0) { onError('No meshes found'); return }
        const geo = meshes[0].geometry as THREE.BufferGeometry
        onGeometryLoaded(geo)
        scene.add(gltf.scene)
        meshRef.current = gltf.scene as unknown as THREE.Group
      }, undefined, onError)
    } else {
      onError('Unsupported file type for 3D preview')
    }
  }, [fileUrl, fileType, onPropertiesExtracted])

  // Apply render mode
  useEffect(() => {
    if (!meshRef.current) return
    meshRef.current.traverse(c => {
      const mesh = c as THREE.Mesh
      if (!mesh.isMesh) return
      const mat = mesh.material as THREE.MeshPhongMaterial
      if (renderMode === 'wireframe') {
        mat.wireframe = true
        mat.transparent = false
        mat.opacity = 1
      } else if (renderMode === 'xray') {
        mat.wireframe = false
        mat.transparent = true
        mat.opacity = 0.25
      } else {
        mat.wireframe = false
        mat.transparent = false
        mat.opacity = 1
      }
      mat.needsUpdate = true
    })
  }, [renderMode])

  const setView = (preset: ViewPreset) => {
    if (!cameraRef.current || !controlsRef.current || !meshRef.current) return
    const box = new THREE.Box3().setFromObject(meshRef.current)
    const center = new THREE.Vector3()
    box.getCenter(center)
    const size = new THREE.Vector3()
    box.getSize(size)
    const dist = Math.max(size.x, size.y, size.z) * 2.2
    const cam = cameraRef.current
    if (preset === 'front')   cam.position.set(center.x, center.y, center.z + dist)
    else if (preset === 'top')   cam.position.set(center.x, center.y + dist, center.z)
    else if (preset === 'right') cam.position.set(center.x + dist, center.y, center.z)
    else                         cam.position.set(center.x + dist * 0.6, center.y + dist * 0.5, center.z + dist * 0.8)
    cam.lookAt(center)
    controlsRef.current.target.copy(center)
    controlsRef.current.update()
  }

  const resetView = () => setView('iso')

  return (
    <div className="relative w-full h-full bg-[#f4f6f9] rounded-xl overflow-hidden">
      {/* Toolbar */}
      <div className="absolute top-2 left-2 right-2 z-10 flex items-center gap-1 flex-wrap">
        {/* View presets */}
        <div className="flex gap-1 bg-white/90 backdrop-blur rounded-lg shadow-sm border border-[#e5e8ef] p-1">
          {(['iso', 'front', 'top', 'right'] as ViewPreset[]).map(v => (
            <button key={v} onClick={() => setView(v)}
              className="px-2 py-1 text-xs font-medium rounded text-[#4a5568] hover:bg-[#f0f4ff] hover:text-[#1e2d4e] capitalize transition-colors">
              {v === 'iso' ? 'ISO' : v.charAt(0).toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
        {/* Render mode */}
        <div className="flex gap-1 bg-white/90 backdrop-blur rounded-lg shadow-sm border border-[#e5e8ef] p-1">
          {(['shaded', 'wireframe', 'xray'] as RenderMode[]).map(m => (
            <button key={m} onClick={() => setRenderMode(m)}
              className={cn(
                'px-2 py-1 text-xs font-medium rounded capitalize transition-colors',
                renderMode === m ? 'bg-[#1e2d4e] text-white' : 'text-[#4a5568] hover:bg-[#f0f4ff] hover:text-[#1e2d4e]',
              )}>
              {m === 'xray' ? 'X-Ray' : m.charAt(0).toUpperCase() + m.slice(1)}
            </button>
          ))}
        </div>
        <button onClick={resetView}
          className="p-1.5 bg-white/90 backdrop-blur rounded-lg shadow-sm border border-[#e5e8ef] text-[#4a5568] hover:text-[#1e2d4e] transition-colors" title="Reset view">
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* File label */}
      <div className="absolute bottom-2 left-2 z-10 flex items-center gap-1.5 bg-white/80 backdrop-blur rounded-md px-2 py-1 shadow-sm border border-[#e5e8ef]">
        <Box className="w-3 h-3 text-[#e85c1a]" />
        <span className="text-xs text-[#4a5568] font-medium truncate max-w-[180px]">{fileName}</span>
      </div>

      {/* Loading overlay */}
      {loading && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#f4f6f9]">
          <Loader2 className="w-8 h-8 text-[#e85c1a] animate-spin mb-3" />
          <p className="text-sm text-[#4a5568] font-medium">Loading 3D model…</p>
          <p className="text-xs text-[#9aa3b2] mt-1">Computing geometry properties</p>
        </div>
      )}

      {/* Error overlay */}
      {error && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#f4f6f9] p-6 text-center">
          <div className="w-12 h-12 rounded-xl bg-red-50 flex items-center justify-center mb-3">
            <Box className="w-6 h-6 text-red-400" />
          </div>
          <p className="text-sm font-semibold text-[#1e2d4e] mb-1">Preview unavailable</p>
          <p className="text-xs text-[#9aa3b2]">{error}</p>
        </div>
      )}

      {/* Three.js mount */}
      <div ref={mountRef} className="w-full h-full" />
    </div>
  )
}
