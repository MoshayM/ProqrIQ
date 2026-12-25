import React, { useState, useCallback, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronUp, RotateCcw, RefreshCw, Loader2, Save, Check, AlertTriangle } from 'lucide-react'
import type { CostEstimateResult, AICycleTimeStep, AIMaterialBreakdown, DrawingAnalysisResult, AIMachiningParams, AIMachineHourlyRate } from '@shared/types'
import { cn } from '../../../lib/utils'
import { api } from '../../../lib/api'
import { WeightBasisPanel }         from '../../../components/estimation/WeightBasisPanel'
import { FeatureChecksPanel }       from '../../../components/estimation/FeatureChecksPanel'
import { MachiningParamsDisplay }   from '../../../components/estimation/MachiningParamsDisplay'
import { MachineRatePanel }         from '../../../components/estimation/MachineRatePanel'
import { MachiningParamsEditor }    from '../../../components/quote/MachiningParamsEditor'

interface SaveCostingPayload {
  mat_edits: MatEdit[]
  step_edits: StepEdit[]
  oh_edit: OhEdit
  margin_pct: number
  final_total_eur: number
  final_price_eur: number
}

interface CostingOverrides {
  mat_edits?:  MatEdit[]
  step_edits?: StepEdit[]
  oh_edit?:    OhEdit
  margin_pct?: number
  saved_at?:   string | null
}

interface Props {
  estimate: CostEstimateResult
  lotSize: number
  marginPct?: number
  onRegenerate?: (instructions: string) => Promise<void>
  isRegenerating?: boolean
  quotationId?: string
  drawingAnalysis?: DrawingAnalysisResult | null
  userNetWeightG?: number | null
  costingOverrides?: CostingOverrides | null
  onSaveCosting?: (payload: SaveCostingPayload) => Promise<void>
  onDirtyChange?: (isDirty: boolean) => void
  saveTriggerRef?: React.MutableRefObject<{ save: () => Promise<void> }>
}

interface MatEdit {
  quantity_kg: number
  scrap_pct: number
  price_per_kg_eur: number
  scrap_recovery_eur_kg: number  // selling price of scrap chips (reduces net material cost)
}

