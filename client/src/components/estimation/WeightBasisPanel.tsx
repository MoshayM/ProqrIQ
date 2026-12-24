import React from 'react'
import { ChevronDown, ChevronUp, Scale } from 'lucide-react'
import type { AIWeightCalc, DrawingAnalysisResult, AIMaterialBreakdown } from '@shared/types'

interface Props {
  weightCalc?: AIWeightCalc | null
  drawingAnalysis?: DrawingAnalysisResult | null
  materialBreakdowns?: AIMaterialBreakdown[]
  /** net_weight_g the user entered in Step 2 — used to show "User confirmed" badge */
  userNetWeightG?: number | null
}

// Standard material densities (g/cm³)
const DENSITY_MAP: Record<string, number> = {
  // Steel
  'dc01': 7.85, 's235': 7.85, 's275': 7.85, 's355': 7.85,
  'c45': 7.85, '42crmo4': 7.85, '16mncr5': 7.85,
  '1.4301': 7.90, '1.4571': 7.95, '1.4404': 7.95, '304': 7.90, '316': 7.95,
  'steel': 7.85,
  // Aluminium
  '6061': 2.70, '7075': 2.81, 'alsi12': 2.65, 'a380': 2.74,
  'alsi9cu3': 2.75, 'en-aw-6082': 2.70, 'aluminium': 2.70, 'aluminum': 2.70,
  // Copper / Brass
  'brass': 8.50, 'cu': 8.90, 'copper': 8.90, 'cuzn37': 8.44,
  // Plastics
  'abs': 1.05, 'abs-gf30': 1.20, 'pa6': 1.14, 'pa66': 1.14, 'pa-gf30': 1.35,
  'pom': 1.42, 'pc': 1.20, 'pp': 0.90, 'pe': 0.95, 'pbt': 1.31,
  'peek': 1.32, 'pps': 1.35, 'plastic': 1.10,
  // Cast iron
  'gg20': 7.20, 'gg25': 7.25, 'cast iron': 7.25,
  // Titanium
  'ti6al4v': 4.43, 'titanium': 4.50,
}

function lookupDensity(grade: string | null | undefined): { density: number; label: string } {
  if (!grade) return { density: 7.85, label: 'Steel (assumed)' }
  const key = grade.toLowerCase().replace(/[^a-z0-9]/g, '')
  for (const [k, v] of Object.entries(DENSITY_MAP)) {
    if (key.includes(k.replace(/[^a-z0-9]/g, ''))) return { density: v, label: grade }
  }
  // Guess by prefix
  if (key.startsWith('al') || key.includes('alum')) return { density: 2.70, label: `${grade} (Al assumed)` }
  if (key.startsWith('ti')) return { density: 4.50, label: `${grade} (Ti assumed)` }
  if (key.startsWith('pa') || key === 'pom' || key === 'abs' || key === 'pc') return { density: 1.14, label: `${grade} (Plastic assumed)` }
  return { density: 7.85, label: `${grade} (Steel assumed)` }
}

function deriveWeightCalc(
  da: DrawingAnalysisResult,
  mb: AIMaterialBreakdown[],
): AIWeightCalc | null {
  const dim = da.dimensions_json
  if (!dim) return null

  const { density, label } = lookupDensity(da.material_grade ?? mb[0]?.material_grade)

  let volume_cm3: number | null = null
  let volume_formula = ''
  const dimensions_used: Record<string, number> = {}

  if (dim.thickness_mm && dim.l_mm && dim.w_mm) {
    // Sheet / flat part
    volume_cm3 = (dim.l_mm * dim.w_mm * dim.thickness_mm) / 1000
    volume_formula = `L(${dim.l_mm}) × W(${dim.w_mm}) × t(${dim.thickness_mm}) mm`
    dimensions_used['l_mm'] = dim.l_mm
    dimensions_used['w_mm'] = dim.w_mm
    dimensions_used['thickness_mm'] = dim.thickness_mm
  } else if (dim.diameter_mm && dim.h_mm) {
    // Cylindrical
    volume_cm3 = (Math.PI / 4 * dim.diameter_mm ** 2 * dim.h_mm) / 1000
    volume_formula = `π/4 × D²(${dim.diameter_mm}) × H(${dim.h_mm}) mm`
    dimensions_used['diameter_mm'] = dim.diameter_mm
    dimensions_used['h_mm'] = dim.h_mm
  } else if (dim.l_mm && dim.w_mm && dim.h_mm) {
    // Block
    volume_cm3 = (dim.l_mm * dim.w_mm * dim.h_mm) / 1000
    volume_formula = `L(${dim.l_mm}) × W(${dim.w_mm}) × H(${dim.h_mm}) mm`
    dimensions_used['l_mm'] = dim.l_mm
    dimensions_used['w_mm'] = dim.w_mm
    dimensions_used['h_mm'] = dim.h_mm
  } else if (dim.diameter_mm && dim.l_mm) {
    volume_cm3 = (Math.PI / 4 * dim.diameter_mm ** 2 * dim.l_mm) / 1000
    volume_formula = `π/4 × D²(${dim.diameter_mm}) × L(${dim.l_mm}) mm`
    dimensions_used['diameter_mm'] = dim.diameter_mm
    dimensions_used['l_mm'] = dim.l_mm
  }

  if (!volume_cm3) return null

  const gross_weight_g = volume_cm3 * density
  const scrap_pct = mb[0]?.scrap_pct ?? null
  const net_weight_g = da.net_weight_g ?? (scrap_pct != null
    ? gross_weight_g / (1 + scrap_pct / 100)
    : gross_weight_g)

  return {
    method: 'volume_x_density',
    dimensions_used,
    volume_formula,
    volume_cm3: parseFloat(volume_cm3.toFixed(3)),
    density_material: label,
    density_g_cm3: density,
    gross_weight_g: parseFloat(gross_weight_g.toFixed(2)),
    scrap_allowance_pct: scrap_pct,
    net_weight_g: parseFloat(net_weight_g.toFixed(2)),
    note: da.net_weight_g
      ? `AI-reported net weight ${da.net_weight_g.toFixed(1)} g. Volume derived from bounding box.`
      : 'Client-side estimate from drawing dimensions × material density.',
  }
}

