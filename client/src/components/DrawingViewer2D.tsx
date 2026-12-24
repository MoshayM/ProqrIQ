import React, { useEffect, useRef, useState, useCallback } from 'react'
import { Loader2, ZoomIn, ZoomOut, RotateCcw, FileText, Image } from 'lucide-react'
import { cn } from '../lib/utils'

interface Props {
  fileUrl: string
  fileName: string
  fileType: 'pdf' | 'image' | 'dxf'
}

// Simple pan/zoom canvas wrapper for image files
function ImageViewer({ src, alt }: { src: string; alt: string }) {
  const canvasRef   = useRef<HTMLCanvasElement>(null)
  const imgRef      = useRef<HTMLImageElement | null>(null)
  const stateRef    = useRef({ scale: 1, ox: 0, oy: 0, dragging: false, lastX: 0, lastY: 0 })
  const [loaded, setLoaded] = useState(false)

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const img    = imgRef.current
    if (!canvas || !img) return
    const ctx = canvas.getContext('2d')!
    const { scale, ox, oy } = stateRef.current
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.save()
    ctx.translate(ox, oy)
    ctx.scale(scale, scale)
    ctx.drawImage(img, 0, 0)
    ctx.restore()
  }, [])

  useEffect(() => {
    const img = new window.Image()
    img.onload = () => {
      imgRef.current = img
      const canvas = canvasRef.current
      if (canvas) {
        canvas.width  = canvas.offsetWidth  || 800
        canvas.height = canvas.offsetHeight || 600
        // Fit
        const sx = canvas.width  / img.width
        const sy = canvas.height / img.height
        const s = Math.min(sx, sy, 1) * 0.9
        stateRef.current.scale = s
        stateRef.current.ox    = (canvas.width  - img.width  * s) / 2
        stateRef.current.oy    = (canvas.height - img.height * s) / 2
        draw()
        setLoaded(true)
      }
    }
    img.src = src
  }, [src, draw])

  const zoom = (factor: number) => {
    stateRef.current.scale *= factor
    draw()
  }

  const reset = () => {
    const canvas = canvasRef.current
    const img    = imgRef.current
    if (!canvas || !img) return
    const sx = canvas.width  / img.width
    const sy = canvas.height / img.height
    const s = Math.min(sx, sy, 1) * 0.9
    stateRef.current.scale = s
    stateRef.current.ox    = (canvas.width  - img.width  * s) / 2
    stateRef.current.oy    = (canvas.height - img.height * s) / 2
    draw()
  }

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault()
    const factor = e.deltaY < 0 ? 1.1 : 0.9
    stateRef.current.scale *= factor
    draw()
  }

  const onMouseDown = (e: React.MouseEvent) => {
    stateRef.current.dragging = true
    stateRef.current.lastX = e.clientX
    stateRef.current.lastY = e.clientY
  }

  const onMouseMove = (e: React.MouseEvent) => {
    if (!stateRef.current.dragging) return
    stateRef.current.ox += e.clientX - stateRef.current.lastX
    stateRef.current.oy += e.clientY - stateRef.current.lastY
    stateRef.current.lastX = e.clientX
    stateRef.current.lastY = e.clientY
    draw()
  }

  const onMouseUp = () => { stateRef.current.dragging = false }

  return (
    <div className="relative w-full h-full">
      <canvas
        ref={canvasRef}
        className="w-full h-full cursor-grab active:cursor-grabbing bg-[#f0f4ff]"
        onWheel={onWheel}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
      />
      {loaded && (
        <div className="absolute top-2 right-2 flex gap-1">
          <button onClick={() => zoom(1.2)} className="p-1.5 bg-white/90 rounded shadow-sm border border-[#e5e8ef] text-[#4a5568] hover:text-[#1e2d4e]" title="Zoom in"><ZoomIn className="w-3.5 h-3.5" /></button>
          <button onClick={() => zoom(0.8)} className="p-1.5 bg-white/90 rounded shadow-sm border border-[#e5e8ef] text-[#4a5568] hover:text-[#1e2d4e]" title="Zoom out"><ZoomOut className="w-3.5 h-3.5" /></button>
          <button onClick={reset}           className="p-1.5 bg-white/90 rounded shadow-sm border border-[#e5e8ef] text-[#4a5568] hover:text-[#1e2d4e]" title="Fit"><RotateCcw className="w-3.5 h-3.5" /></button>
        </div>
      )}
    </div>
  )
}

