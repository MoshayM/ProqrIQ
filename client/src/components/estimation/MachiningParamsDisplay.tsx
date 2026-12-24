import React, { useState, useMemo, useCallback } from 'react'
import { ChevronDown, ChevronUp, Settings2, ExternalLink, Info } from 'lucide-react'
import { cn } from '../../lib/utils'

// ─── Parameter metadata ───────────────────────────────────────────────────────
// Maps the AI-returned param key → { full label, abbreviation, unit, tooltip }
interface ParamMeta {
  label:   string
  abbrev?: string
  unit?:   string
  tip:     string
  numeric: boolean        // false → display-only (string fields like milling_axes)
  min?:    number
  step?:   number
}

const META: Record<string, ParamMeta> = {
  milling_axes: {
    label: 'Milling Axes', numeric: false,
    tip: '3-axis = X/Y/Z simultaneous movement. 5-axis adds rotary axes for complex surfaces without repositioning.',
  },
  num_setups: {
    label: 'Number of Setups', unit: 'setups', numeric: true, min: 1, step: 1,
    tip: 'How many times the workpiece is repositioned/re-fixtured during this operation.',
  },
  tool_diameter_mm: {
    label: 'Tool Diameter', abbrev: 'D', unit: 'mm', numeric: true, min: 0.1, step: 0.5,
    tip: 'Milling cutter diameter. Determines spindle speed: n = 1000 × vc / (π × D). Larger D → slower RPM.',
  },
  num_teeth: {
    label: 'Number of Teeth', abbrev: 'z', unit: 'teeth', numeric: true, min: 1, step: 1,
    tip: 'Cutting edges on the milling tool. More teeth → higher table feed (Vf = fz × z × n) but lighter chip load per tooth.',
  },
  max_cutting_depth_ap_mm: {
    label: 'Axial Depth of Cut', abbrev: 'ap', unit: 'mm', numeric: true, min: 0.01, step: 0.1,
    tip: 'Depth removed per pass along the tool axis. Larger ap = more material per pass but higher power. Affects number of depth passes needed.',
  },
  feed_per_tooth_fz_mm: {
    label: 'Feed per Tooth', abbrev: 'fz', unit: 'mm/tooth', numeric: true, min: 0.001, step: 0.005,
    tip: 'Chip load per cutting edge. Lower fz → better finish, longer CT. Formula: Table feed Vf = fz × z × n.',
  },
  cutting_speed_vc_m_min: {
    label: 'Cutting Speed', abbrev: 'vc', unit: 'm/min', numeric: true, min: 1, step: 5,
    tip: 'Surface velocity of the cutting edge. Higher vc = faster removal but accelerated tool wear. Spindle RPM = 1000 × vc / (π × D).',
  },
  cutting_width_factor_pct: {
    label: 'Cutting Width Factor', abbrev: 'cwf', unit: '%', numeric: true, min: 1, step: 5,
    tip: 'Radial engagement as a % of tool diameter (ae = cwf × D / 100). 100% = full-width slot; 50% = half engagement. Determines width passes needed.',
  },
  shear_strength_mpa: {
    label: 'Shear Strength', unit: 'MPa', numeric: true, min: 0,
    tip: 'Material shear strength used to estimate cutting force and torque. Used for power requirement check only, not CT.',
  },
  feature_length_mm: {
    label: 'Feature Length', abbrev: 'L', unit: 'mm', numeric: true, min: 0.1, step: 1,
    tip: 'Length of the milled surface along the tool feed direction.',
  },
  feature_width_mm: {
    label: 'Feature Width', abbrev: 'W', unit: 'mm', numeric: true, min: 0.1, step: 1,
    tip: 'Width perpendicular to feed. Determines width passes: n_w = ⌈W / ae⌉.',
  },
  feature_depth_mm: {
    label: 'Total Feature Depth', unit: 'mm', numeric: true, min: 0.01, step: 0.5,
    tip: 'Full depth of the feature. Combined with ap, sets depth passes: n_d = ⌈depth / ap⌉.',
  },
  operations_count: {
    label: 'Number of Operations', abbrev: 'Ops', numeric: true, min: 1, step: 1,
    tip: 'Count of identical features machined (e.g. 4 holes = 4 Ops). Total CT = per-feature CT × Ops.',
  },
  tool_move_time_s: {
    label: 'Tool Move Time', unit: 's', numeric: true, min: 0, step: 0.1,
    tip: 'Rapid traverse time to position tool before cutting. Constant overhead per step, independent of feature size.',
  },
  // Turning
  min_diameter_mm: {
    label: 'Min. Diameter', abbrev: 'D min', unit: 'mm', numeric: true, min: 0, step: 0.5,
    tip: 'Smallest diameter in this turning pass — the final turned surface.',
  },
  max_diameter_mm: {
    label: 'Max. Diameter', abbrev: 'D max', unit: 'mm', numeric: true, min: 0.1, step: 0.5,
    tip: 'Largest diameter. Used to compute conservative (lowest) RPM: n = 1000 × vc / (π × D max).',
  },
  horizontal_length_mm: {
    label: 'Turning Length', abbrev: 'L', unit: 'mm', numeric: true, min: 0.1, step: 1,
    tip: 'Axial distance the tool travels. CT ∝ L / (n × fn).',
  },
  feed_per_rev_fn_mm: {
    label: 'Feed Rate per Revolution', abbrev: 'fn', unit: 'mm/rev', numeric: true, min: 0.01, step: 0.01,
    tip: 'Tool advance per spindle revolution. Lower fn → better finish but longer CT. Typical: 0.1–0.5 mm/rev for turning.',
  },
  max_layer_width_mm: {
    label: 'Max. Layer Width', unit: 'mm', numeric: true, min: 0.05, step: 0.1,
    tip: 'Maximum radial stock removed per pass. Determines pass count: passes = radial_stock / layer_width.',
  },
  // Drilling / Boring / Reaming
  hole_diameter_mm: {
    label: 'Hole Diameter', abbrev: 'D', unit: 'mm', numeric: true, min: 0.1, step: 0.5,
    tip: 'Nominal hole diameter. Sets drill RPM: n = 1000 × vc / (π × D).',
  },
  hole_depth_mm: {
    label: 'Hole Depth', abbrev: 'L', unit: 'mm', numeric: true, min: 0.1, step: 1,
    tip: 'Total drilling depth including point breakthrough allowance.',
  },
  nose_angle_deg: {
    label: 'Drill Nose Angle', unit: '°', numeric: true, min: 60, step: 1,
    tip: 'Drill point angle. Standard HSS: 118°; carbide: 140°. Used to compute tip length correction for effective depth.',
  },
  bore_diameter_mm: {
    label: 'Bore Diameter', abbrev: 'D', unit: 'mm', numeric: true, min: 0.1, step: 0.5,
    tip: 'Internal diameter being bored. Determines boring bar RPM.',
  },
  bore_length_mm: {
    label: 'Bore Length', abbrev: 'L', unit: 'mm', numeric: true, min: 0.1, step: 1,
    tip: 'Depth of bore feature. CT = L / (n × fn) per pass.',
  },
  // Tapping
  tap_diameter_mm: {
    label: 'Tap Diameter', abbrev: 'D', unit: 'mm', numeric: true, min: 1, step: 0.5,
    tip: 'Nominal thread diameter (e.g. M6 = 6 mm). Sets tapping RPM.',
  },
  thread_pitch_mm: {
    label: 'Thread Pitch', unit: 'mm', numeric: true, min: 0.1, step: 0.05,
    tip: 'Distance between thread crests. M6 coarse = 1.0 mm. Synchronised feed: Vf = pitch × n.',
  },
  thread_length_mm: {
    label: 'Thread Depth', abbrev: 'L', unit: 'mm', numeric: true, min: 0.1, step: 1,
    tip: 'Engaged thread length. CT includes forward + reverse stroke: CT = 2 × L / Vf per hole.',
  },
  // Grinding
  workpiece_diameter_mm: {
    label: 'Workpiece Diameter', abbrev: 'D', unit: 'mm', numeric: true, min: 0.1, step: 1,
    tip: 'Diameter of the workpiece being ground. Used to compute workpiece RPM.',
  },
  workpiece_length_mm: {
    label: 'Workpiece Length', abbrev: 'L', unit: 'mm', numeric: true, min: 0.1, step: 1,
    tip: 'Length of surface to grind.',
  },
  cutting_speed_grinding_m_sec: {
    label: 'Grinding Wheel Speed', abbrev: 'vc', unit: 'm/s', numeric: true, min: 1, step: 1,
    tip: 'Peripheral speed of the grinding wheel. Typical range: 20–60 m/s.',
  },
  num_cuts: {
    label: 'Number of Cuts', numeric: true, min: 1, step: 1,
    tip: 'Number of grinding passes (rough + semi-finish + finish).',
  },
  grinding_wheel_width_mm: {
    label: 'Wheel Width', unit: 'mm', numeric: true, min: 1, step: 1,
    tip: 'Width of the grinding wheel. Affects axial coverage per pass.',
  },
  feature_description: {
    label: 'Feature Description', numeric: false,
    tip: 'AI-generated description of the machined feature.',
  },
  subtype: { label: 'Operation Subtype', numeric: false, tip: 'Specific variant of the operation.' },
  category: { label: 'Category', numeric: false, tip: 'Machining category.' },
}

