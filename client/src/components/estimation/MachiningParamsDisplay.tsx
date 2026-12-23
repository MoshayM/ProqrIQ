import React from 'react'
import { ChevronDown, ChevronUp, Settings2, ExternalLink } from 'lucide-react'

// Key param display entries per category
interface ParamEntry {
  key: string
  label: string
  unit?: string
}

const CATEGORY_LABEL: Record<string, string> = {
  milling:       'Milling',
  turning:       'Turning',
  drilling:      'Drilling',
  reaming:       'Reaming',
  boring:        'Boring',
  tapping:       'Thread Tapping',
  grinding:      'Grinding',
  gear_hobbing:  'Gear Hobbing',
  gear_broaching:'Gear Broaching',
  other:         'Other',
}

const CATEGORY_COLORS: Record<string, string> = {
  milling:  'bg-blue-100 text-blue-800',
  turning:  'bg-orange-100 text-orange-800',
  drilling: 'bg-green-100 text-green-800',
  reaming:  'bg-teal-100 text-teal-800',
  boring:   'bg-cyan-100 text-cyan-800',
  tapping:  'bg-lime-100 text-lime-800',
  grinding: 'bg-purple-100 text-purple-800',
  gear_hobbing:  'bg-pink-100 text-pink-800',
  gear_broaching:'bg-rose-100 text-rose-800',
  other:    'bg-gray-100 text-gray-700',
}

const KEY_PARAMS: Record<string, ParamEntry[]> = {
  milling: [
    { key: 'milling_axes',           label: 'Axes' },
    { key: 'num_setups',             label: 'Setups' },
    { key: 'tool_diameter_mm',       label: 'Tool Ø',    unit: 'mm' },
    { key: 'num_teeth',              label: 'Teeth',     unit: 'z' },
    { key: 'max_cutting_depth_ap_mm',label: 'ap max',    unit: 'mm' },
    { key: 'feed_per_tooth_fz_mm',   label: 'fz',        unit: 'mm' },
    { key: 'cutting_speed_vc_m_min', label: 'vc',        unit: 'm/min' },
    { key: 'cutting_width_factor_pct',label:'cwf',       unit: '%' },
    { key: 'feature_length_mm',      label: 'Length',    unit: 'mm' },
    { key: 'feature_width_mm',       label: 'Width',     unit: 'mm' },
    { key: 'feature_depth_mm',       label: 'Depth',     unit: 'mm' },
    { key: 'operations_count',       label: 'Ops' },
    { key: 'tool_move_time_s',       label: 'Tool move', unit: 's' },
  ],
  turning: [
    { key: 'min_diameter_mm',        label: 'D min',     unit: 'mm' },
    { key: 'max_diameter_mm',        label: 'D max',     unit: 'mm' },
    { key: 'horizontal_length_mm',   label: 'Length',    unit: 'mm' },
    { key: 'feed_per_rev_fn_mm',     label: 'fn',        unit: 'mm/rev' },
    { key: 'cutting_speed_vc_m_min', label: 'vc',        unit: 'm/min' },
    { key: 'max_layer_width_mm',     label: 'Layer w',   unit: 'mm' },
    { key: 'operations_count',       label: 'Ops' },
    { key: 'tool_move_time_s',       label: 'Tool move', unit: 's' },
  ],
  drilling: [
    { key: 'hole_diameter_mm',       label: 'Hole Ø',    unit: 'mm' },
    { key: 'hole_depth_mm',          label: 'Depth',     unit: 'mm' },
    { key: 'feed_per_rev_fn_mm',     label: 'fn',        unit: 'mm/rev' },
    { key: 'cutting_speed_vc_m_min', label: 'vc',        unit: 'm/min' },
    { key: 'nose_angle_deg',         label: 'Nose angle',unit: '°' },
    { key: 'operations_count',       label: 'Ops' },
    { key: 'tool_move_time_s',       label: 'Tool move', unit: 's' },
  ],
  reaming: [
    { key: 'hole_diameter_mm',       label: 'Ream Ø',    unit: 'mm' },
    { key: 'hole_depth_mm',          label: 'Length',    unit: 'mm' },
    { key: 'feed_per_rev_fn_mm',     label: 'fn',        unit: 'mm/rev' },
    { key: 'cutting_speed_vc_m_min', label: 'vc',        unit: 'm/min' },
    { key: 'operations_count',       label: 'Ops' },
  ],
  boring: [
    { key: 'bore_diameter_mm',       label: 'Bore Ø',    unit: 'mm' },
    { key: 'bore_length_mm',         label: 'Length',    unit: 'mm' },
    { key: 'feed_per_rev_fn_mm',     label: 'fn',        unit: 'mm/rev' },
    { key: 'cutting_speed_vc_m_min', label: 'vc',        unit: 'm/min' },
    { key: 'nose_angle_deg',         label: 'Nose angle',unit: '°' },
    { key: 'operations_count',       label: 'Ops' },
  ],
  tapping: [
    { key: 'tap_diameter_mm',        label: 'Tap Ø',     unit: 'mm' },
    { key: 'thread_pitch_mm',        label: 'Pitch',     unit: 'mm' },
    { key: 'thread_length_mm',       label: 'Length',    unit: 'mm' },
    { key: 'cutting_speed_vc_m_min', label: 'vc',        unit: 'm/min' },
    { key: 'operations_count',       label: 'Ops' },
  ],
  grinding: [
    { key: 'workpiece_diameter_mm',      label: 'Wkpc Ø',   unit: 'mm' },
    { key: 'workpiece_length_mm',        label: 'Wkpc L',   unit: 'mm' },
    { key: 'grinding_wheel_diameter_mm', label: 'Wheel Ø',  unit: 'mm' },
    { key: 'cutting_speed_grinding_m_sec',label:'vc',       unit: 'm/s' },
    { key: 'num_cuts',               label: 'Cuts' },
    { key: 'operations_count',       label: 'Ops' },
  ],
}

