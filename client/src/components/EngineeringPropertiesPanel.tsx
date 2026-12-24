import React, { useMemo } from 'react'
import { Layers, Weight, Box, Ruler, FlaskConical } from 'lucide-react'
import { cn } from '../lib/utils'

export interface EngineeringProps {
  length_mm:        number | null
  width_mm:         number | null
  height_mm:        number | null
  volume_cm3:       number | null
  surface_area_cm2: number | null
  material_density?: number | null   // g/cm³
  material_name?:   string | null
}

interface Props {
  props: EngineeringProps
  onChange?: (p: EngineeringProps) => void
  readOnly?: boolean
  source?: 'extracted' | 'manual' | 'computed'
}

// Density database (g/cm³) for common engineering materials
const MATERIALS: { label: string; density: number }[] = [
  { label: 'Steel (mild)',         density: 7.85  },
  { label: 'Stainless Steel 316',  density: 7.99  },
  { label: 'Aluminium 6061',       density: 2.70  },
  { label: 'Aluminium 7075',       density: 2.81  },
  { label: 'Titanium Ti-6Al-4V',   density: 4.43  },
  { label: 'Copper',               density: 8.96  },
  { label: 'Brass',                density: 8.50  },
  { label: 'ABS Plastic',          density: 1.05  },
  { label: 'PEEK',                 density: 1.32  },
  { label: 'Nylon PA66',           density: 1.14  },
  { label: 'Carbon Fibre (CFRP)',  density: 1.60  },
  { label: 'Cast Iron',            density: 7.20  },
  { label: 'Zinc',                 density: 7.13  },
  { label: 'Magnesium',            density: 1.74  },
  { label: 'Polycarbonate',        density: 1.20  },
]

function fmt(v: number | null | undefined, dec = 2): string {
  if (v == null) return '—'
  return v.toFixed(dec)
}

function InputRow({
  label, value, unit, onChange, icon: Icon, readOnly,
}: {
  label: string; value: number | null; unit: string
  onChange?: (v: number | null) => void; icon?: React.ComponentType<{ className?: string }>; readOnly?: boolean
}) {
  return (
    <div className="flex items-center gap-2">
      {Icon && <Icon className="w-3.5 h-3.5 text-[#9aa3b2] flex-shrink-0" />}
      <span className="text-xs text-[#6b7280] w-28 flex-shrink-0">{label}</span>
      {readOnly ? (
        <span className="font-mono text-sm font-semibold text-[#1e2d4e] flex-1">{fmt(value)}</span>
      ) : (
        <input
          type="number"
          value={value ?? ''}
          onChange={e => onChange?.(e.target.value === '' ? null : parseFloat(e.target.value))}
          className="font-mono text-sm font-semibold text-[#1e2d4e] w-24 border border-[#e5e8ef] rounded px-2 py-0.5 focus:outline-none focus:ring-1 focus:ring-[#e85c1a] bg-white"
        />
      )}
      <span className="text-xs text-[#9aa3b2]">{unit}</span>
    </div>
  )
}