const CATEGORY_LABEL: Record<string, string> = {
  milling: 'Milling', turning: 'Turning', drilling: 'Drilling',
  reaming: 'Reaming', boring: 'Boring', tapping: 'Thread Tapping',
  grinding: 'Grinding', other: 'Other',
}

const CATEGORY_COLORS: Record<string, string> = {
  milling:  'bg-blue-100 text-blue-800',
  turning:  'bg-orange-100 text-orange-800',
  drilling: 'bg-green-100 text-green-800',
  reaming:  'bg-teal-100 text-teal-800',
  boring:   'bg-cyan-100 text-cyan-800',
  tapping:  'bg-lime-100 text-lime-800',
  grinding: 'bg-purple-100 text-purple-800',
  other:    'bg-gray-100 text-gray-700',
}

// Keys shown per category, in display order
const CATEGORY_KEYS: Record<string, string[]> = {
  milling: [
    'milling_axes', 'num_setups', 'tool_diameter_mm', 'num_teeth',
    'cutting_speed_vc_m_min', 'feed_per_tooth_fz_mm',
    'max_cutting_depth_ap_mm', 'cutting_width_factor_pct',
    'feature_length_mm', 'feature_width_mm', 'feature_depth_mm',
    'operations_count', 'tool_move_time_s',
  ],
  turning: [
    'min_diameter_mm', 'max_diameter_mm', 'horizontal_length_mm',
    'cutting_speed_vc_m_min', 'feed_per_rev_fn_mm', 'max_layer_width_mm',
    'operations_count', 'tool_move_time_s',
  ],
  drilling: [
    'hole_diameter_mm', 'hole_depth_mm',
    'cutting_speed_vc_m_min', 'feed_per_rev_fn_mm',
    'nose_angle_deg', 'operations_count', 'tool_move_time_s',
  ],
  reaming: [
    'hole_diameter_mm', 'hole_depth_mm',
    'cutting_speed_vc_m_min', 'feed_per_rev_fn_mm',
    'operations_count',
  ],
  boring: [
    'bore_diameter_mm', 'bore_length_mm',
    'cutting_speed_vc_m_min', 'feed_per_rev_fn_mm',
    'nose_angle_deg', 'operations_count', 'tool_move_time_s',
  ],
  tapping: [
    'tap_diameter_mm', 'thread_pitch_mm', 'thread_length_mm',
    'cutting_speed_vc_m_min', 'operations_count', 'tool_move_time_s',
  ],
  grinding: [
    'workpiece_diameter_mm', 'workpiece_length_mm',
    'cutting_speed_grinding_m_sec', 'num_cuts', 'grinding_wheel_width_mm',
    'operations_count',
  ],
}

