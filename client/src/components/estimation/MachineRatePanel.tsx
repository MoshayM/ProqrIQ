import React, { useState, useMemo } from 'react'
import { ChevronDown, ChevronUp, Cpu, Info } from 'lucide-react'
import type { AIMachineHourlyRate } from '@shared/types'
import { cn } from '../../lib/utils'

// ─── Tooltip ─────────────────────────────────────────────────────────────────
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

// ─── Helpers ─────────────────────────────────────────────────────────────────
function f2(n: number | null | undefined): string {
  if (n == null) return '—'
  return n.toFixed(2)
}

function fR(n: number | null | undefined): string {
  if (n == null) return '—'
  return Math.round(n).toString()
}

// ─── Editable numeric row ────────────────────────────────────────────────────
interface FieldMeta { label: string; unit: string; tip: string; min?: number; step?: number }

const FIELDS: Record<keyof EditableBasis, FieldMeta> = {
  machine_purchase_cost_eur: {
    label: 'Machine Purchase Cost', unit: '€',
    tip: 'New purchase price of the machine. Used to calculate annual depreciation: Depr/hr = Cost / (Lifetime × Eff.hrs/yr).',
    min: 0, step: 1000,
  },
  machine_lifetime_years: {
    label: 'Machine Lifetime', unit: 'years',
    tip: 'Expected useful life before replacement or major overhaul. Longer lifetime reduces annual depreciation cost.',
    min: 1, step: 1,
  },
  annual_production_hours: {
    label: 'Annual Production Hours', unit: 'hr/yr',
    tip: 'Total scheduled hours the machine is available per year (e.g. 2 shifts × 220 days × 8 hr = 3520 hr). Before utilization factor.',
    min: 1, step: 100,
  },
  utilization_pct: {
    label: 'Machine Utilization', unit: '%',
    tip: 'Percentage of scheduled time the machine is actually cutting. Accounts for setup, idle, breakdowns, and maintenance. Eff.hrs = Annual hrs × Utilization %.',
    min: 1, step: 5,
  },
  power_kw: {
    label: 'Installed Power', unit: 'kW',
    tip: 'Average electrical power draw during machining (spindle + auxiliaries). Energy cost/hr = Power × Energy price.',
    min: 0, step: 0.5,
  },
  energy_cost_eur_kwh: {
    label: 'Energy Cost', unit: '€/kWh',
    tip: 'Factory electricity price. Typical industrial: €0.10–0.18/kWh. Energy cost/hr = Power kW × €/kWh.',
    min: 0, step: 0.01,
  },
  maintenance_pct_annual: {
    label: 'Annual Maintenance', unit: '%/yr',
    tip: 'Maintenance cost as a percentage of purchase price per year. Typical: 3–8% for CNC machines. Maint/hr = Cost × Maint% / Eff.hrs.',
    min: 0, step: 0.5,
  },
  consumable_pct: {
    label: 'Consumable Surcharge', unit: '%',
    tip: 'Additional percentage on top of the base rate for cutting tools, coolant, and other consumables shared across operations. Applied last: Rate = Base × (1 + Consumable%).',
    min: 0, step: 1,
  },
  floor_space_cost_eur_yr: {
    label: 'Floor Space Cost', unit: '€/yr',
    tip: 'Annual cost of factory floor area occupied by this machine (footprint × area rate). Floor/hr = Annual floor cost / Eff.hrs.',
    min: 0, step: 100,
  },
}

interface EditableBasis {
  machine_purchase_cost_eur: number
  machine_lifetime_years: number
  annual_production_hours: number
  utilization_pct: number
  power_kw: number
  energy_cost_eur_kwh: number
  maintenance_pct_annual: number
  consumable_pct: number
  floor_space_cost_eur_yr: number
}

function fromBasis(b: AIMachineHourlyRate): EditableBasis {
  return {
    machine_purchase_cost_eur: b.machine_purchase_cost_eur ?? 150000,
    machine_lifetime_years:    b.machine_lifetime_years    ?? 10,
    annual_production_hours:   b.annual_production_hours   ?? 3520,
    utilization_pct:           b.utilization_pct           ?? 75,
    power_kw:                  b.power_kw                  ?? 15,
    energy_cost_eur_kwh:       b.energy_cost_eur_kwh       ?? 0.14,
    maintenance_pct_annual:    b.maintenance_pct_annual    ?? 5,
    consumable_pct:            b.consumable_pct            ?? 10,
    floor_space_cost_eur_yr:   b.floor_space_cost_eur_yr   ?? 2400,
  }
}