interface Props {
  params: Record<string, unknown> | null | undefined
  ctSec: number | null | undefined
  onConfigureClick?: () => void
}

function fmt(v: unknown, unit?: string): string {
  if (v == null) return '—'
  const s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : String(v)
  return unit ? `${s} ${unit}` : s
}

export function MachiningParamsDisplay({ params, ctSec, onConfigureClick }: Props) {
  const [open, setOpen] = React.useState(true)

  if (!params) return null

  const category = (params.category as string) ?? 'other'
  const subtype  = (params.subtype  as string) ?? ''
  const feature  = (params.feature_description as string) ?? null

  const paramDefs = KEY_PARAMS[category] ?? KEY_PARAMS.drilling ?? []
  const visibleParams = paramDefs.filter(p => params[p.key] != null)

  const catLabel   = CATEGORY_LABEL[category]  ?? category
  const catColor   = CATEGORY_COLORS[category] ?? CATEGORY_COLORS.other

  const ctMin = ctSec != null ? ctSec / 60 : null

  return (
    <div className="mt-2.5 border border-dashed border-[#e5e8ef] rounded-lg overflow-hidden">
      {/* Header */}
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-3 py-2 bg-[#fafbfc] hover:bg-[#f5f6f8] transition-colors"
      >
        <div className="flex items-center gap-2 flex-wrap">
          <Settings2 className="w-3.5 h-3.5 text-gray-500" />
          {open ? <ChevronUp className="w-3 h-3 text-gray-400" /> : <ChevronDown className="w-3 h-3 text-gray-400" />}
          <span className="text-xs text-gray-600 font-medium">Machining parameters</span>
          <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full ${catColor}`}>
            {catLabel}
          </span>
          {subtype && subtype !== category && (
            <span className="text-[9px] text-gray-500 italic">{subtype.replace(/_/g, ' ')}</span>
          )}
        </div>
        {ctMin != null && (
          <span className="font-mono text-xs font-bold text-[#e85c1a] flex-shrink-0 ml-2">
            {ctMin < 1 ? `${(ctMin * 60).toFixed(1)} s` : `${ctMin.toFixed(3)} min`}
          </span>
        )}
      </button>

      {open && (
        <div className="px-3 pb-3 pt-1 space-y-2 bg-white">
          {/* Feature description */}
          {feature && (
            <p className="text-xs text-gray-500 italic">{feature}</p>
          )}

          {/* Parameter grid */}
          {visibleParams.length > 0 && (
            <div className="grid grid-cols-3 gap-x-4 gap-y-1.5">
              {visibleParams.map(p => (
                <div key={p.key} className="flex flex-col">
                  <span className="text-[10px] text-gray-400 leading-none">{p.label}</span>
                  <span className="font-mono text-xs font-semibold text-[#1e2d4e] mt-0.5">
                    {fmt(params[p.key], p.unit)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* CT display */}
          {ctMin != null && (
            <div className="bg-orange-50/60 border border-orange-100 rounded px-2.5 py-1.5 flex items-center justify-between text-xs">
              <span className="text-gray-500">AI-computed cycle time</span>
              <span className="font-mono font-bold text-[#e85c1a]">
                {ctMin < 1 ? `${(ctMin * 60).toFixed(2)} s` : `${ctMin.toFixed(3)} min`}
                <span className="font-normal text-gray-500 ml-1">
                  ({(ctMin * 60).toFixed(1)} s)
                </span>
              </span>
            </div>
          )}

          {/* Configure button */}
          {onConfigureClick && (
            <button
              onClick={onConfigureClick}
              className="flex items-center gap-1.5 text-xs text-[#1e2d4e] hover:text-[#e85c1a] transition-colors font-medium mt-1"
            >
              <ExternalLink className="w-3 h-3" />
              Configure machining parameters &amp; recalculate
            </button>
          )}
        </div>
      )}
    </div>
  )
}