// ─── Inline physics formulas (AI key format) ──────────────────────────────────
interface CTResult { ct_min: number | null; n_rpm: number | null; vf: number | null }

function computeInlineCT(category: string, p: Record<string, number>): CTResult {
  const { PI } = Math
  const toRPM = (vc: number, D: number) => D > 0 && vc > 0 ? (1000 * vc) / (PI * D) : null
  const v = (k: string, def = 0) => p[k] ?? def

  switch (category) {
    case 'turning': {
      const vc  = v('cutting_speed_vc_m_min', 280)
      const fn  = v('feed_per_rev_fn_mm', 0.3)
      const D   = v('max_diameter_mm') || v('min_diameter_mm') || 50
      const L   = v('horizontal_length_mm', 50)
      const lw  = v('max_layer_width_mm', 2)
      const ops = Math.max(1, v('operations_count', 1))
      const tmv = v('tool_move_time_s', 1)
      const Dmin = v('min_diameter_mm', 0)
      const n = toRPM(vc, D); if (!n || fn <= 0) return { ct_min: null, n_rpm: n, vf: null }
      const vf = fn * n
      const radial = Math.max(0, (D - Dmin) / 2)
      const passes = radial > 0 && lw > 0 ? Math.ceil(radial / lw) : 1
      const ct = (vf > 0 ? L * passes * ops / vf : 0) + tmv / 60
      return { ct_min: ct, n_rpm: n, vf }
    }
    case 'milling': {
      const vc  = v('cutting_speed_vc_m_min', 160)
      const fz  = v('feed_per_tooth_fz_mm', 0.08)
      const D   = v('tool_diameter_mm', 50)
      const z   = Math.max(1, v('num_teeth', 4))
      const ap  = v('max_cutting_depth_ap_mm', 2)
      const cwf = v('cutting_width_factor_pct', 80)
      const L   = v('feature_length_mm', 100)
      const W   = v('feature_width_mm', 100)
      const dep = v('feature_depth_mm', ap)
      const ops = Math.max(1, v('operations_count', 1))
      const tmv = v('tool_move_time_s', 1)
      const n = toRPM(vc, D); if (!n || fz <= 0) return { ct_min: null, n_rpm: n, vf: null }
      const vf = fz * z * n
      const ae = D * (cwf / 100)
      const nw = ae > 0 ? Math.ceil(W / ae) : 1
      const nd = ap > 0 ? Math.ceil(dep / ap) : 1
      const ct = (vf > 0 ? (L + D) * nw * nd / vf : 0) * ops + tmv / 60
      return { ct_min: ct, n_rpm: n, vf }
    }
    case 'drilling': {
      const vc  = v('cutting_speed_vc_m_min', 80)
      const fn  = v('feed_per_rev_fn_mm', 0.1)
      const D   = v('hole_diameter_mm', 8)
      const L   = v('hole_depth_mm', 20)
      const ops = Math.max(1, v('operations_count', 1))
      const tmv = v('tool_move_time_s', 1)
      const na  = v('nose_angle_deg', 118)
      const n = toRPM(vc, D); if (!n || fn <= 0) return { ct_min: null, n_rpm: n, vf: null }
      const vf = fn * n
      const nose = na > 0 ? (D / 2) / Math.tan((na / 2) * PI / 180) : 0
      const ct = (vf > 0 ? (L + nose) * ops / vf : 0) + tmv / 60
      return { ct_min: ct, n_rpm: n, vf }
    }
    case 'reaming': {
      const vc  = v('cutting_speed_vc_m_min', 8)
      const fn  = v('feed_per_rev_fn_mm', 0.3)
      const D   = v('hole_diameter_mm', 12)
      const L   = v('hole_depth_mm', 25)
      const ops = Math.max(1, v('operations_count', 1))
      const n = toRPM(vc, D); if (!n || fn <= 0) return { ct_min: null, n_rpm: n, vf: null }
      const vf = fn * n
      const ct = vf > 0 ? L * ops / vf : 0
      return { ct_min: ct, n_rpm: n, vf }
    }
    case 'boring': {
      const vc  = v('cutting_speed_vc_m_min', 100)
      const fn  = v('feed_per_rev_fn_mm', 0.15)
      const D   = v('bore_diameter_mm', 50)
      const L   = v('bore_length_mm', 40)
      const ops = Math.max(1, v('operations_count', 1))
      const tmv = v('tool_move_time_s', 2)
      const n = toRPM(vc, D); if (!n || fn <= 0) return { ct_min: null, n_rpm: n, vf: null }
      const vf = fn * n
      const ct = (vf > 0 ? L * ops / vf : 0) + tmv / 60
      return { ct_min: ct, n_rpm: n, vf }
    }
    case 'tapping': {
      const vc    = v('cutting_speed_vc_m_min', 15)
      const D     = v('tap_diameter_mm', 6)
      const pitch = v('thread_pitch_mm', 1)
      const L     = v('thread_length_mm', 15)
      const ops   = Math.max(1, v('operations_count', 1))
      const tmv   = v('tool_move_time_s', 1)
      const n = toRPM(vc, D); if (!n || pitch <= 0) return { ct_min: null, n_rpm: n, vf: null }
      const vf = pitch * n
      const ct = (vf > 0 ? 2 * L * ops / vf : 0) + tmv / 60
      return { ct_min: ct, n_rpm: n, vf }
    }
    default:
      return { ct_min: null, n_rpm: null, vf: null }
  }
}

