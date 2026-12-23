import React from 'react'
import { ChevronDown, ChevronUp, Scale } from 'lucide-react'
import type { AIWeightCalc } from '@shared/types'

interface Props {
  weightCalc?: AIWeightCalc | null
}

function fmt(n: number | null | undefined, dp = 2): string {
  if (n == null) return '—'
  return n.toFixed(dp)
}

export function WeightBasisPanel({ weightCalc }: Props) {
  const [open, setOpen] = React.useState(false)

  if (!weightCalc) return null
  const wc = weightCalc

  return (
    <div className="border-t border-[#e5e8ef]">
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-4 py-2.5 bg-blue-50/60 hover:bg-blue-50 transition-colors"
      >
        <div className="flex items-center gap-2">
          {open ? <ChevronUp className="w-3.5 h-3.5 text-[#9aa3b2]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#9aa3b2]" />}
          <Scale className="w-3.5 h-3.5 text-blue-600" />
          <span className="text-xs font-semibold text-[#1e2d4e] uppercase tracking-wide">
            Weight Calculation Basis
          </span>
          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 font-semibold">
            mass = volume × density
          </span>
        </div>
        {wc.net_weight_g != null && (
          <span className="font-mono text-sm font-semibold text-[#1e2d4e]">
            {fmt(wc.net_weight_g / 1000, 4)} kg
          </span>
        )}
      </button>

      {open && (
        <div className="px-4 py-3 bg-white space-y-3">
          {/* Method + formula */}
          <div className="flex items-center gap-3 text-xs">
            <span className="text-gray-500">Volume method:</span>
            <span className="font-mono font-semibold text-[#1e2d4e] bg-blue-50 px-2 py-0.5 rounded">
              {wc.volume_formula}
            </span>
          </div>

          {/* Drawing dimensions used */}
          {wc.dimensions_used && Object.keys(wc.dimensions_used).length > 0 && (
            <div className="bg-[#f0f4ff] border border-blue-100 rounded-lg px-3 py-2">
              <p className="text-[10px] font-bold text-blue-700 uppercase tracking-wide mb-1.5">
                Dimensions extracted from 2D drawing
              </p>
              <div className="flex flex-wrap gap-x-5 gap-y-1">
                {Object.entries(wc.dimensions_used).map(([key, val]) => (
                  <div key={key} className="flex items-center gap-1 text-xs">
                    <span className="text-gray-500 italic font-mono">
                      {key.replace(/_mm$/, '').replace(/_/g, ' ')}
                    </span>
                    <span className="text-gray-400">=</span>
                    <span className="font-mono font-semibold text-[#1e2d4e]">
                      {val != null ? `${val} mm` : '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Derivation waterfall */}
          <div className="border border-dashed border-[#e5e8ef] rounded-lg px-3 py-2.5 space-y-1 bg-[#fafbfc]">
            <div className="flex items-center justify-between py-0.5 text-xs">
              <span className="text-gray-500 w-32 flex-shrink-0">Volume</span>
              <span className="text-gray-400 flex-1 font-mono text-center px-2 text-[10px]">
                {wc.volume_formula}
              </span>
              <span className="font-mono font-semibold w-28 text-right text-[#1e2d4e]">
                {fmt(wc.volume_cm3, 2)} cm³
              </span>
            </div>

            <div className="flex items-center justify-between py-0.5 text-xs">
              <span className="text-gray-500 w-32 flex-shrink-0">Material density</span>
              <span className="text-gray-400 flex-1 font-mono text-center px-2 text-[10px] truncate">
                {wc.density_material ?? '—'}
              </span>
              <span className="font-mono font-semibold w-28 text-right text-[#1e2d4e]">
                {fmt(wc.density_g_cm3, 2)} g/cm³
              </span>
            </div>

            <div className="border-t border-[#e5e8ef] my-1" />

            <div className="flex items-center justify-between py-0.5 text-xs">
              <span className="text-gray-500 w-32 flex-shrink-0">Gross weight</span>
              <span className="text-gray-400 flex-1 font-mono text-center px-2 text-[10px]">
                {wc.volume_cm3 != null && wc.density_g_cm3 != null
                  ? `${fmt(wc.volume_cm3, 2)} × ${wc.density_g_cm3}`
                  : ''}
              </span>
              <span className="font-mono font-semibold w-28 text-right text-[#1e2d4e]">
                {fmt(wc.gross_weight_g, 1)} g
              </span>
            </div>

            {(wc.scrap_allowance_pct ?? 0) > 0 && (
              <div className="flex items-center justify-between py-0.5 text-xs">
                <span className="text-gray-500 w-32 flex-shrink-0">Machining stock</span>
                <span className="text-gray-400 flex-1 font-mono text-center px-2 text-[10px]">
                  Scrap / material removed
                </span>
                <span className="font-mono font-semibold w-28 text-right text-green-700">
                  −{wc.scrap_allowance_pct}%
                </span>
              </div>
            )}

            <div className="flex justify-between items-center pt-1.5 border-t border-[#1e2d4e]/10">
              <span className="text-xs font-bold text-[#1e2d4e]">Net weight (quoted part)</span>
              <span className="font-mono text-xs font-bold text-[#1e2d4e]">
                {fmt(wc.net_weight_g, 1)} g &nbsp;=&nbsp; {fmt((wc.net_weight_g ?? 0) / 1000, 4)} kg
              </span>
            </div>
          </div>

          {wc.note && (
            <p className="text-[10px] text-gray-400 italic">{wc.note}</p>
          )}
        </div>
      )}
    </div>
  )
}
