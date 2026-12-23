import React, { useState, useCallback } from 'react'
import { ChevronDown, ChevronUp, RotateCcw } from 'lucide-react'
import type { CostEstimateResult, AICycleTimeStep, AIMaterialBreakdown } from '@shared/types'
import { cn } from '../../../lib/utils'

interface Props {
  estimate: CostEstimateResult
  lotSize: number
  marginPct?: number
}

interface MatEdit {
  quantity_kg: number
  scrap_pct: number
  price_per_kg_eur: number
}

interface StepEdit {
  machine_rate_eur_hr: number
  labour_rate_eur_hr: number
  cycle_time_min: number
  setup_time_min: number
}

interface OhEdit {
  overhead_pct: number
  burden_pct: number
  qc_pct: number
}

function deriveRate(cost: number | null, timeSec: number | null): number {
  if (!cost || !timeSec || timeSec === 0) return 45
  return cost / (timeSec / 3600)
}

function fmt2(n: number): string {
  return n.toFixed(2)
}

function fmtRate(n: number): string {
  return n.toFixed(0)
}

function EditInput({
  value,
  onChange,
  suffix,
  width = 'w-20',
}: {
  value: number
  onChange: (v: number) => void
  suffix?: string
  width?: string
}) {
  const [raw, setRaw] = useState<string | null>(null)

  return (
    <span className="inline-flex items-center gap-0.5">
      <input
        type="number"
        value={raw ?? value}
        onChange={e => { setRaw(e.target.value) }}
        onBlur={e => {
          const n = parseFloat(e.target.value)
          if (!isNaN(n) && n >= 0) onChange(n)
          setRaw(null)
        }}
        className={cn(
          width,
          'text-right border-0 border-b border-dashed border-[#e85c1a] bg-transparent text-[#1e2d4e] font-mono text-sm focus:outline-none focus:border-[#c94d10] px-0'
        )}
      />
      {suffix && <span className="text-xs text-gray-500 ml-0.5">{suffix}</span>}
    </span>
  )
}

function SectionHeader({
  title,
  total,
  open,
  onToggle,
  onReset,
}: {
  title: string
  total: number
  open: boolean
  onToggle: () => void
  onReset: () => void
}) {
  return (
    <div className="flex items-center justify-between px-4 py-2.5 bg-[#f7f8fa] border-b border-[#e5e8ef] cursor-pointer select-none" onClick={onToggle}>
      <div className="flex items-center gap-2">
        {open ? <ChevronUp className="w-3.5 h-3.5 text-[#9aa3b2]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#9aa3b2]" />}
        <span className="text-xs font-semibold text-[#1e2d4e] uppercase tracking-wide">{title}</span>
      </div>
      <div className="flex items-center gap-3">
        <span className="font-mono text-sm font-semibold text-[#1e2d4e]">€{fmt2(total)}</span>
        <button
          onClick={e => { e.stopPropagation(); onReset() }}
          className="text-[#9aa3b2] hover:text-[#e85c1a] transition-colors"
          title="Reset to AI values"
        >
          <RotateCcw className="w-3 h-3" />
        </button>
      </div>
    </div>
  )
}

function FormulaRow({ label, formula, result }: { label: string; formula: string; result: string }) {
  return (
    <div className="flex items-center justify-between py-1 text-xs">
      <span className="text-gray-500 w-32 flex-shrink-0">{label}</span>
      <span className="text-gray-400 flex-1 text-center font-mono">{formula}</span>
      <span className="font-mono font-semibold text-[#1e2d4e] w-20 text-right">€{result}</span>
    </div>
  )
}