function computeRateFromBasis(b: EditableBasis): {
  effHrs: number; depreciation: number; energy: number
  maintenance: number; floor: number; base: number; total: number
} {
  const effHrs     = b.annual_production_hours * (b.utilization_pct / 100)
  if (effHrs <= 0) return { effHrs: 0, depreciation: 0, energy: 0, maintenance: 0, floor: 0, base: 0, total: 0 }
  const depreciation = b.machine_purchase_cost_eur / (b.machine_lifetime_years * effHrs)
  const energy       = b.power_kw * b.energy_cost_eur_kwh
  const maintenance  = (b.machine_purchase_cost_eur * (b.maintenance_pct_annual / 100)) / effHrs
  const floor        = b.floor_space_cost_eur_yr / effHrs
  const base         = depreciation + energy + maintenance + floor
  const total        = base * (1 + b.consumable_pct / 100)
  return { effHrs, depreciation, energy, maintenance, floor, base, total }
}

// ─── Editable field row ───────────────────────────────────────────────────────
function FieldRow({
  fieldKey, value, original, onChange,
}: {
  fieldKey: keyof EditableBasis
  value: number
  original: number
  onChange: (k: keyof EditableBasis, v: number) => void
}) {
  const [raw, setRaw] = useState<string | null>(null)
  const meta = FIELDS[fieldKey]
  const edited = Math.abs(value - original) > 0.0001

  return (
    <div className="flex items-center justify-between gap-2 py-1 group/frow">
      <div className="flex items-center gap-1 min-w-0">
        <span className="text-xs text-gray-600 truncate">{meta.label}</span>
        <Tip text={meta.tip} />
      </div>
      <div className="flex items-center gap-1 flex-shrink-0">
        {edited && (
          <button
            onClick={() => onChange(fieldKey, original)}
            title={`Reset to AI value: ${original}`}
            className="text-[9px] text-[#e85c1a] hover:underline flex-shrink-0"
          >
            ({original})
          </button>
        )}
        <input
          type="number"
          value={raw ?? value}
          min={meta.min}
          step={meta.step ?? 1}
          onChange={e => setRaw(e.target.value)}
          onBlur={e => {
            const n = parseFloat(e.target.value)
            if (!isNaN(n)) onChange(fieldKey, n)
            setRaw(null)
          }}
          className={cn(
            'w-24 text-right border-0 border-b border-dashed bg-transparent font-mono text-xs',
            'focus:outline-none px-0 transition-colors',
            edited
              ? 'border-[#e85c1a] text-[#e85c1a]'
              : 'border-[#aab4c4] text-[#1e2d4e] focus:border-[#e85c1a]',
          )}
        />
        <span className="text-[10px] text-gray-400 w-10 flex-shrink-0 truncate">{meta.unit}</span>
      </div>
    </div>
  )
}

// ─── Derivation row ───────────────────────────────────────────────────────────
function DerivRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-2 py-0.5">
      <span className="text-[10px] text-gray-500 leading-snug">{label}</span>
      <span className="font-mono text-xs font-semibold text-[#1e2d4e] flex-shrink-0">{value}</span>
    </div>
  )
}

// ─── Main component ───────────────────────────────────────────────────────────
interface Props {
  basis?: AIMachineHourlyRate | null
  computedRate: number         // current value used in step cost calculation
  onRateChange?: (rateEurHr: number) => void
}