interface StepEdit {
  machine_rate_eur_hr: number
  labour_rate_eur_hr: number
  cycle_time_min: number
  setup_time_min: number
  tooling_cost_eur: number  // cutting tools / consumables amortised per part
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

function f2(n: number) { return n.toFixed(2) }
function f3(n: number) { return n.toFixed(3) }
function fR(n: number) { return n.toFixed(0) }

// ─── Editable number field ─────────────────────────────────────────────────────
function EditInput({
  value, onChange, suffix, width = 'w-20', original,
}: {
  value: number; onChange: (v: number) => void
  suffix?: string; width?: string; original?: number
}) {
  const [raw, setRaw] = useState<string | null>(null)
  const edited = original !== undefined && Math.abs(value - original) > 0.001

  return (
    <span className="inline-flex items-center gap-0.5 relative group">
      {edited && (
        <span
          className="absolute -top-1 -right-1 w-1.5 h-1.5 rounded-full bg-[#e85c1a] z-10"
          title={`AI value: ${original}`}
        />
      )}
      <input
        type="number"
        value={raw ?? value}
        onChange={e => setRaw(e.target.value)}
        onBlur={e => {
          const n = parseFloat(e.target.value)
          if (!isNaN(n) && n >= 0) onChange(n)
          setRaw(null)
        }}
        className={cn(
          width, 'text-right border-0 border-b border-dashed bg-transparent font-mono text-sm',
          'focus:outline-none px-0 transition-colors',
          edited ? 'border-[#e85c1a] text-[#e85c1a]' : 'border-[#aab4c4] text-[#1e2d4e] focus:border-[#e85c1a]',
        )}
      />
      {suffix && <span className="text-xs text-gray-400 ml-0.5">{suffix}</span>}
      {edited && original !== undefined && (
        <span className="pointer-events-none absolute top-6 left-0 z-20 hidden group-hover:block bg-[#1e2d4e] text-white text-[10px] px-2 py-1 rounded-md whitespace-nowrap shadow-lg">
          AI value: {original}
        </span>
      )}
    </span>
  )
}

// ─── Section header (collapsible) ─────────────────────────────────────────────
function SectionHeader({ title, total, open, onToggle, onReset, badge }: {
  title: string; total: number; open: boolean
  onToggle: () => void; onReset: () => void; badge?: string
}) {
  return (
    <div
      className="flex items-center justify-between px-4 py-2.5 bg-[#f7f8fa] border-b border-[#e5e8ef] cursor-pointer select-none"
      onClick={onToggle}
    >
      <div className="flex items-center gap-2">
        {open ? <ChevronUp className="w-3.5 h-3.5 text-[#9aa3b2]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#9aa3b2]" />}
        <span className="text-xs font-semibold text-[#1e2d4e] uppercase tracking-wide">{title}</span>
        {badge && <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-[#e85c1a]/10 text-[#e85c1a] font-semibold">{badge}</span>}
      </div>
      <div className="flex items-center gap-3">
        <span className="font-mono text-sm font-semibold text-[#1e2d4e]">€{f2(total)}</span>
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

// ─── Formula display row ───────────────────────────────────────────────────────
function FormulaRow({ label, formula, result, deduction = false }: {
  label: string; formula?: string; result: string; deduction?: boolean
}) {
  return (
    <div className="flex items-center justify-between py-0.5 text-xs">
      <span className="text-gray-500 w-32 flex-shrink-0">{label}</span>
      {formula && <span className="text-gray-400 flex-1 font-mono text-center px-2 truncate">{formula}</span>}
      <span className={cn('font-mono font-semibold w-20 text-right', deduction ? 'text-green-700' : 'text-[#1e2d4e]')}>
        {result}
      </span>
    </div>
  )
}

// ─── Build regenerate instructions string ─────────────────────────────────────
function buildInstructions(
  matEdits: MatEdit[], matBreaks: AIMaterialBreakdown[],
  stepEdits: StepEdit[], steps: AICycleTimeStep[],
  ohEdit: OhEdit, lotSize: number,
): string {
  const lines = [
    'Re-estimate using the following CONFIRMED values as fixed constraints.',
    'Do NOT change these inputs — only adjust other cost factors as needed.\n',
  ]

  if (matBreaks.length) {
    lines.push('=== MATERIAL ===')
    matBreaks.forEach((m, i) => {
      const e = matEdits[i]; if (!e) return
      const gross   = e.quantity_kg * (1 + e.scrap_pct / 100)
      const scrapWt = gross - e.quantity_kg
      const purchase = gross * e.price_per_kg_eur
      const credit   = scrapWt * e.scrap_recovery_eur_kg
      lines.push(`${m.material_name}${m.material_grade ? ` (${m.material_grade})` : ''}:`)
      lines.push(`  Net weight:            ${e.quantity_kg} kg`)
      lines.push(`  Scrap allowance:       ${e.scrap_pct}% → gross ${f3(gross)} kg, scrap chips ${f3(scrapWt)} kg`)
      lines.push(`  Material rate:         €${e.price_per_kg_eur}/kg → purchase cost €${f2(purchase)}`)
      lines.push(`  Scrap recovery rate:   €${e.scrap_recovery_eur_kg}/kg → credit €${f2(credit)}`)
      lines.push(`  NET MATERIAL COST:     €${f2(purchase - credit)}`)
    })
    lines.push('')
  }

  if (steps.length) {
    lines.push('=== MANUFACTURING ===')
    steps.forEach((s, i) => {
      const e = stepEdits[i]; if (!e) return
      const ctHr = e.cycle_time_min / 60
      const mach  = e.machine_rate_eur_hr * ctHr
      const lab   = e.labour_rate_eur_hr  * ctHr
      const setup = lotSize > 0 ? (e.machine_rate_eur_hr + e.labour_rate_eur_hr) * (e.setup_time_min / 60) / lotSize : 0
      lines.push(`Step ${s.step_number}: ${s.process_name}`)
      lines.push(`  Machine rate: €${e.machine_rate_eur_hr}/hr | Labour rate: €${e.labour_rate_eur_hr}/hr`)
      lines.push(`  Cycle time:   ${e.cycle_time_min} min | Setup: ${e.setup_time_min} min ÷ ${lotSize} pcs`)
      lines.push(`  Tooling/consumables: €${e.tooling_cost_eur}/part`)
      lines.push(`  → Machine €${f2(mach)} + Labour €${f2(lab)} + Setup/part €${f2(setup)} + Tooling €${f2(e.tooling_cost_eur)}`)
    })
    lines.push('')
  }

  lines.push('=== OVERHEAD ===')
  lines.push(`  Factory overhead: ${ohEdit.overhead_pct}%`)
  lines.push(`  Burden/facility:  ${ohEdit.burden_pct}%`)
  lines.push(`  QC/inspection:    ${ohEdit.qc_pct}%`)

  return lines.join('\n')
}

// ─── Main component ────────────────────────────────────────────────────────────
export default function CostBreakdownDetail({
  estimate, lotSize, marginPct = 16, onRegenerate, isRegenerating = false,
  quotationId, drawingAnalysis, userNetWeightG, costingOverrides, onSaveCosting,
  onDirtyChange, saveTriggerRef,
}: Props) {
  const matBreaks: AIMaterialBreakdown[] = estimate.material_breakdowns ?? []
  const steps: AICycleTimeStep[]         = estimate.cycle_time_steps    ?? []
  const oh = estimate.overhead_detail

  // DB cycle time steps (needed for MachiningParamsEditor modal)
  const { data: dbStepsData, refetch: refetchDbSteps } = useQuery({
    queryKey: ['cycle-times', quotationId],
    queryFn: () => api.cycleTime(quotationId!).list(),
    enabled: !!quotationId,
    staleTime: 30_000,
  })
  const dbSteps: Array<{ id: string; step_number: number; process_name: string; operation_type: string | null; machining_params_json: string | null; notes: string | null; source_tier: number; machine_model: string | null; machine_cycle_time_min: number | null }> =
    (dbStepsData as { data?: unknown[] } | undefined)?.data as never ?? []

  const dbStepByNumber = React.useMemo(() => {
    const m: Record<number, typeof dbSteps[number]> = {}
    for (const s of dbSteps) m[s.step_number] = s
    return m
  }, [dbSteps])

  // MachiningParamsEditor modal state
  const [machEditorStep, setMachEditorStep] = useState<typeof dbSteps[number] | null>(null)

  // Merged feasibility checks (estimate first, then drawing analysis fallback)
  const feasibilityChecks = estimate.feasibility_checks?.length
    ? estimate.feasibility_checks
    : drawingAnalysis?.feature_feasibility_checks ?? null

  // ── Initial state from AI data ─────────────────────────────────────────────
  const initMat = useCallback((): MatEdit[] =>
    matBreaks.map(m => ({
      quantity_kg:           m.quantity_kg      ?? 0,
      scrap_pct:             m.scrap_pct        ?? 5,
      price_per_kg_eur:      m.price_per_kg_eur ?? 0,
      scrap_recovery_eur_kg: 0,
    })), [matBreaks])

  const initSteps = useCallback((): StepEdit[] =>
    steps.map(s => ({
      machine_rate_eur_hr: s.machine_rate_eur_hr ?? deriveRate(s.machine_cost_eur, s.cycle_time_sec),
      labour_rate_eur_hr:  s.labour_rate_eur_hr  ?? deriveRate(s.labour_cost_eur,  s.cycle_time_sec),
      cycle_time_min:      s.cycle_time_sec != null ? s.cycle_time_sec / 60 : 5,
      setup_time_min:      s.setup_time_min ?? 30,
      tooling_cost_eur:    0,
    })), [steps])

  const initOh = useCallback((): OhEdit => {
    if (oh) return { overhead_pct: oh.overhead_pct, burden_pct: oh.burden_pct, qc_pct: oh.qc_pct }
    return { overhead_pct: 8, burden_pct: 3, qc_pct: 2 }
  }, [oh])

  const [matEdits,  setMatEdits]  = useState<MatEdit[]>(initMat)
  const [stepEdits, setStepEdits] = useState<StepEdit[]>(initSteps)
  const [ohEdit,    setOhEdit]    = useState<OhEdit>(initOh)
  const [marginEdit, setMarginEdit] = useState<number>(() => costingOverrides?.margin_pct ?? marginPct)

  // Persistence state
  const [isDirty,                setIsDirty]                = useState(false)
  const [isSaving,               setIsSaving]               = useState(false)
  const [savedAt,                setSavedAt]                = useState<string | null>(null)
  const [showReestimateConfirm,  setShowReestimateConfirm]  = useState(false)
  const overridesApplied = useRef(false)

  // Load saved overrides once available (e.g. after resume)
  useEffect(() => {
    if (costingOverrides && !overridesApplied.current) {
      overridesApplied.current = true
      if (costingOverrides.mat_edits && costingOverrides.mat_edits.length === matBreaks.length)
        setMatEdits(costingOverrides.mat_edits)
      if (costingOverrides.step_edits && costingOverrides.step_edits.length === steps.length)
        setStepEdits(costingOverrides.step_edits)
      if (costingOverrides.oh_edit)
        setOhEdit(costingOverrides.oh_edit)
      if (costingOverrides.margin_pct != null)
        setMarginEdit(costingOverrides.margin_pct)
      setSavedAt(costingOverrides.saved_at ?? null)
      setIsDirty(false)
    }
  }, [costingOverrides, matBreaks.length, steps.length])

  const markDirty = useCallback(() => setIsDirty(true), [])

  const [matOpen, setMatOpen] = useState(true)
  const [mfgOpen, setMfgOpen] = useState(true)
  const [ohOpen,  setOhOpen]  = useState(true)
  const [sdOpen,  setSdOpen]  = useState(true)
  // All steps expanded by default so nothing is hidden
  const [openSteps, setOpenSteps] = useState<Record<number, boolean>>(
    () => Object.fromEntries(steps.map((_, i) => [i, true]))
  )

  // ── Compute section totals ─────────────────────────────────────────────────
  const matCalcs = matEdits.map(m => {
    const gross       = m.quantity_kg * (1 + m.scrap_pct / 100)
    const scrapWt     = gross - m.quantity_kg
    const purchaseCost = gross * m.price_per_kg_eur
    const scrapCredit  = scrapWt * m.scrap_recovery_eur_kg
    return { gross, scrapWt, purchaseCost, scrapCredit, netCost: purchaseCost - scrapCredit }
  })
  const matTotal = matCalcs.reduce((a, m) => a + m.netCost, 0)

  const stepCalcs = stepEdits.map(s => {
    const ctHr         = s.cycle_time_min / 60
    const machCost     = s.machine_rate_eur_hr * ctHr
    const labCost      = s.labour_rate_eur_hr  * ctHr
    const setupPerPart = lotSize > 0
      ? (s.machine_rate_eur_hr + s.labour_rate_eur_hr) * (s.setup_time_min / 60) / lotSize
      : 0
    const productionCost = machCost + labCost + s.tooling_cost_eur  // production time cost (overhead base)
    return { machCost, labCost, toolCost: s.tooling_cost_eur, setupPerPart, productionCost,
             total: machCost + labCost + setupPerPart + s.tooling_cost_eur }
  })
  const mfgTotal = stepCalcs.reduce((a, s) => a + s.total, 0)

  const sdLines = (estimate.cost_lines ?? []).filter(l =>
    l.category === 'special_direct' && !l.is_one_time
  )
  const sdTotal = sdLines.reduce((a, l) => a + (l.value_eur ?? (l as any).cost_eur ?? 0), 0)

  // Overhead base = production time cost only (machine + labour × CT), excluding amortised setup.
  // Setup is a separate cost component and does not attract overhead in this model.
  const ohBase    = stepCalcs.reduce((a, s) => a + s.productionCost, 0)
  const ohAmount  = ohBase * ohEdit.overhead_pct / 100
  const burdenAmt = ohBase * ohEdit.burden_pct   / 100
  const qcAmt     = ohBase * ohEdit.qc_pct       / 100
  const ohTotal   = ohAmount + burdenAmt + qcAmt

  const directTotal  = matTotal + mfgTotal + sdTotal + ohTotal
  const marginAmount = directTotal * marginEdit / 100
  const finalPrice   = directTotal + marginAmount

  const aiTotal = estimate.overall_cost_eur ?? 0
  // Compare pre-margin directTotal to AI pre-margin total (apples-to-apples)
  const delta   = directTotal - aiTotal

  const hasMat = matBreaks.length > 0
  const hasMfg = steps.length > 0
  const hasSd  = sdLines.length > 0

  if (!hasMat && !hasMfg) return null

  const handleSaveCosting = async () => {
    if (!onSaveCosting) return
    setIsSaving(true)
    try {
      await onSaveCosting({ mat_edits: matEdits, step_edits: stepEdits, oh_edit: ohEdit, margin_pct: marginEdit, final_total_eur: directTotal, final_price_eur: finalPrice })
      setIsDirty(false)
      setSavedAt(new Date().toISOString())
    } finally {
      setIsSaving(false)
    }
  }

  // Sync dirty state to parent + keep external save ref current
  useEffect(() => { onDirtyChange?.(isDirty) }, [isDirty, onDirtyChange])
  if (saveTriggerRef) saveTriggerRef.current = { save: handleSaveCosting }

  const handleRegenerate = async () => {
    if (!onRegenerate) return
    if (savedAt) { setShowReestimateConfirm(true); return }
    await onRegenerate(buildInstructions(matEdits, matBreaks, stepEdits, steps, ohEdit, lotSize))
  }

  const handleRegenerateConfirmed = async () => {
    setShowReestimateConfirm(false)
    if (!onRegenerate) return
    await onRegenerate(buildInstructions(matEdits, matBreaks, stepEdits, steps, ohEdit, lotSize))
  }

  return (
    <div className="rounded-xl border border-[#e5e8ef] overflow-hidden bg-white">

      {/* ── Panel header ── */}
      <div className="bg-[#1e2d4e] px-4 py-3 flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-white font-semibold text-sm">Cost Calculation Detail</h3>
            {/* Status badge */}
            {savedAt && !isDirty ? (
              <span className="inline-flex items-center gap-1 text-[9px] px-2 py-0.5 rounded-full bg-green-500/20 text-green-300 font-semibold border border-green-500/30">
                <Check className="w-2.5 h-2.5" />
                Saved {new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            ) : isDirty ? (
              <span className="inline-flex items-center gap-1 text-[9px] px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-300 font-semibold border border-orange-500/30">
                Unsaved changes
              </span>
            ) : (
              <span className="text-[9px] px-2 py-0.5 rounded-full bg-white/10 text-blue-200 font-semibold">
                AI-generated
              </span>
            )}
          </div>
          <p className="text-blue-200 text-xs mt-0.5">
            Click any <span className="border-b border-dashed border-blue-300">underlined value</span> to edit — totals recalculate instantly
          </p>
        </div>
        {/* Direct cost vs AI + Save button */}
        <div className="flex-shrink-0 flex flex-col items-end gap-2">
          {aiTotal > 0 && (
            <div className={cn(
              'text-right text-xs rounded-lg px-3 py-1.5',
              Math.abs(delta) < 0.5 ? 'bg-white/10 text-blue-100' :
              delta > 0 ? 'bg-orange-900/50 text-orange-200' : 'bg-green-900/40 text-green-200',
            )}>
              <div className="font-mono font-bold text-sm">€{f2(directTotal)}</div>
              <div className="text-[10px] mt-0.5">
                {Math.abs(delta) < 0.5 ? '= AI estimate ✓' : `${delta > 0 ? '▲ +' : '▼ '}€${f2(Math.abs(delta))} vs AI`}
              </div>
            </div>
          )}
          {onSaveCosting && (
            <button
              onClick={handleSaveCosting}
              disabled={isSaving || !isDirty}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all',
                isDirty && !isSaving
                  ? 'bg-green-500 hover:bg-green-400 text-white shadow-sm'
                  : 'bg-white/10 text-blue-200/50 cursor-not-allowed',
              )}
            >
              {isSaving
                ? <><Loader2 className="w-3 h-3 animate-spin" />Saving…</>
                : <><Save className="w-3 h-3" />Save Changes</>
              }
            </button>
          )}
        </div>
      </div>

      {/* ── FEATURE FEASIBILITY CHECKS ── */}
      <FeatureChecksPanel checks={feasibilityChecks} />

      {/* ── MATERIAL ── */}
      {hasMat && (
        <div>
          <SectionHeader
            title="Material"
            total={matTotal}
            open={matOpen}
            onToggle={() => setMatOpen(v => !v)}
            onReset={() => { setMatEdits(initMat()); markDirty() }}
          />
          {matOpen && (
            <div className="px-4 py-4 space-y-5">
              {matBreaks.map((m, i) => {
                const e = matEdits[i]; if (!e) return null
                const c = matCalcs[i]
                const setF = (f: keyof MatEdit, v: number) => {
                  setMatEdits(prev => prev.map((p, j) => j === i ? { ...p, [f]: v } : p))
                  markDirty()
                }

                return (
                  <div key={i}>
                    <p className="text-xs font-semibold text-[#1e2d4e] mb-3">
                      {m.material_name}{m.material_grade ? ` (${m.material_grade})` : ''}
                    </p>

                    {/* Input grid */}
                    <div className="grid grid-cols-2 gap-x-8 gap-y-2 mb-3">
                      <div className="flex items-center justify-between">
                        <span className="text-gray-500 text-xs">Net weight</span>
                        <EditInput value={e.quantity_kg} onChange={v => setF('quantity_kg', v)} suffix="kg" original={m.quantity_kg ?? undefined} />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-gray-500 text-xs">Scrap allowance</span>
                        <EditInput value={e.scrap_pct} onChange={v => setF('scrap_pct', v)} suffix="%" width="w-14" original={m.scrap_pct ?? undefined} />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-gray-500 text-xs">Material rate</span>
                        <EditInput value={e.price_per_kg_eur} onChange={v => setF('price_per_kg_eur', v)} suffix="€/kg" original={m.price_per_kg_eur ?? undefined} />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-gray-500 text-xs">Scrap recovery rate</span>
                        <EditInput value={e.scrap_recovery_eur_kg} onChange={v => setF('scrap_recovery_eur_kg', v)} suffix="€/kg" width="w-16" />
                      </div>
                    </div>

                    {/* Full formula waterfall */}
                    <div className="border-t border-dashed border-[#e5e8ef] pt-2 space-y-0.5 bg-[#fafbfc] rounded-lg px-3 py-2">
                      <FormulaRow
                        label="Gross weight"
                        formula={`${e.quantity_kg} kg × (1 + ${e.scrap_pct}%)`}
                        result={`${f3(c.gross)} kg`}
                      />
                      <FormulaRow
                        label="Scrap weight"
                        formula={`${f3(c.gross)} − ${e.quantity_kg} kg`}
                        result={`${f3(c.scrapWt)} kg`}
                      />
                      <div className="border-t border-[#e5e8ef] my-1" />
                      <FormulaRow
                        label="Purchase cost"
                        formula={`${f3(c.gross)} kg × €${f2(e.price_per_kg_eur)}/kg`}
                        result={`€${f2(c.purchaseCost)}`}
                      />
                      <FormulaRow
                        label="Scrap credit"
                        formula={`${f3(c.scrapWt)} kg × €${f2(e.scrap_recovery_eur_kg)}/kg`}
                        result={c.scrapCredit > 0 ? `−€${f2(c.scrapCredit)}` : '—'}
                        deduction={c.scrapCredit > 0}
                      />
                      <div className="flex justify-between pt-1.5 border-t border-[#1e2d4e]/10">
                        <span className="text-xs font-bold text-[#1e2d4e]">Net material cost</span>
                        <span className="font-mono text-xs font-bold text-[#1e2d4e]">€{f2(c.netCost)}</span>
                      </div>
                    </div>
                    {e.scrap_recovery_eur_kg === 0 && (
                      <p className="text-[10px] text-gray-400 mt-1 ml-1">
                        💡 Enter scrap recovery rate if machining chips are sold — reduces net cost
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ── WEIGHT BASIS ── */}
      <WeightBasisPanel
        weightCalc={estimate.weight_calc}
        drawingAnalysis={drawingAnalysis}
        materialBreakdowns={matBreaks}
        userNetWeightG={userNetWeightG}
      />

      {/* ── MANUFACTURING ── */}
      {hasMfg && (
        <div className="border-t border-[#e5e8ef]">
          <SectionHeader
            title="Manufacturing"
            total={mfgTotal}
            open={mfgOpen}
            onToggle={() => setMfgOpen(v => !v)}
            onReset={() => { setStepEdits(initSteps()); markDirty() }}
          />
          {mfgOpen && (
            <div className="divide-y divide-[#f0f2f5]">
              {steps.map((step, i) => {
                const e = stepEdits[i]; if (!e) return null
                const c = stepCalcs[i]
                const isOpen = !!openSteps[i]
                const setF = (f: keyof StepEdit, v: number) => {
                  setStepEdits(prev => prev.map((p, j) => j === i ? { ...p, [f]: v } : p))
                  markDirty()
                }

                return (
                  <div key={i}>
                    {/* Step row */}
                    <div
                      className="flex items-center justify-between px-4 py-2.5 cursor-pointer hover:bg-[#fafafa] transition-colors"
                      onClick={() => setOpenSteps(prev => ({ ...prev, [i]: !isOpen }))}
                    >
                      <div className="flex items-center gap-2">
                        {isOpen
                          ? <ChevronUp className="w-3 h-3 text-[#9aa3b2]" />
                          : <ChevronDown className="w-3 h-3 text-[#9aa3b2]" />
                        }
                        <span className="text-sm text-[#1e2d4e] font-medium">{step.process_name}</span>
                        {step.machine_model && (
                          <span className="text-[10px] text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded">
                            {step.machine_model}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-sm font-semibold text-[#1e2d4e]">€{f2(c.total)}</span>
                    </div>

                    {/* Step detail */}
                    {isOpen && (
                      <div className="px-5 pb-4 pt-2 bg-[#fafbfc] border-t border-[#f0f2f5]">
                        {/* Input grid */}
                        <div className="grid grid-cols-2 gap-x-8 gap-y-2 mb-3">
                          <div className="flex items-center justify-between">
                            <span className="text-gray-500 text-xs">Machine rate</span>
                            <EditInput
                              value={e.machine_rate_eur_hr}
                              onChange={v => setF('machine_rate_eur_hr', v)}
                              suffix="€/hr"
                              original={step.machine_rate_eur_hr ?? undefined}
                            />
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-gray-500 text-xs">Labour rate</span>
                            <EditInput
                              value={e.labour_rate_eur_hr}
                              onChange={v => setF('labour_rate_eur_hr', v)}
                              suffix="€/hr"
                              original={step.labour_rate_eur_hr ?? undefined}
                            />
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-gray-500 text-xs">Cycle time</span>
                            <EditInput value={e.cycle_time_min} onChange={v => setF('cycle_time_min', v)} suffix="min" />
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-gray-500 text-xs">Setup time</span>
                            <EditInput value={e.setup_time_min} onChange={v => setF('setup_time_min', v)} suffix="min" />
                          </div>
                          <div className="col-span-2 flex items-center justify-between">
                            <span className="text-gray-500 text-xs">Tooling / consumables</span>
                            <EditInput value={e.tooling_cost_eur} onChange={v => setF('tooling_cost_eur', v)} suffix="€/part" width="w-20" />
                          </div>
                        </div>

                        {/* Formula waterfall */}
                        <div className="border-t border-dashed border-[#e5e8ef] pt-2 space-y-0.5 bg-white rounded-lg px-3 py-2">
                          <FormulaRow
                            label="Machine cost"
                            formula={`€${fR(e.machine_rate_eur_hr)}/hr × ${f2(e.cycle_time_min)} min ÷ 60`}
                            result={`€${f2(c.machCost)}`}
                          />
                          <FormulaRow
                            label="Labour cost"
                            formula={`€${fR(e.labour_rate_eur_hr)}/hr × ${f2(e.cycle_time_min)} min ÷ 60`}
                            result={`€${f2(c.labCost)}`}
                          />
                          <FormulaRow
                            label="Setup / part"
                            formula={`(€${fR(e.machine_rate_eur_hr)}+€${fR(e.labour_rate_eur_hr)})/hr × ${f2(e.setup_time_min)} min ÷ ${lotSize} pcs`}
                            result={`€${f2(c.setupPerPart)}`}
                          />
                          <FormulaRow
                            label="Tooling"
                            formula="per part amortised"
                            result={`€${f2(c.toolCost)}`}
                          />
                          <div className="flex justify-between pt-1.5 border-t border-[#1e2d4e]/10">
                            <span className="text-xs font-bold text-[#1e2d4e]">Step total</span>
                            <span className="font-mono text-xs font-bold text-[#1e2d4e]">€{f2(c.total)}</span>
                          </div>
                          {c.setupPerPart > 0 && (
                            <p className="text-[9px] text-gray-400 mt-1 italic">
                              Setup amortised over {lotSize} parts: €{f2(c.setupPerPart)}/part included in step total
                            </p>
                          )}
                        </div>

                        {/* Machining parameters display */}
                        {step.machining_params && (
                          <MachiningParamsDisplay
                            params={step.machining_params as unknown as Record<string, unknown>}
                            ctSec={step.cycle_time_sec}
                            onCTChange={ct => setF('cycle_time_min', ct)}
                            onConfigureClick={
                              quotationId && dbStepByNumber[step.step_number]
                                ? () => setMachEditorStep(dbStepByNumber[step.step_number])
                                : undefined
                            }
                          />
                        )}

                        {/* Machine rate basis */}
                        {step.machine_rate_basis && (
                          <MachineRatePanel
                            basis={step.machine_rate_basis as unknown as AIMachineHourlyRate}
                            computedRate={e.machine_rate_eur_hr}
                            onRateChange={rate => setF('machine_rate_eur_hr', rate)}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* ── SPECIAL DIRECT ── */}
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
            <div className="px-4 py-3 space-y-1.5">
              {sdLines.map((l, i) => (
                <div key={i} className="flex items-center justify-between text-sm">
                  <div>
                    <span className="text-gray-700">{l.label}</span>
                    {l.notes && <span className="text-gray-400 text-xs ml-1.5 italic">({l.notes})</span>}
                  </div>
                  <span className="font-mono text-[#1e2d4e]">€{f2(l.value_eur)}</span>
                </div>
              ))}
              <p className="text-[10px] text-gray-400 pt-1">Special direct costs are AI-sourced; edit in Step 5 assumptions if needed.</p>
            </div>
          )}
        </div>
      )}

      {/* ── OVERHEAD + BURDEN + QC ── */}
      <div className="border-t border-[#e5e8ef]">
        <SectionHeader
          title="Overhead + Burden + QC"
          total={ohTotal}
          open={ohOpen}
          onToggle={() => setOhOpen(v => !v)}
          onReset={() => { setOhEdit(initOh()); markDirty() }}
        />
        {ohOpen && (
          <div className="px-4 py-3 space-y-2">
            <p className="text-xs text-gray-400">
              Base: manufacturing cycle cost (€{f2(ohBase)}) — machine + labour rates × cycle times
            </p>
            <div className="grid grid-cols-2 gap-x-8 gap-y-2">
              <div className="flex items-center justify-between">
                <span className="text-gray-500 text-xs">Factory overhead</span>
                <EditInput value={ohEdit.overhead_pct} onChange={v => { setOhEdit(p => ({ ...p, overhead_pct: v })); markDirty() }} suffix="%" width="w-14" original={oh?.overhead_pct} />
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-400">€{f2(ohBase)} × {ohEdit.overhead_pct}%</span>
                <span className="font-mono font-semibold text-[#1e2d4e]">€{f2(ohAmount)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500 text-xs">Burden / facility</span>
                <EditInput value={ohEdit.burden_pct} onChange={v => { setOhEdit(p => ({ ...p, burden_pct: v })); markDirty() }} suffix="%" width="w-14" original={oh?.burden_pct} />
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-400">€{f2(ohBase)} × {ohEdit.burden_pct}%</span>
                <span className="font-mono font-semibold text-[#1e2d4e]">€{f2(burdenAmt)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500 text-xs">QC / inspection</span>
                <EditInput value={ohEdit.qc_pct} onChange={v => { setOhEdit(p => ({ ...p, qc_pct: v })); markDirty() }} suffix="%" width="w-14" original={oh?.qc_pct} />
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-gray-400">€{f2(ohBase)} × {ohEdit.qc_pct}%</span>
                <span className="font-mono font-semibold text-[#1e2d4e]">€{f2(qcAmt)}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── TOTALS SUMMARY ── */}
      <div className="border-t-2 border-[#1e2d4e]/15 bg-[#f7f8fa]">
        <div className="px-4 py-3 space-y-1.5">
          {/* Mini breakdown row */}
          <div className="grid grid-cols-4 gap-2 pb-2.5 border-b border-[#e5e8ef]">
            {[
              { label: 'Material',      value: matTotal },
              { label: 'Manufacturing', value: mfgTotal },
              { label: 'Overhead',      value: ohTotal  },
              { label: 'Special Direct',value: sdTotal  },
            ].map(({ label, value }) => (
              <div key={label} className="text-center">
                <div className="text-[9px] text-gray-400 uppercase tracking-wide mb-0.5">{label}</div>
                <div className="font-mono text-xs font-semibold text-[#1e2d4e]">€{f2(value)}</div>
              </div>
            ))}
          </div>
          <div className="flex justify-between items-center py-0.5">
            <span className="text-sm text-gray-600">Total direct cost</span>
            <span className="font-mono font-semibold text-[#1e2d4e]">€{f2(directTotal)}</span>
          </div>
          <div className="flex justify-between items-center py-0.5 text-gray-500">
            <span className="text-sm flex items-center gap-1.5">
              Margin
              <EditInput value={marginEdit} onChange={v => { setMarginEdit(v); markDirty() }} suffix="%" width="w-12" original={marginPct} />
              <span className="text-xs text-gray-400">— applied at final submission</span>
            </span>
            <span className="font-mono text-sm">+ €{f2(marginAmount)}</span>
          </div>
          <div className="flex justify-between items-center pt-2 border-t border-[#e5e8ef]">
            <span className="text-sm font-bold text-[#1e2d4e]">Final price (with margin)</span>
            <span className="font-mono font-bold text-[#e85c1a] text-base">€{f2(finalPrice)}</span>
          </div>
          {aiTotal > 0 && (
            <p className={cn(
              'text-[11px] font-mono text-center pt-0.5',
              Math.abs(delta) < 0.5 ? 'text-green-600' : delta > 0 ? 'text-orange-600' : 'text-blue-600',
            )}>
              {Math.abs(delta) < 0.5
                ? `✓ Direct cost matches AI estimate (€${f2(aiTotal)})`
                : `${delta > 0 ? '▲ +' : '▼ '}€${f2(Math.abs(delta))} vs AI estimate (€${f2(aiTotal)})`}
            </p>
          )}
        </div>
      </div>

      {/* ── RE-RUN AI WITH CONFIRMED VALUES ── */}
      {onRegenerate && (
        <div className="border-t border-[#e5e8ef] px-4 py-3 bg-white">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#1e2d4e]">Re-run AI with your confirmed values</p>
              <p className="text-[11px] text-gray-400 mt-0.5 leading-snug">
                Your edited factors are sent to AI as fixed constraints — it re-estimates remaining costs around them
              </p>
            </div>
            <button
              onClick={handleRegenerate}
              disabled={isRegenerating}
              className="flex-shrink-0 inline-flex items-center gap-1.5 px-4 py-2 bg-[#1e2d4e] hover:bg-[#2a3f6b] disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors"
            >
              {isRegenerating
                ? <><Loader2 className="w-3.5 h-3.5 animate-spin" />Re-estimating…</>
                : <><RefreshCw className="w-3.5 h-3.5" />Re-run AI Estimate</>
              }
            </button>
          </div>
        </div>
      )}

      {/* ── Re-estimate confirmation modal ── */}
      {showReestimateConfirm && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-orange-50 flex items-center justify-center flex-shrink-0">
                <AlertTriangle className="w-5 h-5 text-orange-500" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#1e2d4e]">Re-run AI Estimate?</h3>
                <p className="text-xs text-gray-500 mt-0.5">Your saved manual values will be replaced</p>
              </div>
            </div>
            <p className="text-sm text-gray-600 leading-relaxed">
              You have saved manual cost adjustments (€{f2(finalPrice)}). Re-running the AI will overwrite these with new AI-generated values.
            </p>
            <div className="flex gap-3 pt-1">
              <button
                onClick={() => setShowReestimateConfirm(false)}
                className="flex-1 px-4 py-2 rounded-lg border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors"
              >
                Keep my values
              </button>
              <button
                onClick={handleRegenerateConfirmed}
                className="flex-1 px-4 py-2 rounded-lg bg-[#e85c1a] hover:bg-[#d14e0f] text-white text-sm font-semibold transition-colors"
              >
                Re-estimate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MachiningParamsEditor modal ── */}
      {machEditorStep && quotationId && (
        <MachiningParamsEditor
          step={machEditorStep}
          quotationId={quotationId}
          onClose={() => setMachEditorStep(null)}
          onSaved={() => {
            setMachEditorStep(null)
            refetchDbSteps()
          }}
        />
      )}
    </div>
  )
}