function fmt(n: number | null | undefined, dp = 2): string {
  if (n == null) return '—'
  return n.toFixed(dp)
}

export function WeightBasisPanel({ weightCalc, drawingAnalysis, materialBreakdowns, userNetWeightG }: Props) {
  const [open, setOpen] = React.useState(false)

  const wc = weightCalc
    ?? (drawingAnalysis ? deriveWeightCalc(drawingAnalysis, materialBreakdowns ?? []) : null)

  if (!wc) return null

  const isClientDerived = !weightCalc

  // Detect whether the displayed weight came from user's Step 2 manual entry
  const isUserConfirmed = !isClientDerived && (
    // AI preserved the method as confirmed/user
    (wc.method?.toLowerCase().includes('confirm') || wc.method?.toLowerCase().includes('user')) ||
    // net weight matches what user entered in Step 2 (within 1g)
    (userNetWeightG != null && wc.net_weight_g != null && Math.abs(wc.net_weight_g - userNetWeightG) < 1)
  )

  return (
    <div className="border-t border-[#e5e8ef]">
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-4 py-2.5 bg-blue-50/60 hover:bg-blue-50 transition-colors"
      >
        <div className="flex items-center gap-2 flex-wrap">
          {open ? <ChevronUp className="w-3.5 h-3.5 text-[#9aa3b2]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#9aa3b2]" />}
          <Scale className="w-3.5 h-3.5 text-blue-600" />
          <span className="text-xs font-semibold text-[#1e2d4e] uppercase tracking-wide">
            Weight Calculation Basis
          </span>
          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 font-semibold">
            mass = volume × density
          </span>
          {isUserConfirmed && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-green-100 text-green-700 font-semibold">
              ✓ User confirmed
            </span>
          )}
          {!isUserConfirmed && !isClientDerived && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700 font-semibold">
              AI derived
            </span>
          )}
          {isClientDerived && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 font-semibold">
              estimated from drawing dims
            </span>
          )}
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
              <span className="text-gray-500 w-36 flex-shrink-0">Volume</span>
              <span className="text-gray-400 flex-1 font-mono text-center px-2 text-[10px]">
                {wc.volume_formula}
              </span>
              <span className="font-mono font-semibold w-28 text-right text-[#1e2d4e]">
                {fmt(wc.volume_cm3, 2)} cm³
              </span>
            </div>

            <div className="flex items-center justify-between py-0.5 text-xs">
              <span className="text-gray-500 w-36 flex-shrink-0">Material density</span>
              <span className="text-gray-400 flex-1 font-mono text-center px-2 text-[10px] truncate">
                {wc.density_material ?? '—'}
              </span>
              <span className="font-mono font-semibold w-28 text-right text-[#1e2d4e]">
                {fmt(wc.density_g_cm3, 2)} g/cm³
              </span>
            </div>

            <div className="border-t border-[#e5e8ef] my-1" />

            <div className="flex items-center justify-between py-0.5 text-xs">
              <span className="text-gray-500 w-36 flex-shrink-0">Gross weight</span>
              <span className="text-gray-400 flex-1 font-mono text-center px-2 text-[10px]">
                {wc.volume_cm3 != null && wc.density_g_cm3 != null
                  ? `${fmt(wc.volume_cm3, 2)} cm³ × ${wc.density_g_cm3} g/cm³`
                  : ''}
              </span>
              <span className="font-mono font-semibold w-28 text-right text-[#1e2d4e]">
                {fmt(wc.gross_weight_g, 1)} g
              </span>
            </div>

            {(wc.scrap_allowance_pct ?? 0) > 0 && (
              <div className="flex items-center justify-between py-0.5 text-xs">
                <span className="text-gray-500 w-36 flex-shrink-0">Machining stock</span>
                <span className="text-gray-400 flex-1 font-mono text-center px-2 text-[10px]">
                  Material removed (CNC allowance)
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