export function MachineRatePanel({ basis, computedRate, onRateChange }: Props) {
  const [open, setOpen] = React.useState(false)

  const aiOriginal = React.useMemo(() => basis ? fromBasis(basis) : null, [basis])
  const [edits, setEdits] = useState<EditableBasis | null>(() => basis ? fromBasis(basis) : null)

  const setField = (key: keyof EditableBasis, val: number) => {
    setEdits(prev => {
      if (!prev) return prev
      const next = { ...prev, [key]: val }
      const { total } = computeRateFromBasis(next)
      if (total > 0 && onRateChange) onRateChange(total)
      return next
    })
  }

  const derived = useMemo(() => edits ? computeRateFromBasis(edits) : null, [edits])

  if (!basis || !edits || !derived || !aiOriginal) return null

  const aiTotal     = basis.computed_machine_rate_eur_hr ?? computedRate
  const liveTotal   = derived.total
  const rateChanged = Math.abs(liveTotal - aiTotal) > 0.5
  const displayRate = liveTotal > 0 ? liveTotal : computedRate
  const anyEdited   = (Object.keys(FIELDS) as (keyof EditableBasis)[]).some(k => Math.abs(edits[k] - aiOriginal[k]) > 0.0001)

  return (
    <div className="mt-2.5 border border-dashed border-[#e5e8ef] rounded-lg overflow-hidden">
      {/* ── Header ── */}
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-3 py-2 bg-[#fafbfc] hover:bg-[#f5f6f8] transition-colors"
      >
        <div className="flex items-center gap-2">
          <Cpu className="w-3.5 h-3.5 text-gray-500" />
          {open ? <ChevronUp className="w-3 h-3 text-gray-400" /> : <ChevronDown className="w-3 h-3 text-gray-400" />}
          <span className="text-xs text-gray-600 font-medium">Machine Rate Basis</span>
          {basis.machine_name && (
            <span className="text-[9px] text-gray-500 italic">{basis.machine_name}</span>
          )}
          {anyEdited && (
            <span className="text-[9px] font-bold text-[#e85c1a] bg-orange-50 px-1.5 py-0.5 rounded-full">
              edited
            </span>
          )}
        </div>
        <span className={cn(
          'font-mono text-xs font-bold flex-shrink-0 ml-2',
          rateChanged ? 'text-[#e85c1a]' : 'text-[#9aa3b2]',
        )}>
          €{fR(displayRate)}/hr
        </span>
      </button>

      {open && (
        <div className="px-3 pb-3 pt-1.5 bg-white space-y-0.5">
          <p className="text-[9px] text-gray-400 uppercase tracking-wide font-bold mb-1.5">
            Input parameters — click any value to edit
          </p>

          {/* Editable input fields */}
          <div className="divide-y divide-[#f5f6f8]">
            {(Object.keys(FIELDS) as (keyof EditableBasis)[]).map(k => (
              <FieldRow
                key={k}
                fieldKey={k}
                value={edits[k]}
                original={aiOriginal[k]}
                onChange={setField}
              />
            ))}
          </div>

          {/* Live derivation waterfall */}
          <div className={cn(
            'mt-2.5 rounded-lg border px-2.5 py-2 space-y-0.5',
            rateChanged ? 'bg-orange-50 border-orange-200' : 'bg-[#f0f4ff] border-blue-200',
          )}>
            <p className="text-[9px] font-bold text-gray-500 uppercase tracking-wide mb-1.5">
              Rate derivation
            </p>
            <DerivRow
              label={`Effective hrs = ${edits.annual_production_hours} hr × ${edits.utilization_pct}%`}
              value={`${derived.effHrs.toFixed(0)} hr/yr`}
            />
            <div className="border-t border-blue-100 my-1" />
            <DerivRow
              label={`Depreciation: €${edits.machine_purchase_cost_eur.toLocaleString()} ÷ (${edits.machine_lifetime_years} yr × ${derived.effHrs.toFixed(0)} hr)`}
              value={`€${f2(derived.depreciation)}/hr`}
            />
            <DerivRow
              label={`Energy: ${edits.power_kw} kW × €${edits.energy_cost_eur_kwh}/kWh`}
              value={`€${f2(derived.energy)}/hr`}
            />
            <DerivRow
              label={`Maintenance: €${edits.machine_purchase_cost_eur.toLocaleString()} × ${edits.maintenance_pct_annual}% ÷ ${derived.effHrs.toFixed(0)} hr`}
              value={`€${f2(derived.maintenance)}/hr`}
            />
            {derived.floor > 0 && (
              <DerivRow
                label={`Floor space: €${edits.floor_space_cost_eur_yr.toLocaleString()} ÷ ${derived.effHrs.toFixed(0)} hr`}
                value={`€${f2(derived.floor)}/hr`}
              />
            )}
            <div className="border-t border-blue-200 my-1" />
            <DerivRow
              label={`Base rate subtotal`}
              value={`€${f2(derived.base)}/hr`}
            />
            {edits.consumable_pct > 0 && (
              <DerivRow
                label={`Consumable surcharge: €${f2(derived.base)} × ${edits.consumable_pct}%`}
                value={`+ €${f2(derived.base * edits.consumable_pct / 100)}/hr`}
              />
            )}
            <div className="flex items-center justify-between border-t border-blue-200 pt-1.5 mt-1">
              <span className="text-xs font-bold text-[#1e2d4e]">Machine rate / hr</span>
              <span className={cn('font-mono text-sm font-bold', rateChanged ? 'text-[#e85c1a]' : 'text-[#1e2d4e]')}>
                €{fR(derived.total)}/hr
              </span>
            </div>
            {rateChanged && (
              <div className="flex items-center justify-between mt-1 pt-1 border-t border-orange-200">
                <span className="text-[9px] text-orange-700">
                  Changed from AI: €{fR(aiTotal)}/hr → €{fR(derived.total)}/hr
                </span>
                <button
                  onClick={() => {
                    const reset = fromBasis(basis)
                    setEdits(reset)
                    const { total } = computeRateFromBasis(reset)
                    if (onRateChange) onRateChange(total)
                  }}
                  className="text-[9px] text-orange-600 hover:underline"
                >
                  Reset
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