export default function CostBreakdownDetail({ estimate, lotSize, marginPct = 16 }: Props) {
  const matBreaks: AIMaterialBreakdown[] = estimate.material_breakdowns ?? []
  const steps: AICycleTimeStep[] = estimate.cycle_time_steps ?? []
  const oh = estimate.overhead_detail

  // ── Derive initial edit states from AI data ──────────────────────────────────
  const initMat = useCallback((): MatEdit[] =>
    matBreaks.map(m => ({
      quantity_kg:      m.quantity_kg      ?? 0,
      scrap_pct:        m.scrap_pct        ?? 5,
      price_per_kg_eur: m.price_per_kg_eur ?? 0,
    })), [matBreaks])

  const initSteps = useCallback((): StepEdit[] =>
    steps.map(s => ({
      machine_rate_eur_hr: s.machine_rate_eur_hr ?? deriveRate(s.machine_cost_eur, s.cycle_time_sec),
      labour_rate_eur_hr:  s.labour_rate_eur_hr  ?? deriveRate(s.labour_cost_eur,  s.cycle_time_sec),
      cycle_time_min:      s.cycle_time_sec != null ? s.cycle_time_sec / 60 : 5,
      setup_time_min:      s.setup_time_min ?? 30,
    })), [steps])

  const initOh = useCallback((): OhEdit => {
    if (oh) return { overhead_pct: oh.overhead_pct, burden_pct: oh.burden_pct, qc_pct: oh.qc_pct }
    return { overhead_pct: 8, burden_pct: 3, qc_pct: 2 }
  }, [oh])

  const [matEdits, setMatEdits] = useState<MatEdit[]>(initMat)
  const [stepEdits, setStepEdits] = useState<StepEdit[]>(initSteps)
  const [ohEdit, setOhEdit] = useState<OhEdit>(initOh)

  const [matOpen, setMatOpen] = useState(true)
  const [mfgOpen, setMfgOpen] = useState(true)
  const [ohOpen, setOhOpen] = useState(true)
  const [sdOpen, setSdOpen] = useState(true)
  const [openSteps, setOpenSteps] = useState<Record<number, boolean>>({})

  // ── Compute section totals ───────────────────────────────────────────────────
  const matTotals = matEdits.map(m => {
    const gross = m.quantity_kg * (1 + m.scrap_pct / 100)
    return gross * m.price_per_kg_eur
  })
  const matTotal = matTotals.reduce((a, b) => a + b, 0)

  const stepTotals = stepEdits.map(s => {
    const ctHr = s.cycle_time_min / 60
    const machCost = s.machine_rate_eur_hr * ctHr
    const labCost  = s.labour_rate_eur_hr  * ctHr
    const setupCost = lotSize > 0
      ? (s.machine_rate_eur_hr + s.labour_rate_eur_hr) * (s.setup_time_min / 60) / lotSize
      : 0
    return { machCost, labCost, setupCost, total: machCost + labCost + setupCost }
  })
  const mfgTotal = stepTotals.reduce((a, s) => a + s.total, 0)

  const sdLines = (estimate.cost_lines ?? []).filter(l => l.category === 'special_direct' && !l.is_one_time)
  const sdTotal = sdLines.reduce((a, l) => a + l.value_eur, 0)

  const ohBase = oh?.base_cost_eur ?? mfgTotal
  const ohAmount      = ohBase * ohEdit.overhead_pct / 100
  const burdenAmount  = ohBase * ohEdit.burden_pct   / 100
  const qcAmount      = ohBase * ohEdit.qc_pct       / 100
  const ohTotal       = ohAmount + burdenAmount + qcAmount

  const directTotal = matTotal + mfgTotal + sdTotal + ohTotal
  const marginAmount = directTotal * marginPct / 100
  const finalPrice   = directTotal + marginAmount

  const hasMat  = matBreaks.length > 0
  const hasMfg  = steps.length > 0
  const hasSd   = sdLines.length > 0

  if (!hasMat && !hasMfg) return null

  return (
    <div className="rounded-xl border border-[#e5e8ef] overflow-hidden bg-white">
      {/* Header */}
      <div className="bg-[#1e2d4e] px-4 py-3 flex items-center justify-between">
        <div>
          <h3 className="text-white font-semibold text-sm">Cost Calculation Detail</h3>
          <p className="text-blue-200 text-xs mt-0.5">Click any underlined value to edit — totals recalculate instantly</p>
        </div>
      </div>

      {/* Material */}
      {hasMat && (
        <div>
          <SectionHeader
            title="Material"
            total={matTotal}
            open={matOpen}
            onToggle={() => setMatOpen(v => !v)}
            onReset={() => setMatEdits(initMat())}
          />
          {matOpen && (
            <div className="px-4 py-3 space-y-4">
              {matBreaks.map((m, i) => {
                const e = matEdits[i]
                if (!e) return null
                const gross = e.quantity_kg * (1 + e.scrap_pct / 100)
                const cost  = gross * e.price_per_kg_eur

                const setField = (field: keyof MatEdit, val: number) =>
                  setMatEdits(prev => prev.map((p, j) => j === i ? { ...p, [field]: val } : p))

                return (
                  <div key={i} className="space-y-2">
                    <p className="text-xs font-semibold text-[#1e2d4e]">{m.material_name}{m.material_grade ? ` (${m.material_grade})` : ''}</p>
                    <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-gray-500 text-xs">Net weight</span>
                        <EditInput value={e.quantity_kg} onChange={v => setField('quantity_kg', v)} suffix="kg" />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-gray-500 text-xs">Scrap factor</span>
                        <EditInput value={e.scrap_pct} onChange={v => setField('scrap_pct', v)} suffix="%" width="w-16" />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-gray-500 text-xs">Gross weight</span>
                        <span className="font-mono text-xs text-gray-700">{gross.toFixed(3)} kg</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-gray-500 text-xs">Material rate</span>
                        <EditInput value={e.price_per_kg_eur} onChange={v => setField('price_per_kg_eur', v)} suffix="€/kg" />
                      </div>
                    </div>
                    <div className="mt-2 pt-2 border-t border-dashed border-[#e5e8ef]">
                      <FormulaRow
                        label="Material cost"
                        formula={`${gross.toFixed(3)} kg × €${fmt2(e.price_per_kg_eur)}/kg`}
                        result={fmt2(cost)}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Manufacturing */}
      {hasMfg && (
        <div className="border-t border-[#e5e8ef]">
          <SectionHeader
            title="Manufacturing"
            total={mfgTotal}
            open={mfgOpen}
            onToggle={() => setMfgOpen(v => !v)}
            onReset={() => setStepEdits(initSteps())}
          />
          {mfgOpen && (
            <div className="divide-y divide-[#f0f2f5]">
              {steps.map((step, i) => {
                const e = stepEdits[i]
                if (!e) return null
                const t = stepTotals[i]
                const isOpen = !!openSteps[i]

                const setField = (field: keyof StepEdit, val: number) =>
                  setStepEdits(prev => prev.map((p, j) => j === i ? { ...p, [field]: val } : p))

                return (
                  <div key={i}>
                    <div
                      className="flex items-center justify-between px-4 py-2 cursor-pointer hover:bg-[#fafafa]"
                      onClick={() => setOpenSteps(prev => ({ ...prev, [i]: !prev[i] }))}
                    >
                      <div className="flex items-center gap-2">
                        {isOpen ? <ChevronUp className="w-3 h-3 text-[#9aa3b2]" /> : <ChevronDown className="w-3 h-3 text-[#9aa3b2]" />}
                        <span className="text-sm text-[#1e2d4e] font-medium">{step.process_name}</span>
                      </div>
                      <span className="font-mono text-sm text-[#1e2d4e]">€{fmt2(t.total)}</span>
                    </div>

                    {isOpen && (
                      <div className="px-6 pb-4 pt-2 bg-[#fafbfc] space-y-2">
                        <div className="grid grid-cols-2 gap-x-6 gap-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-gray-500 text-xs">Machine rate</span>
                            <EditInput value={e.machine_rate_eur_hr} onChange={v => setField('machine_rate_eur_hr', v)} suffix="€/hr" />
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-gray-500 text-xs">Labour rate</span>
                            <EditInput value={e.labour_rate_eur_hr} onChange={v => setField('labour_rate_eur_hr', v)} suffix="€/hr" />
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-gray-500 text-xs">Cycle time</span>
                            <EditInput value={e.cycle_time_min} onChange={v => setField('cycle_time_min', v)} suffix="min" />
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-gray-500 text-xs">Setup time</span>
                            <EditInput value={e.setup_time_min} onChange={v => setField('setup_time_min', v)} suffix="min" />
                          </div>
                        </div>
                        <div className="mt-2 pt-2 border-t border-dashed border-[#e5e8ef] space-y-1">
                          <FormulaRow
                            label="Machine cost"
                            formula={`€${fmtRate(e.machine_rate_eur_hr)}/hr × ${fmt2(e.cycle_time_min)} min ÷ 60`}
                            result={fmt2(t.machCost)}
                          />
                          <FormulaRow
                            label="Labour cost"
                            formula={`€${fmtRate(e.labour_rate_eur_hr)}/hr × ${fmt2(e.cycle_time_min)} min ÷ 60`}
                            result={fmt2(t.labCost)}
                          />
                          <FormulaRow
                            label={`Setup (÷${lotSize} pcs)`}
                            formula={`(€${fmtRate(e.machine_rate_eur_hr)}+€${fmtRate(e.labour_rate_eur_hr)}) × ${fmt2(e.setup_time_min)} min ÷ 60 ÷ ${lotSize}`}
                            result={fmt2(t.setupCost)}
                          />
                          <div className="flex justify-between pt-1 border-t border-[#e5e8ef]">
                            <span className="text-xs font-semibold text-[#1e2d4e]">Step total</span>
                            <span className="font-mono text-xs font-semibold text-[#1e2d4e]">€{fmt2(t.total)}</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Special Direct */}
      {hasSd && (
        <div className="border-t border-[#e5e8ef]">
          <SectionHeader
            title="Special Direct"
            total={sdTotal}
            open={sdOpen}
            onToggle={() => setSdOpen(v => !v)}
            onReset={() => {}}
          />
          {sdOpen && (
            <div className="px-4 py-3 space-y-1">
              {sdLines.map((l, i) => (
                <div key={i} className="flex justify-between text-sm">
                  <span className="text-gray-600">{l.label}</span>
                  <span className="font-mono text-[#1e2d4e]">€{fmt2(l.value_eur)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Overhead */}
      <div className="border-t border-[#e5e8ef]">
        <SectionHeader
          title="Overhead + Burden + QC"
          total={ohTotal}
          open={ohOpen}
          onToggle={() => setOhOpen(v => !v)}
          onReset={() => setOhEdit(initOh())}
        />
        {ohOpen && (
          <div className="px-4 py-3 space-y-2">
            <div className="text-xs text-gray-400 mb-2">Base: manufacturing cost (€{fmt2(ohBase)})</div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2">
              <div className="flex items-center justify-between">
                <span className="text-gray-500 text-xs">Factory overhead</span>
                <EditInput value={ohEdit.overhead_pct} onChange={v => setOhEdit(p => ({ ...p, overhead_pct: v }))} suffix="%" width="w-16" />
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-400">→</span>
                <span className="font-mono text-[#1e2d4e]">€{fmt2(ohAmount)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500 text-xs">Burden / facility</span>
                <EditInput value={ohEdit.burden_pct} onChange={v => setOhEdit(p => ({ ...p, burden_pct: v }))} suffix="%" width="w-16" />
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-400">→</span>
                <span className="font-mono text-[#1e2d4e]">€{fmt2(burdenAmount)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500 text-xs">QC / inspection</span>
                <EditInput value={ohEdit.qc_pct} onChange={v => setOhEdit(p => ({ ...p, qc_pct: v }))} suffix="%" width="w-16" />
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-400">→</span>
                <span className="font-mono text-[#1e2d4e]">€{fmt2(qcAmount)}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Totals summary */}
      <div className="border-t-2 border-[#e5e8ef] bg-[#f7f8fa]">
        <div className="px-4 py-3 space-y-1.5">
          <div className="grid grid-cols-4 gap-2 pb-2 border-b border-[#e5e8ef]">
            {[
              { label: 'Material', value: matTotal },
              { label: 'Manufacturing', value: mfgTotal },
              { label: 'Overhead', value: ohTotal },
              { label: 'Special Direct', value: sdTotal },
            ].map(({ label, value }) => (
              <div key={label} className="text-center">
                <div className="text-[10px] text-gray-400 uppercase tracking-wide">{label}</div>
                <div className="font-mono text-xs font-semibold text-[#1e2d4e]">€{fmt2(value)}</div>
              </div>
            ))}
          </div>
          <div className="flex justify-between items-center py-0.5">
            <span className="text-sm text-gray-600">Total direct cost</span>
            <span className="font-mono font-semibold text-[#1e2d4e]">€{fmt2(directTotal)}</span>
          </div>
          <div className="flex justify-between items-center py-0.5 text-gray-500">
            <span className="text-sm">Margin ({marginPct}% — applied at final submission)</span>
            <span className="font-mono text-sm">+ €{fmt2(marginAmount)}</span>
          </div>
          <div className="flex justify-between items-center pt-2 border-t border-[#e5e8ef]">
            <span className="text-sm font-bold text-[#1e2d4e]">Final price (with margin)</span>
            <span className="font-mono font-bold text-[#e85c1a] text-base">€{fmt2(finalPrice)}</span>
          </div>
        </div>
      </div>
    </div>
  )
}
