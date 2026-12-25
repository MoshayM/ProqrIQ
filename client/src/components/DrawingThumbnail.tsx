import React, { useState, useEffect, useRef, Suspense } from 'react'
import { FileText, Box, Layers, X } from 'lucide-react'
import { cn } from '../lib/utils'
import { type ModelFileType } from './ModelViewer3D'

const DrawingViewer2D = React.lazy(() => import('./DrawingViewer2D'))
const ModelViewer3D   = React.lazy(() => import('./ModelViewer3D'))

type FileCategory = 'image' | 'pdf' | 'dxf' | '3d' | 'cad'

function getCategory(fileName: string): FileCategory {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? ''
  if (['jpg','jpeg','png','webp','tiff','bmp'].includes(ext)) return 'image'
  if (ext === 'pdf')                                           return 'pdf'
  if (ext === 'dxf')                                          return 'dxf'
  if (['stl','obj','glb','gltf'].includes(ext))               return '3d'
  if (['step','stp','iges','igs'].includes(ext))              return 'cad'
  return 'cad'
}

function getModelFileType(fileName: string): ModelFileType {
  const ext = fileName.split('.').pop()?.toLowerCase() ?? ''
  if (ext === 'stl')               return 'stl'
  if (ext === 'obj')               return 'obj'
  if (ext === 'glb')               return 'glb'
  if (ext === 'gltf')              return 'gltf'
  if (['step','stp','iges','igs'].includes(ext)) return 'step_stl'
  return 'stl'
}

interface Props {
  file?: File
  fileUrl?: string
  fileName: string
  size?: 'xs' | 'sm'
}

const BADGE_COLORS: Record<FileCategory, string> = {
  image: 'bg-blue-50 text-blue-700 border-blue-200',
  pdf:   'bg-red-50 text-red-700 border-red-200',
  dxf:   'bg-indigo-50 text-indigo-700 border-indigo-200',
  '3d':  'bg-sky-50 text-sky-700 border-sky-200',
  cad:   'bg-slate-50 text-slate-700 border-slate-200',
}

const EXT_LABELS: Record<FileCategory, string> = {
  image: 'IMG',
  pdf:   'PDF',
  dxf:   'DXF',
  '3d':  '3D',
  cad:   'CAD',
}

export default function DrawingThumbnail({ file, fileUrl, fileName, size = 'xs' }: Props) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)
  const [open, setOpen]       = useState(false)
  const urlRef = useRef<string | null>(null)

  useEffect(() => {
    if (file) {
      const url = URL.createObjectURL(file)
      urlRef.current = url
      setBlobUrl(url)
      return () => { URL.revokeObjectURL(url); urlRef.current = null }
    }
  }, [file])

  const resolvedUrl = blobUrl ?? fileUrl ?? null
  const cat         = getCategory(fileName)
  const isXs        = size === 'xs'

  if (!fileName) return null

  const badgeCls = cn(
    'inline-flex items-center gap-1 border rounded font-semibold select-none cursor-pointer transition-opacity hover:opacity-80',
    BADGE_COLORS[cat],
    isXs ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-xs',
  )

  const imgCls = cn(
    'rounded border border-[#e5e8ef] object-cover cursor-pointer hover:ring-2 hover:ring-brand/40 transition-all',
    isXs ? 'w-10 h-8' : 'w-16 h-12',
  )

  return (
    <>
      {/* Trigger element */}
      {cat === 'image' && resolvedUrl ? (
        <img
          src={resolvedUrl}
          alt={fileName}
          className={imgCls}
          onClick={() => setOpen(true)}
          title={fileName}
        />
      ) : (
        <span className={badgeCls} onClick={() => setOpen(true)} title={fileName}>
          {cat === 'pdf'  ? <FileText className={isXs ? 'w-2.5 h-2.5' : 'w-3 h-3'} /> :
           cat === '3d'   ? <Box      className={isXs ? 'w-2.5 h-2.5' : 'w-3 h-3'} /> :
                            <Layers   className={isXs ? 'w-2.5 h-2.5' : 'w-3 h-3'} />}
          {EXT_LABELS[cat]}
        </span>
      )}

      {/* Modal viewer */}
      {open && resolvedUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="relative bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[85vh] overflow-hidden flex flex-col"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#e5e8ef] flex-shrink-0">
              <span className="text-sm font-medium text-[#0f1729] truncate max-w-xs">{fileName}</span>
              <button
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#f1f3f7] transition-colors text-[#9aa3b2]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden min-h-0">
              <Suspense fallback={<div className="flex items-center justify-center h-64 text-sm text-[#9aa3b2]">Loading viewer…</div>}>
                {(cat === 'image' || cat === 'pdf' || cat === 'dxf') ? (
                  <DrawingViewer2D
                    fileUrl={resolvedUrl}
                    fileName={fileName}
                    fileType={cat === 'dxf' ? 'dxf' : cat === 'pdf' ? 'pdf' : 'image'}
                  />
                ) : (
                  <ModelViewer3D
                    fileUrl={resolvedUrl}
                    fileName={fileName}
                    fileType={getModelFileType(fileName)}
                  />
                )}
              </Suspense>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