export default function EngineeringPropertiesPanel({ props, onChange, readOnly = false, source }: Props) {
  const mass_g = useMemo(() => {
    if (props.volume_cm3 == null || props.material_density == null) return null
    return props.volume_cm3 * props.material_density
  }, [props.volume_cm3, props.material_density])

  const mass_kg = mass_g != null ? mass_g / 1000 : null

  const update = (patch: Partial<EngineeringProps>) => {
    onChange?.({ ...props, ...patch })
  }

  return (
    <div className="bg-white rounded-xl border border-[#e5e8ef] shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 px-4 py-3 bg-gradient-to-r from-[#1e2d4e] to-[#243460]">
        <Layers className="w-4 h-4 text-[#e85c1a]" />
        <span className="text-sm font-semibold text-white">Engineering Properties</span>
        {source && (
          <span className={cn(
            'ml-auto text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full',
            source === 'extracted' ? 'bg-green-500/20 text-green-300' :
            source === 'computed'  ? 'bg-blue-400/20 text-blue-200' :
                                     'bg-[#e85c1a]/20 text-orange-300',
          )}>
            {source === 'extracted' ? 'From file' : source === 'computed' ? 'Computed' : 'Manual'}
          </span>
        )}
      </div>

      <div className="p-4 space-y-4">
        {/* Dimensions */}
        <div>
          <div className="flex items-center gap-1.5 mb-2.5">
            <Ruler className="w-3.5 h-3.5 text-[#e85c1a]" />
            <span className="text-xs font-semibold text-[#1e2d4e] uppercase tracking-wider">Bounding Dimensions</span>
          </div>
          <div className="space-y-2">
            <InputRow label="Length (L)" value={props.length_mm}  unit="mm" onChange={v => update({ length_mm: v })}  readOnly={readOnly} />
            <InputRow label="Width (W)"  value={props.width_mm}   unit="mm" onChange={v => update({ width_mm: v })}   readOnly={readOnly} />
            <InputRow label="Height (H)" value={props.height_mm}  unit="mm" onChange={v => update({ height_mm: v })}  readOnly={readOnly} />
          </div>
        </div>

        {/* Geometry */}
        <div className="border-t border-[#f0f4ff] pt-3">
          <div className="flex items-center gap-1.5 mb-2.5">
            <Box className="w-3.5 h-3.5 text-[#e85c1a]" />
            <span className="text-xs font-semibold text-[#1e2d4e] uppercase tracking-wider">Geometry</span>
          </div>
          <div className="space-y-2">
            <InputRow label="Volume"       value={props.volume_cm3}       unit="cm³" onChange={v => update({ volume_cm3: v })}       readOnly={readOnly} />
            <InputRow label="Surface Area" value={props.surface_area_cm2} unit="cm²" onChange={v => update({ surface_area_cm2: v })} readOnly={readOnly} />
          </div>
        </div>

        {/* Material */}
        <div className="border-t border-[#f0f4ff] pt-3">
          <div className="flex items-center gap-1.5 mb-2.5">
            <FlaskConical className="w-3.5 h-3.5 text-[#e85c1a]" />
            <span className="text-xs font-semibold text-[#1e2d4e] uppercase tracking-wider">Material & Mass</span>
          </div>
          <div className="space-y-2">
            {/* Material selector */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#6b7280] w-28 flex-shrink-0">Material</span>
              {readOnly ? (
                <span className="text-sm text-[#1e2d4e]">{props.material_name ?? '—'}</span>
              ) : (
                <select
                  value={props.material_name ?? ''}
                  onChange={e => {
                    const mat = MATERIALS.find(m => m.label === e.target.value)
                    update({ material_name: e.target.value || null, material_density: mat?.density ?? null })
                  }}
                  className="text-xs text-[#1e2d4e] border border-[#e5e8ef] rounded px-2 py-1 flex-1 focus:outline-none focus:ring-1 focus:ring-[#e85c1a] bg-white"
                >
                  <option value="">Select material…</option>
                  {MATERIALS.map(m => (
                    <option key={m.label} value={m.label}>{m.label}</option>
                  ))}
                </select>
              )}
            </div>
            {/* Density */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-[#6b7280] w-28 flex-shrink-0">Density</span>
              {readOnly ? (
                <span className="font-mono text-sm font-semibold text-[#1e2d4e]">{fmt(props.material_density, 3)}</span>
              ) : (
                <input
                  type="number"
                  step="0.01"
                  value={props.material_density ?? ''}
                  onChange={e => update({ material_density: e.target.value === '' ? null : parseFloat(e.target.value) })}
                  placeholder="e.g. 7.85"
                  className="font-mono text-sm font-semibold text-[#1e2d4e] w-24 border border-[#e5e8ef] rounded px-2 py-0.5 focus:outline-none focus:ring-1 focus:ring-[#e85c1a] bg-white"
                />
              )}
              <span className="text-xs text-[#9aa3b2]">g/cm³</span>
            </div>
          </div>
        </div>

        {/* Mass — computed, always read-only */}
        {mass_g != null && (
          <div className="border-t border-[#f0f4ff] pt-3">
            <div className="rounded-lg bg-gradient-to-r from-[#e85c1a]/10 to-[#f97316]/5 border border-[#e85c1a]/20 p-3">
              <div className="flex items-center gap-2 mb-2">
                <Weight className="w-4 h-4 text-[#e85c1a]" />
                <span className="text-xs font-semibold text-[#e85c1a] uppercase tracking-wider">Calculated Mass</span>
              </div>
              <div className="flex items-baseline gap-1">
                <span className="font-mono text-2xl font-bold text-[#1e2d4e]">{fmt(mass_kg, 4)}</span>
                <span className="text-sm text-[#4a5568]">kg</span>
                <span className="text-xs text-[#9aa3b2] ml-2">({fmt(mass_g, 2)} g)</span>
              </div>
              <p className="text-[10px] text-[#9aa3b2] mt-1">
                mass = volume × density = {fmt(props.volume_cm3, 4)} cm³ × {fmt(props.material_density, 3)} g/cm³
              </p>
            </div>
          </div>
        )}

        {!mass_g && (
          <div className="border-t border-[#f0f4ff] pt-3">
            <div className="rounded-lg bg-[#f8f9ff] border border-[#e5e8ef] p-2.5 text-center">
              <p className="text-xs text-[#9aa3b2]">Select a material and enter volume to calculate mass</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