// PDF viewer — renders pages via pdfjs-dist
function PDFViewer({ fileUrl }: { fileUrl: string }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [loading, setLoading]     = useState(true)
  const [error, setError]         = useState<string | null>(null)
  const [pageCount, setPageCount] = useState(0)
  const [curPage, setCurPage]     = useState(1)
  const [scale, setScale]         = useState(1.4)
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)

    async function load() {
      try {
        const pdfjs = await import('pdfjs-dist')
        // Set workerSrc to CDN to avoid bundling issues
        if (!pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjs.version}/pdf.worker.min.mjs`
        }
        const pdf = await pdfjs.getDocument({ url: fileUrl }).promise
        if (cancelled) return
        setPageCount(pdf.numPages)
        setLoading(false)
        // Render first page immediately
        await renderPage(pdf, 1, scale)
      } catch (e) {
        if (!cancelled) setError('Could not render PDF. ' + (e as Error).message)
        setLoading(false)
      }
    }

    async function renderPage(pdf: unknown, pageNum: number, s: number) {
      if (!containerRef.current) return
      const pdfDoc = pdf as { getPage: (n: number) => Promise<unknown>; numPages: number }
      const page  = await pdfDoc.getPage(pageNum) as {
        getViewport: (o: { scale: number }) => { width: number; height: number }
        render: (ctx: unknown) => { promise: Promise<void>; cancel: () => void }
      }
      const viewport = page.getViewport({ scale: s })
      const canvas   = containerRef.current.querySelector('canvas') as HTMLCanvasElement | null
        ?? document.createElement('canvas')

      canvas.width  = viewport.width
      canvas.height = viewport.height
      canvas.style.width  = '100%'
      canvas.style.maxWidth = `${viewport.width}px`
      if (!containerRef.current.contains(canvas)) containerRef.current.appendChild(canvas)

      const ctx = canvas.getContext('2d')!
      if (renderTaskRef.current) renderTaskRef.current.cancel()
      const task = page.render({ canvasContext: ctx, viewport })
      renderTaskRef.current = task as { cancel: () => void }
      await task.promise
    }

    load()
    return () => { cancelled = true }
  }, [fileUrl, scale])

  return (
    <div className="relative w-full h-full overflow-auto bg-[#e8ecf5]">
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Loader2 className="w-7 h-7 text-[#e85c1a] animate-spin" />
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
          <FileText className="w-8 h-8 text-[#9aa3b2] mb-2" />
          <p className="text-sm text-[#4a5568]">{error}</p>
        </div>
      )}
      {/* Controls */}
      {!loading && !error && (
        <div className="sticky top-2 z-10 flex items-center gap-2 justify-center mb-2">
          <div className="flex items-center gap-1 bg-white/95 rounded-lg shadow border border-[#e5e8ef] px-2 py-1">
            <button onClick={() => setScale(s => Math.max(0.5, s - 0.2))} className="p-1 text-[#4a5568] hover:text-[#1e2d4e]"><ZoomOut className="w-3.5 h-3.5" /></button>
            <span className="text-xs font-medium text-[#4a5568] w-10 text-center">{Math.round(scale * 100)}%</span>
            <button onClick={() => setScale(s => Math.min(4, s + 0.2))}   className="p-1 text-[#4a5568] hover:text-[#1e2d4e]"><ZoomIn className="w-3.5 h-3.5" /></button>
            <span className="text-xs text-[#9aa3b2] ml-2">Page {curPage}/{pageCount}</span>
            {pageCount > 1 && (<>
              <button onClick={() => setCurPage(p => Math.max(1, p - 1))} disabled={curPage <= 1} className="px-1.5 text-xs text-[#4a5568] hover:text-[#1e2d4e] disabled:opacity-30">‹</button>
              <button onClick={() => setCurPage(p => Math.min(pageCount, p + 1))} disabled={curPage >= pageCount} className="px-1.5 text-xs text-[#4a5568] hover:text-[#1e2d4e] disabled:opacity-30">›</button>
            </>)}
          </div>
        </div>
      )}
      <div ref={containerRef} className="flex justify-center px-4 pb-4" />
    </div>
  )
}

// DXF viewer — parse entity geometry and render to canvas
function DXFViewer({ fileUrl }: { fileUrl: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [loading, setLoading]  = useState(true)
  const [error, setError]      = useState<string | null>(null)
  const stateRef = useRef({ scale: 1, ox: 0, oy: 0, dragging: false, lastX: 0, lastY: 0 })

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)

    async function load() {
      try {
        const res  = await fetch(fileUrl)
        const text = await res.text()
        if (cancelled) return

        const DxfParser = (await import('dxf-parser')).default
        const parser = new DxfParser()
        const dxf    = parser.parseSync(text)
        if (cancelled) return

        const canvas = canvasRef.current
        if (!canvas) return
        const W = canvas.offsetWidth  || 800
        const H = canvas.offsetHeight || 600
        canvas.width  = W
        canvas.height = H

        // Collect all points to determine bounds
        type Pt = [number, number]
        const lines: [Pt, Pt][] = []
        const circles: { cx: number; cy: number; r: number }[] = []
        const arcs:    { cx: number; cy: number; r: number; sa: number; ea: number }[] = []

        const entities = (dxf as unknown as { entities?: { type: string; vertices?: {x:number;y:number}[]; center?: {x:number;y:number}; radius?: number; startAngle?: number; endAngle?: number; x?: number; y?: number; x2?: number; y2?: number }[] })?.entities ?? []
        for (const e of entities) {
          if (e.type === 'LINE') {
            if (e.vertices && e.vertices.length >= 2) {
              lines.push([[e.vertices[0].x, e.vertices[0].y], [e.vertices[1].x, e.vertices[1].y]])
            } else if (e.x !== undefined && e.x2 !== undefined) {
              lines.push([[e.x!, e.y!], [e.x2!, (e as unknown as { y2: number }).y2]])
            }
          } else if (e.type === 'CIRCLE' && e.center && e.radius) {
            circles.push({ cx: e.center.x, cy: e.center.y, r: e.radius })
          } else if (e.type === 'ARC' && e.center && e.radius) {
            arcs.push({ cx: e.center.x, cy: e.center.y, r: e.radius, sa: ((e.startAngle ?? 0) * Math.PI) / 180, ea: ((e.endAngle ?? 360) * Math.PI) / 180 })
          } else if (e.type === 'LWPOLYLINE' || e.type === 'POLYLINE') {
            const verts = e.vertices ?? []
            for (let i = 0; i < verts.length - 1; i++) {
              lines.push([[verts[i].x, verts[i].y], [verts[i + 1].x, verts[i + 1].y]])
            }
          }
        }

        // Determine bounds
        let minX =  Infinity, maxX = -Infinity, minY =  Infinity, maxY = -Infinity
        const updateBounds = (x: number, y: number) => {
          if (x < minX) minX = x; if (x > maxX) maxX = x
          if (y < minY) minY = y; if (y > maxY) maxY = y
        }
        lines.forEach(([a, b]) => { updateBounds(a[0], a[1]); updateBounds(b[0], b[1]) })
        circles.forEach(c => { updateBounds(c.cx - c.r, c.cy - c.r); updateBounds(c.cx + c.r, c.cy + c.r) })
        arcs.forEach(a => { updateBounds(a.cx - a.r, a.cy - a.r); updateBounds(a.cx + a.r, a.cy + a.r) })

        if (!isFinite(minX)) { setError('No geometry found in DXF'); setLoading(false); return }

        const dw = maxX - minX || 1
        const dh = maxY - minY || 1
        const pad = 0.1
        const sx = (W * (1 - 2 * pad)) / dw
        const sy = (H * (1 - 2 * pad)) / dh
        const s = Math.min(sx, sy)
        const ox = W * pad - minX * s + ((W * (1 - 2 * pad) - dw * s) / 2)
        const oy = H * pad + maxY * s + ((H * (1 - 2 * pad) - dh * s) / 2)
        stateRef.current.scale = s
        stateRef.current.ox = ox
        stateRef.current.oy = oy

        const drawAll = () => {
          const { scale, ox: oox, oy: ooy } = stateRef.current
          const ctx = canvas.getContext('2d')!
          ctx.clearRect(0, 0, W, H)
          ctx.fillStyle = '#f8f9ff'
          ctx.fillRect(0, 0, W, H)
          ctx.strokeStyle = '#1e2d4e'
          ctx.lineWidth = 1
          ctx.beginPath()
          for (const [a, b] of lines) {
            ctx.moveTo(a[0] * scale + oox, -a[1] * scale + ooy)
            ctx.lineTo(b[0] * scale + oox, -b[1] * scale + ooy)
          }
          ctx.stroke()
          for (const c of circles) {
            ctx.beginPath()
            ctx.arc(c.cx * scale + oox, -c.cy * scale + ooy, c.r * scale, 0, Math.PI * 2)
            ctx.stroke()
          }
          for (const a of arcs) {
            ctx.beginPath()
            ctx.arc(a.cx * scale + oox, -a.cy * scale + ooy, a.r * scale, -a.ea, -a.sa)
            ctx.stroke()
          }
        }

        stateRef.current.scale = s
        stateRef.current.ox = ox
        stateRef.current.oy = oy
        canvas.dataset.draw = '1'
        ;(canvas as unknown as { _drawAll: () => void })._drawAll = drawAll
        drawAll()
        setLoading(false)
      } catch (e) {
        if (!cancelled) setError('Could not parse DXF: ' + (e as Error).message)
        setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [fileUrl])

  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault()
    stateRef.current.scale *= e.deltaY < 0 ? 1.1 : 0.9
    const canvas = canvasRef.current as unknown as { _drawAll?: () => void } | null
    canvas?._drawAll?.()
  }

  const onMouseDown = (e: React.MouseEvent) => {
    stateRef.current.dragging = true
    stateRef.current.lastX = e.clientX
    stateRef.current.lastY = e.clientY
  }

  const onMouseMove = (e: React.MouseEvent) => {
    if (!stateRef.current.dragging) return
    stateRef.current.ox += e.clientX - stateRef.current.lastX
    stateRef.current.oy += e.clientY - stateRef.current.lastY
    stateRef.current.lastX = e.clientX
    stateRef.current.lastY = e.clientY
    const canvas = canvasRef.current as unknown as { _drawAll?: () => void } | null
    canvas?._drawAll?.()
  }

  const onMouseUp = () => { stateRef.current.dragging = false }

  return (
    <div className="relative w-full h-full">
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#f8f9ff]">
          <Loader2 className="w-7 h-7 text-[#e85c1a] animate-spin" />
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
          <FileText className="w-8 h-8 text-[#9aa3b2] mb-2" />
          <p className="text-sm text-[#4a5568]">{error}</p>
        </div>
      )}
      <canvas
        ref={canvasRef}
        className="w-full h-full cursor-grab active:cursor-grabbing"
        onWheel={onWheel}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
      />
    </div>
  )
}

export default function DrawingViewer2D({ fileUrl, fileName, fileType }: Props) {
  return (
    <div className="relative w-full h-full bg-[#f0f4ff] rounded-xl overflow-hidden">
      {/* File label */}
      <div className="absolute bottom-2 left-2 z-10 flex items-center gap-1.5 bg-white/80 backdrop-blur rounded-md px-2 py-1 shadow-sm border border-[#e5e8ef]">
        {fileType === 'pdf' ? <FileText className="w-3 h-3 text-[#e85c1a]" /> : <Image className="w-3 h-3 text-[#e85c1a]" />}
        <span className="text-xs text-[#4a5568] font-medium truncate max-w-[180px]">{fileName}</span>
        <span className={cn('ml-1 text-[10px] font-semibold uppercase tracking-wide px-1 py-0.5 rounded',
          fileType === 'pdf'   ? 'bg-red-100 text-red-600' :
          fileType === 'dxf'   ? 'bg-blue-100 text-blue-700' :
                                 'bg-green-100 text-green-700'
        )}>{fileType}</span>
      </div>

      {fileType === 'pdf'   && <PDFViewer   fileUrl={fileUrl} />}
      {fileType === 'dxf'   && <DXFViewer   fileUrl={fileUrl} />}
      {fileType === 'image' && <ImageViewer src={fileUrl} alt={fileName} />}
    </div>
  )
}