// ─── Tooltip component ────────────────────────────────────────────────────────
function Tip({ text }: { text: string }) {
  return (
    <span className="relative inline-flex items-center group/tip ml-0.5 cursor-help">
      <Info className="w-3 h-3 text-gray-400 hover:text-blue-500 transition-colors flex-shrink-0" />
      <span className={cn(
        'pointer-events-none absolute left-0 bottom-5 z-30 w-56 bg-[#1e2d4e] text-white text-[10px]',
        'leading-snug px-2.5 py-2 rounded-lg shadow-xl opacity-0 group-hover/tip:opacity-100',
        'transition-opacity duration-150',
      )}>
        {text}
      </span>
    </span>
  )
}

// ─── Editable param row ───────────────────────────────────────────────────────
interface ParamRowProps {
  paramKey: string
  value:    number
  original: number | null
  onChange: (k: string, v: number) => void
}

function ParamRow({ paramKey, value, original, onChange }: ParamRowProps) {
  const [raw, setRaw] = useState<string | null>(null)
  const meta = META[paramKey]
  if (!meta || !meta.numeric) return null

  const edited = original != null && Math.abs(value - original) > 0.0001

  return (
    <div className="flex items-center justify-between gap-2 py-1 group/row">
      {/* Label side */}
      <div className="flex items-center gap-1 min-w-0">
        <span className="text-xs text-gray-600 truncate">{meta.label}</span>
        {meta.abbrev && (
          <span className="text-[9px] font-mono font-bold text-gray-400 bg-gray-100 px-1 rounded flex-shrink-0">
            {meta.abbrev}
          </span>
        )}
        <Tip text={meta.tip} />
      </div>
      {/* Value side */}
      <div className="flex items-center gap-1 flex-shrink-0">
        {edited && (
          <button
            onClick={() => { if (original != null) onChange(paramKey, original) }}
            title={`Reset to AI value: ${original}`}
            className="text-[9px] text-[#e85c1a] hover:underline flex-shrink-0"
          >
            ({original})
          </button>
        )}
        <div className="relative">
          <input
            type="number"
            value={raw ?? value}
            min={meta.min}
            step={meta.step ?? 1}
            onChange={e => setRaw(e.target.value)}
            onBlur={e => {
              const n = parseFloat(e.target.value)
              if (!isNaN(n)) onChange(paramKey, n)
              setRaw(null)
            }}
            className={cn(
              'w-20 text-right border-0 border-b border-dashed bg-transparent font-mono text-xs',
              'focus:outline-none px-0 transition-colors',
              edited
                ? 'border-[#e85c1a] text-[#e85c1a]'
                : 'border-[#aab4c4] text-[#1e2d4e] focus:border-[#e85c1a]',
            )}
          />
        </div>
        {meta.unit && <span className="text-[10px] text-gray-400 w-12 flex-shrink-0">{meta.unit}</span>}
      </div>
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────
interface Props {
  params:         Record<string, unknown> | null | undefined
  ctSec:          number | null | undefined
  onCTChange?:   (ctMin: number) => void
  onConfigureClick?: () => void
}

function toNum(v: unknown): number | null {
  if (v == null) return null
  const n = Number(v)
  return isNaN(n) ? null : n
}

export function MachiningParamsDisplay({ params, ctSec, onCTChange, onConfigureClick }: Props) {
  const [open, setOpen] = React.useState(true)

  const category = String(params?.category ?? 'other')
  const subtype  = String(params?.subtype  ?? '')
  const feature  = params?.feature_description as string | null | undefined

  // ── Editable local state (numeric params only) ─────────────────────────────
  const initNums = useCallback(() => {
    if (!params) return {} as Record<string, number>
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(params)) {
      const n = toNum(v)
      if (n != null) out[k] = n
    }
    return out
  }, [params])

  const [nums, setNums] = useState<Record<string, number>>(initNums)

  const setParam = useCallback((key: string, val: number) => {
    setNums(prev => {
      const next = { ...prev, [key]: val }
      // Trigger CT recalculation
      const res = computeInlineCT(category, next)
      if (res.ct_min != null && onCTChange) onCTChange(res.ct_min)
      return next
    })
  }, [category, onCTChange])

  // ── Live-computed CT ───────────────────────────────────────────────────────
  const live = useMemo(() => computeInlineCT(category, nums), [category, nums])

  const aiCtMin  = ctSec != null ? ctSec / 60 : null
  const liveCtMin = live.ct_min

  const displayedCtMin = liveCtMin ?? aiCtMin
  const ctChanged = liveCtMin != null && aiCtMin != null && Math.abs(liveCtMin - aiCtMin) > 0.001

  if (!params) return null

  const catLabel  = CATEGORY_LABEL[category]  ?? category
  const catColor  = CATEGORY_COLORS[category] ?? CATEGORY_COLORS.other
  const displayKeys = CATEGORY_KEYS[category] ?? []

  return (
    <div className="mt-2.5 border border-dashed border-[#e5e8ef] rounded-lg overflow-hidden">
      {/* ── Header ── */}
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-3 py-2 bg-[#fafbfc] hover:bg-[#f5f6f8] transition-colors"
      >
        <div className="flex items-center gap-2 flex-wrap">
          <Settings2 className="w-3.5 h-3.5 text-gray-500" />
          {open ? <ChevronUp className="w-3 h-3 text-gray-400" /> : <ChevronDown className="w-3 h-3 text-gray-400" />}
          <span className="text-xs text-gray-600 font-medium">Machining Parameters</span>
          <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full ${catColor}`}>
            {catLabel}
          </span>
          {subtype && subtype !== category && (
            <span className="text-[9px] text-gray-500 italic">{subtype.replace(/_/g, ' ')}</span>
          )}
        </div>
        {displayedCtMin != null && (
          <span className={cn(
            'font-mono text-xs font-bold flex-shrink-0 ml-2',
            ctChanged ? 'text-[#e85c1a]' : 'text-[#9aa3b2]',
          )}>
            {displayedCtMin < 1 ? `${(displayedCtMin * 60).toFixed(1)} s` : `${displayedCtMin.toFixed(3)} min`}
            {ctChanged && <span className="ml-1 text-[9px] font-normal">(edited)</span>}
          </span>
        )}
      </button>

      {open && (
        <div className="px-3 pb-3 pt-1.5 bg-white space-y-1">
          {/* Feature description */}
          {feature && (
            <p className="text-xs text-gray-500 italic mb-1.5">{feature}</p>
          )}

          {/* String-only params (milling_axes, etc.) shown as read-only chips */}
          {(['milling_axes'] as const).map(k => {
            const v = params[k]
            if (v == null) return null
            const m = META[k]
            return (
              <div key={k} className="flex items-center gap-1 pb-1 border-b border-[#f0f2f5]">
                <span className="text-xs text-gray-600">{m?.label ?? k}</span>
                <Tip text={m?.tip ?? ''} />
                <span className="ml-auto font-mono text-xs font-semibold text-[#1e2d4e] bg-gray-100 px-1.5 py-0.5 rounded">
                  {String(v)}
                </span>
              </div>
            )
          })}

          {/* Numeric params — editable */}
          <div className="divide-y divide-[#f5f6f8]">
            {displayKeys.filter(k => k !== 'milling_axes' && META[k]?.numeric !== false && nums[k] != null).map(k => (
              <ParamRow
                key={k}
                paramKey={k}
                value={nums[k]}
                original={toNum(params[k]) }
                onChange={setParam}
              />
            ))}
          </div>

          {/* Live computed outputs */}
          <div className={cn(
            'mt-2 rounded-lg px-2.5 py-2 border',
            ctChanged ? 'bg-orange-50 border-orange-200' : 'bg-[#fafbfc] border-[#e5e8ef]',
          )}>
            <p className="text-[9px] font-bold text-gray-500 uppercase tracking-wide mb-1.5">
              Computed from parameters above
            </p>
            <div className="grid grid-cols-3 gap-2">
              {live.n_rpm != null && (
                <div>
                  <div className="text-[9px] text-gray-400">Spindle speed</div>
                  <div className="font-mono text-xs font-semibold text-[#1e2d4e]">
                    {live.n_rpm.toFixed(0)} rpm
                  </div>
                </div>
              )}
              {live.vf != null && (
                <div>
                  <div className="text-[9px] text-gray-400">Feed rate (Vf)</div>
                  <div className="font-mono text-xs font-semibold text-[#1e2d4e]">
                    {live.vf.toFixed(1)} mm/min
                  </div>
                </div>
              )}
              {displayedCtMin != null && (
                <div>
                  <div className="text-[9px] text-gray-400">
                    Cycle time {liveCtMin != null ? '(live)' : '(AI)'}
                  </div>
                  <div className={cn(
                    'font-mono text-xs font-bold',
                    ctChanged ? 'text-[#e85c1a]' : 'text-[#1e2d4e]',
                  )}>
                    {displayedCtMin < 1
                      ? `${(displayedCtMin * 60).toFixed(2)} s`
                      : `${displayedCtMin.toFixed(3)} min`}
                  </div>
                </div>
              )}
            </div>
            {ctChanged && (
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-[9px] text-orange-700">
                  Changed from AI: {aiCtMin?.toFixed(3)} min → {liveCtMin?.toFixed(3)} min
                </span>
                <button
                  onClick={() => {
                    setNums(initNums())
                    if (aiCtMin != null && onCTChange) onCTChange(aiCtMin)
                  }}
                  className="text-[9px] text-orange-600 hover:underline"
                >
                  Reset params
                </button>
              </div>
            )}
          </div>

          {/* Configure in modal */}
          {onConfigureClick && (
            <button
              onClick={onConfigureClick}
              className="flex items-center gap-1.5 text-xs text-[#1e2d4e] hover:text-[#e85c1a] transition-colors font-medium mt-1 pt-1"
            >
              <ExternalLink className="w-3 h-3" />
              Full parameter editor &amp; operation gallery
            </button>
          )}
        </div>
      )}
    </div>
  )
}
