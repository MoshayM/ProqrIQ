import React, { useState, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { Zap, RefreshCw, ChevronDown, ChevronUp, ChevronLeft, AlertTriangle, Loader2, X, Timer, CheckCircle2, MessageSquare, Save } from 'lucide-react'
import CostBreakdownDetail from './CostBreakdownDetail'
import { motion, AnimatePresence } from 'framer-motion'
import { api, extractApiError, extractApiErrorCode } from '../../../lib/api';
import { useQuoteContext } from '../../../contexts/QuoteContext';
import { Button } from '../../../components/ui/button';
import { Card, CardContent } from '../../../components/ui/card';
import { HelpTooltip } from '../../../components/ui/HelpTooltip';
import { AIBadge } from '../../../components/ui/AIBadge';
import type { CostEstimateResult, AIValueEngineering } from '@shared/types';

const CATEGORY_LABELS: Record<string, string> = {
  material: 'Material',
  manufacturing: 'Manufacturing',
  special_direct: 'Special Direct',
  overheads: 'Overheads',
  assembly: 'Assembly',
  component: 'Components',
};

const TIER_CONFIG: Record<number, { label: string; className: string }> = {
  1: { label: 'KB',      className: 'bg-green-100 text-green-800'  },
  2: { label: 'User',    className: 'bg-blue-100 text-blue-800'    },
  3: { label: 'Std',     className: 'bg-purple-100 text-purple-800'},
  4: { label: 'Bench',   className: 'bg-amber-100 text-amber-800'  },
  5: { label: 'Assumed', className: 'bg-red-100 text-red-800'      },
};

const PROGRESS_MESSAGES = [
  'Searching knowledge base...',
  'Matching historical data...',
  'Calculating material costs...',
  'Estimating cycle times...',
  'Running overhead calculations...',
  'Finalising estimate...',
];

const formatEur = (value: number) =>
  new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(value);

function veSavingsRange(ve: AIValueEngineering): string | null {
  if (ve.saving_eur != null) return `€${ve.saving_eur.toFixed(0)}`;
  if (ve.saving_pct != null) return `${ve.saving_pct}%`;
  return null;
}

// ─── Suggested answers for common question types ──────────────────────────────
function getSuggestions(question: string): string[] {
  const q = question.toLowerCase()
  if (q.includes('material') && (q.includes('grade') || q.includes('type'))) {
    return ['DC01 (mild steel)', 'DC04 (deep draw steel)', 'ALS1 Si (boron steel)', '1.4301 (stainless)', 'ABS plastic', 'PA66-GF30 (glass-filled nylon)', 'A380 aluminium die-cast', 'EN AW-6082 aluminium']
  }
  if (q.includes('process') || q.includes('manufactur') || q.includes('production method')) {
    return ['Injection Moulding', 'Die Casting', 'Stamping / Pressing', 'CNC Machining', 'Sheet Metal Forming', 'Sand Casting', 'Extrusion', 'Additive Manufacturing']
  }
  // weight/mass MUST be checked before volume — "net weight or volume" contains "volume"
  // but should return gram suggestions, not pcs/year
  if (q.includes('weight') || q.includes('mass')) {
    return ['< 50 g', '50–200 g', '200 g – 1 kg', '1 – 5 kg', '5 – 20 kg', '> 20 kg']
  }
  if (q.includes('dimension') || q.includes('size') || q.includes('thickness') || q.includes(' l ') || q.includes(' w ') || q.includes('billet')) {
    return ['< 50 mm', '50–100 mm', '100–300 mm', '300–500 mm', '> 500 mm']
  }
  if (q.includes('annual') || q.includes('quantity') || q.includes('volume') || q.includes('production volume')) {
    return ['100 pcs/year', '500 pcs/year', '1,000 pcs/year', '5,000 pcs/year', '10,000 pcs/year', '50,000+ pcs/year']
  }
  if (q.includes('surface') || q.includes('finish') || q.includes('coating')) {
    return ['Ra 0.8 μm (fine)', 'Ra 1.6 μm (standard)', 'Ra 3.2 μm (rough)', 'Zinc plated', 'Powder coated', 'Anodised', 'As machined', 'Mirror polished']
  }
  if (q.includes('tolerance') || q.includes('precision') || q.includes('class') || q.includes('bore') || q.includes('grinding')) {
    return ['ISO 2768-m (medium)', 'ISO 2768-f (fine)', 'ISO 2768-c (coarse)', 'IT6', 'IT7', 'IT8', 'As per drawing', 'No tight tolerances']
  }
  if (q.includes('country') || q.includes('supplier') || q.includes('region') || q.includes('locat')) {
    return ['Germany', 'China', 'India', 'Czech Republic', 'Romania', 'Poland', 'Mexico', 'Turkey']
  }
  if (q.includes('heat treat') || q.includes('hardening')) {
    return ['None', 'Case hardening', 'Through hardening', 'Nitriding', 'Annealing', 'Normalising']
  }
  return []
}

// ─── Clarification Modal ──────────────────────────────────────────────────────
interface ClarificationModalProps {
  questions: string[]
  answers: Record<number, string>
  onChange: (answers: Record<number, string>) => void
  onSubmit: () => void
  onCancel: () => void
  isSubmitting: boolean
}

function ClarificationModal({ questions, answers, onChange, onSubmit, onCancel, isSubmitting }: ClarificationModalProps) {
  const setAnswer = (i: number, val: string) => onChange({ ...answers, [i]: val })

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{ duration: 0.2 }}
        className="bg-white rounded-2xl w-full max-w-xl shadow-2xl my-auto"
      >
        {/* Header */}
        <div className="flex items-start justify-between p-6 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 flex items-center justify-center">
              <MessageSquare className="w-5 h-5 text-amber-600" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#1e2d4e]">Help the AI estimate better</h3>
              <p className="text-xs text-gray-500 mt-0.5">Answer these questions to improve confidence above 70%</p>
            </div>
          </div>
          <button onClick={onCancel} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Questions */}
        <div className="p-6 space-y-6 max-h-[60vh] overflow-y-auto">
          {questions.map((q, i) => {
            const suggestions = getSuggestions(q)
            const selected = answers[i] ?? ''
            return (
              <div key={i} className="space-y-2.5">
                <div className="flex items-start gap-2">
                  <span className="flex-shrink-0 w-5 h-5 rounded-full bg-amber-100 text-amber-700 text-[10px] font-bold flex items-center justify-center mt-0.5">
                    {i + 1}
                  </span>
                  <p className="text-sm font-medium text-[#1e2d4e] leading-snug">{q}</p>
                </div>

                {/* Suggestion chips */}
                {suggestions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pl-7">
                    {suggestions.map(s => (
                      <button
                        key={s}
                        onClick={() => setAnswer(i, selected === s ? '' : s)}
                        className={[
                          'px-2.5 py-1 rounded-full text-xs font-medium border transition-all',
                          selected === s
                            ? 'bg-[#e85c1a] text-white border-[#e85c1a]'
                            : 'bg-white text-gray-600 border-gray-200 hover:border-[#e85c1a] hover:text-[#e85c1a]',
                        ].join(' ')}
                      >
                        {selected === s && <CheckCircle2 className="w-3 h-3 inline mr-1" />}
                        {s}
                      </button>
                    ))}
                  </div>
                )}

                {/* Free-text input */}
                <div className="pl-7">
                  <input
                    type="text"
                    value={suggestions.includes(selected) ? '' : selected}
                    onChange={e => setAnswer(i, e.target.value)}
                    placeholder={suggestions.length ? 'Or type a custom answer…' : 'Type your answer…'}
                    className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-700 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#e85c1a]/30 focus:border-[#e85c1a] transition-colors"
                  />
                </div>
              </div>
            )
          })}
        </div>

        {/* Footer */}
        <div className="flex gap-3 p-6 border-t border-gray-100">
          <Button variant="outline" onClick={onCancel} disabled={isSubmitting} className="flex-1">
            Skip for now
          </Button>
          <Button
            onClick={onSubmit}
            disabled={isSubmitting || Object.keys(answers).length === 0}
            className="flex-1 bg-[#e85c1a] hover:bg-[#d14e0f] text-white font-semibold"
          >
            {isSubmitting ? (
              <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Re-estimating…</>
            ) : (
              <><Zap className="w-4 h-4 mr-2" />Re-run estimate</>
            )}
          </Button>
        </div>
      </motion.div>
    </div>
  )
}

// ─── Main Step 4 ──────────────────────────────────────────────────────────────
export default function Step4() {
  const context  = useQuoteContext()
  const estimate = context.costEstimate

  const estimateError     = context.estimateError
  const estimateErrorCode = context.estimateErrorCode

  const [isRunning,              setIsRunning]              = useState(false)
  const [progressIndex,          setProgressIndex]          = useState(0)
  const [elapsedSecs,            setElapsedSecs]            = useState(0)
  const [retryCountdown,         setRetryCountdown]         = useState<number | null>(null)
  const [showRegenerateModal,    setShowRegenerateModal]    = useState(false)
  const [regenerateInstructions, setRegenerateInstructions] = useState('')
  const [isRegenerating,         setIsRegenerating]         = useState(false)
  const [showReasoning,          setShowReasoning]          = useState(false)
  const [diffSummary,            setDiffSummary]            = useState<string | null>(null)
  const [estimationTime,         setEstimationTime]         = useState<number | null>(null)
  const [showClarification,      setShowClarification]      = useState(false)
  const [clarificationAnswers,   setClarificationAnswers]   = useState<Record<number, string>>({})
  const [detailIsDirty,          setDetailIsDirty]          = useState(false)
  const estimationStartRef = useRef<number | null>(null)
  const retryTimerRef      = useRef<ReturnType<typeof setInterval> | null>(null)
  const detailSaveRef      = useRef<{ save: () => Promise<void> }>({ save: async () => {} })

  useEffect(() => {
    if (!isRunning) { setElapsedSecs(0); return }
    const interval = setInterval(() => {
      setProgressIndex(prev => (prev + 1) % PROGRESS_MESSAGES.length)
    }, 1500)
    const ticker = setInterval(() => {
      setElapsedSecs(prev => prev + 1)
    }, 1000)
    return () => { clearInterval(interval); clearInterval(ticker) }
  }, [isRunning])

  // Auto-retry countdown for transient AI errors
  useEffect(() => {
    if (retryCountdown === null) return
    if (retryCountdown <= 0) {
      setRetryCountdown(null)
      handleRunEstimate()
      return
    }
    const t = setTimeout(() => setRetryCountdown(prev => (prev ?? 1) - 1), 1000)
    return () => clearTimeout(t)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retryCountdown])

  // Pre-populate clarification answers from data already in the wizard context
  const autoAnswerFromContext = (question: string): string => {
    const q = question.toLowerCase()
    const da = context.drawingAnalysis
    const pp = context.productionParams
    if ((q.includes('dimension') || q.includes(' l ') || q.includes(' w ') || q.includes('billet') || q.includes('length') || q.includes('width')) && da?.dimensions_json) {
      const d = da.dimensions_json as any
      const l = d.l_mm ?? d.length_mm ?? d.L
      const w = d.w_mm ?? d.width_mm ?? d.W
      const h = d.h_mm ?? d.height_mm ?? d.H ?? d.thickness_mm
      return [l && `L=${l}mm`, w && `W=${w}mm`, h && `H=${h}mm`].filter(Boolean).join(' ')
    }
    if ((q.includes('weight') || q.includes('mass')) && da?.net_weight_g != null) {
      return `${da.net_weight_g} g`
    }
    if ((q.includes('annual') || q.includes('quantity') || q.includes('volume')) && pp.annual_volume) {
      return `${pp.annual_volume} pcs/year`
    }
    if ((q.includes('lot') || q.includes('batch size')) && pp.lot_size) {
      return `${pp.lot_size} pcs`
    }
    if ((q.includes('material') || q.includes('grade')) && da?.material_grade) {
      return da.material_grade
    }
    if ((q.includes('process') || q.includes('manufactur')) && da?.manufacturing_process) {
      return da.manufacturing_process
    }
    if ((q.includes('surface') || q.includes('finish') || q.includes('coating')) && da?.surface_finish) {
      return da.surface_finish
    }
    if ((q.includes('tolerance') || q.includes('precision') || q.includes('class')) && da?.tolerance_class) {
      return da.tolerance_class
    }
    return ''
  }

  const handleRunEstimate = async () => {
    if (!context.quotationId) {
      toast.error('No quotation ID found. Please restart the wizard.')
      return
    }
    setIsRunning(true)
    context.setEstimateError(null)
    if (retryTimerRef.current) clearInterval(retryTimerRef.current)
    setRetryCountdown(null)
    setProgressIndex(0)
    estimationStartRef.current = performance.now()
    try {
      const result = await api.ai.estimateCost({
        quotation_id: context.quotationId,
        part: {
          id:                    context.partId ?? '',
          part_name:             context.drawingAnalysis?.part_name ?? 'Unknown Part',
          part_number:           context.drawingAnalysis?.part_number ?? null,
          drawing_number:        null,
          commodity_type:        context.drawingAnalysis?.commodity_type ?? null,
          material_grade:        context.drawingAnalysis?.material_grade ?? null,
          dimensions_json:       context.drawingAnalysis?.dimensions_json ?? null,
          net_weight_g:          context.drawingAnalysis?.net_weight_g ?? null,
          surface_finish:        context.drawingAnalysis?.surface_finish ?? null,
          tolerance_class:       context.drawingAnalysis?.tolerance_class ?? null,
          manufacturing_process: context.drawingAnalysis?.manufacturing_process ?? null,
        },
        production: {
          supplier_country:         context.productionParams.supplier_country         ?? 'Germany',
          supplier_currency:        context.productionParams.supplier_currency        ?? 'EUR',
          annual_volume:            context.productionParams.annual_volume            ?? 1000,
          lot_size:                 context.productionParams.lot_size                 ?? 100,
          lots_per_year:            context.productionParams.lots_per_year            ?? 10,
          shifts_per_day:           context.productionParams.shifts_per_day          ?? 1,
          annual_production_hours:  context.productionParams.annual_production_hours  ?? 1760,
          procurement_type:         (context.productionParams.procurement_type as any) ?? 'in_house',
          current_cart_price:       context.productionParams.current_cart_price       ?? null,
          target_cart_price:        context.productionParams.target_cart_price        ?? null,
        },
        drawing_analysis:    context.drawingAnalysis ?? null,
        exchange_rate:       1.0,
        exchange_rate_source: 'default',
      })

      if (estimationStartRef.current !== null) {
        setEstimationTime((performance.now() - estimationStartRef.current) / 1000)
      }

      context.setCostEstimate(result as CostEstimateResult)

      // Low-confidence path: server returned clarification questions and no cost lines
      if (result.clarification_questions?.length && (result.cost_lines?.length ?? 0) === 0) {
        // Pre-fill any answers the wizard already knows
        const autoAnswers: Record<number, string> = {}
        result.clarification_questions.forEach((q: string, i: number) => {
          const ans = autoAnswerFromContext(q)
          if (ans) autoAnswers[i] = ans
        })
        setClarificationAnswers(autoAnswers)
        setShowClarification(true)
        const prefilledCount = Object.keys(autoAnswers).length
        if (prefilledCount > 0) {
          toast.info(`${prefilledCount} answer${prefilledCount > 1 ? 's' : ''} pre-filled from your drawing and production data — review and re-run.`)
        } else {
          toast.warning('More information needed — please answer the questions below.')
        }
      } else if ((result.cost_lines?.length ?? 0) > 0) {
        context.setEstimateError(null)
        await api.quotes.update(context.quotationId, {
          confidence_score: result.confidence_score,
          kb_coverage_pct:  result.kb_coverage_pct,
          overall_cost_eur: result.overall_cost_eur,
        })
        toast.success('AI estimate complete!')
      } else {
        context.setEstimateError(
          'The AI could not produce a confident estimate. Try adding more detail in Step 3 (material, process, volume) and retry.',
          'AI_LOW_CONFIDENCE',
        )
      }
    } catch (err: unknown) {
      const msg  = extractApiError(err, 'AI is busy — please try again in a moment.')
      const code = extractApiErrorCode(err)
      context.setEstimateError(msg, code)

      // For transient errors auto-retry once after 15s
      const isTransient = code === 'AI_BUSY' || code === 'AI_FAILED' || code === 'AI_ALL_PROVIDERS_FAILED'
      if (isTransient) {
        toast.error('AI servers are overloaded — retrying automatically in 15s…', { duration: 14000 })
        setRetryCountdown(15)
      } else {
        toast.error(msg, { duration: 8000 })
      }
    } finally {
      setIsRunning(false)
    }
  }

  const handleClarificationSubmit = async () => {
    if (!context.quotationId) return
    setShowClarification(false)
    setIsRegenerating(true)
    const questions = estimate?.clarification_questions ?? []
    const lines = questions
      .map((q, i) => clarificationAnswers[i] ? `${q} → ${clarificationAnswers[i]}` : '')
      .filter(Boolean)
    const instructions = lines.join('\n') || 'Please re-estimate with all available context.'

    const regenStart = performance.now()
    try {
      const result = await api.ai.regenerate({
        quotation_id: context.quotationId,
        instructions,
      })
      setEstimationTime((performance.now() - regenStart) / 1000)
      context.setCostEstimate(result.estimate)
      if (result.diff_summary) setDiffSummary(result.diff_summary)
      await api.quotes.update(context.quotationId, {
        confidence_score: result.estimate.confidence_score,
        kb_coverage_pct:  result.estimate.kb_coverage_pct,
        overall_cost_eur: result.estimate.overall_cost_eur,
      })
      toast.success('Estimate updated with your answers!')
    } catch (err: unknown) {
      toast.error(extractApiError(err, 'Could not update estimate — please try again.'))
    } finally {
      setIsRegenerating(false)
    }
  }

  const handleRegenerate = async () => {
    if (!context.quotationId) return
    setIsRegenerating(true)
    const regenStart = performance.now()
    try {
      const result = await api.ai.regenerate({
        quotation_id: context.quotationId,
        instructions: regenerateInstructions,
      })
      setEstimationTime((performance.now() - regenStart) / 1000)
      context.setCostEstimate(result.estimate)
      if (result.diff_summary) setDiffSummary(result.diff_summary)
      setShowRegenerateModal(false)
      setRegenerateInstructions('')
      toast.success('Estimate regenerated!')
    } catch (err: unknown) {
      toast.error(extractApiError(err, 'AI is busy — please try again in a moment.'))
    } finally {
      setIsRegenerating(false)
    }
  }

  const groupedLines = estimate?.cost_lines?.reduce<Record<string, typeof estimate.cost_lines>>(
    (acc, line) => {
      if (!acc[line.category]) acc[line.category] = []
      acc[line.category].push(line)
      return acc
    }, {}
  ) ?? {}

  // ── Loading spinner ───────────────────────────────────────────────────────
  if (isRunning) {
    const isSlow = elapsedSecs >= 45
    const isVeryLong = elapsedSecs >= 120
    return (
      <div className="flex flex-col items-center justify-center min-h-[420px] space-y-8 py-12">
        <div className="relative w-24 h-24">
          <span className="absolute inset-0 rounded-full border-4 border-[#e85c1a]/20 animate-ping" style={{ animationDuration: '1.8s' }} />
          <span className="absolute inset-2 rounded-full border-4 border-[#e85c1a]/40 animate-ping" style={{ animationDuration: '1.4s', animationDelay: '0.3s' }} />
          <div className="absolute inset-4 rounded-full bg-[#e85c1a]/10 flex items-center justify-center">
            <Zap className="w-8 h-8 text-[#e85c1a]" />
          </div>
        </div>
        <div className="text-center max-w-xs">
          <p className="text-xl font-bold text-[#1e2d4e]">AI Engine Running</p>
          <p className="text-[#9aa3b2] mt-2 text-sm min-h-[20px] transition-all duration-500">{PROGRESS_MESSAGES[progressIndex]}</p>
          <p className="text-xs text-[#9aa3b2] mt-1">{elapsedSecs}s elapsed</p>
        </div>
        <div className="flex flex-wrap justify-center gap-2 max-w-sm">
          {PROGRESS_MESSAGES.map((msg, i) => (
            <span key={i} className={`px-3 py-1 rounded-full text-xs font-medium transition-all duration-300 ${
              i < progressIndex  ? 'bg-[#1e2d4e] text-white' :
              i === progressIndex ? 'bg-[#e85c1a] text-white scale-105' :
              'bg-[#f1f3f7] text-[#9aa3b2]'
            }`}>{msg}</span>
          ))}
        </div>
        {isSlow && (
          <div className={`max-w-sm w-full rounded-xl p-4 border text-center space-y-2 ${
            isVeryLong
              ? 'bg-red-50 border-red-200'
              : 'bg-amber-50 border-amber-200'
          }`}>
            <p className={`text-sm font-semibold ${isVeryLong ? 'text-red-800' : 'text-amber-800'}`}>
              {isVeryLong
                ? 'Taking unusually long — consider cancelling'
                : 'Still calculating… complex parts can take up to 2 minutes'}
            </p>
            <p className={`text-xs ${isVeryLong ? 'text-red-600' : 'text-amber-600'}`}>
              {isVeryLong
                ? 'The AI server may be under load. Cancel and retry in a moment.'
                : 'The AI is searching the knowledge base and building your cost breakdown.'}
            </p>
            {isVeryLong && (
              <button
                onClick={() => setIsRunning(false)}
                className="mt-1 px-4 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold rounded-lg transition-colors"
              >
                Cancel & Retry Later
              </button>
            )}
          </div>
        )}
      </div>
    )
  }

  // ── Ready to run (no estimate yet) ───────────────────────────────────────
  if (!estimate) {
    return (
      <div className="space-y-6">
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-2xl font-bold text-[#1e2d4e]">AI Cost Estimate</h2>
            <p className="text-gray-500 mt-1">Run the AI engine to generate a cost estimate for this part.</p>
          </div>
          <button
            onClick={() => context.setStep(3)}
            className="inline-flex items-center gap-1 text-sm text-[#e85c1a] hover:text-[#c94d10] font-medium transition-colors mt-1"
          >
            <ChevronLeft className="w-4 h-4" />
            Back to Production
          </button>
        </div>

        {estimateError && (
          <div className={`border rounded-xl p-4 ${
            estimateErrorCode === 'AI_RATE_LIMITED'
              ? 'bg-amber-50 border-amber-200'
              : 'bg-red-50 border-red-200'
          }`}>
            <div className="flex items-start gap-3">
              <AlertTriangle className={`w-5 h-5 flex-shrink-0 mt-0.5 ${
                estimateErrorCode === 'AI_RATE_LIMITED' ? 'text-amber-600' : 'text-red-600'
              }`} />
              <div className="flex-1">
                <p className={`font-semibold text-sm ${
                  estimateErrorCode === 'AI_RATE_LIMITED' ? 'text-amber-800' : 'text-red-800'
                }`}>
                  {estimateErrorCode === 'AI_RATE_LIMITED'
                    ? 'Rate limit reached'
                    : estimateErrorCode === 'AI_BUDGET_EXCEEDED'
                    ? 'AI budget exhausted'
                    : estimateErrorCode === 'AI_NOT_CONFIGURED'
                    ? 'AI not configured'
                    : 'Estimate failed'}
                </p>
                <p className={`text-sm mt-0.5 ${
                  estimateErrorCode === 'AI_RATE_LIMITED' ? 'text-amber-700' : 'text-red-700'
                }`}>{estimateError}</p>
                {retryCountdown !== null && (
                  <p className="text-xs text-gray-500 mt-1">
                    Auto-retrying in <span className="font-semibold tabular-nums">{retryCountdown}s</span>…
                    <button
                      onClick={() => { setRetryCountdown(null); context.setEstimateError(null) }}
                      className="ml-2 underline text-gray-500 hover:text-gray-700"
                    >
                      Cancel
                    </button>
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-col items-center justify-center min-h-[300px] space-y-4">
          <div className="w-20 h-20 rounded-full bg-orange-50 flex items-center justify-center">
            <Zap className="w-10 h-10 text-[#e85c1a]" />
          </div>
          <div className="text-center">
            <p className="text-lg font-semibold text-gray-800">
              {estimateError ? 'Retry Estimate' : 'Ready to Estimate'}
            </p>
            <p className="text-gray-500 text-sm mt-1">The AI will analyse your part and production parameters</p>
            {retryCountdown !== null && (
              <p className="text-xs text-[#e85c1a] mt-1 font-medium">Retrying in {retryCountdown}s…</p>
            )}
          </div>
          <Button
            onClick={handleRunEstimate}
            disabled={retryCountdown !== null}
            className="bg-[#e85c1a] hover:bg-[#d14e0f] text-white px-8 h-12 text-base font-semibold disabled:opacity-60"
          >
            <Zap className="w-5 h-5 mr-2" />
            {estimateError ? 'Retry AI Estimate' : 'Run AI Estimate'}
          </Button>
        </div>
      </div>
    )
  }

  // ── Estimate result ───────────────────────────────────────────────────────
  return (
    <>
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2.5 mb-1">
            <h2 className="text-2xl font-bold text-[#1e2d4e]">AI Cost Estimate</h2>
            <AIBadge label="AI-generated" />
          </div>
          <p className="text-gray-500">Review the AI-generated cost breakdown below.</p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <button
            onClick={() => context.setStep(3)}
            className="inline-flex items-center gap-1 text-sm text-[#e85c1a] hover:text-[#c94d10] font-medium transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            Back to Production
          </button>
          <div className="flex items-center gap-2 text-sm flex-wrap justify-end">
            <span className={`px-3 py-1 rounded-full font-medium ${
              estimate.confidence_score >= 80 ? 'bg-green-100 text-green-800' :
              estimate.confidence_score >= 70 ? 'bg-yellow-100 text-yellow-800' :
              'bg-red-100 text-red-800'
            }`}>
              {estimate.confidence_score}% confident
            </span>
            <HelpTooltip content="≥80% high confidence; ≥70% acceptable; <70% estimate is blocked and clarification questions are shown." />
            {estimate.kb_coverage_pct != null && (
              <span className="px-3 py-1 rounded-full bg-gray-100 text-gray-700 font-medium">
                {estimate.kb_coverage_pct}% KB coverage
              </span>
            )}
          </div>
          <AnimatePresence>
            {estimationTime !== null && (
              <motion.span initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="flex items-center gap-1 text-xs text-[#9aa3b2]">
                <Timer className="w-3 h-3" />
                Generated in {estimationTime.toFixed(1)}s
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Low confidence — open clarification popup */}
      {estimate.confidence_score < 70 && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-semibold text-amber-800">
                Confidence too low ({estimate.confidence_score}%) — estimate blocked
              </p>
              <p className="text-sm text-amber-700 mt-1">
                Answer a few questions to help the AI improve its estimate.
              </p>
              <button
                onClick={() => {
                  const autoAnswers: Record<number, string> = {}
                  estimate?.clarification_questions?.forEach((q: string, i: number) => {
                    const ans = autoAnswerFromContext(q)
                    if (ans) autoAnswers[i] = ans
                  })
                  setClarificationAnswers(autoAnswers)
                  setShowClarification(true)
                }}
                className="mt-3 inline-flex items-center gap-1.5 px-4 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold rounded-lg transition-colors"
              >
                <MessageSquare className="w-4 h-4" />
                Answer questions
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Diff summary */}
      {diffSummary && (
        <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
          <p className="text-sm font-semibold text-blue-800 mb-1">Regeneration Summary</p>
          <p className="text-sm text-blue-700">{diffSummary}</p>
          <button onClick={() => setDiffSummary(null)} className="text-xs text-blue-500 mt-1 underline">Dismiss</button>
        </div>
      )}

      {/* Cost breakdown table */}
      {estimate.cost_lines?.length > 0 && (
        <Card>
          <CardContent className="pt-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="py-3 px-3 text-left text-gray-500 font-medium">Description</th>
                    <th className="py-3 px-3 text-right text-gray-500 font-medium">Cost (EUR)</th>
                    <th className="py-3 px-3 text-center text-gray-500 font-medium">
                      <span className="flex items-center justify-center gap-1">
                        Source
                        <HelpTooltip content="Data source tier (1–5). KB = knowledge base. User = manual. Std = industry standard. Bench = benchmark. Assumed = AI inference." />
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(groupedLines).map(([category, lines]) => (
                    <React.Fragment key={category}>
                      <tr className="bg-gray-50">
                        <td colSpan={3} className="py-2 px-3 font-semibold text-gray-700 text-xs uppercase tracking-wide">
                          {CATEGORY_LABELS[category] || category}
                        </td>
                      </tr>
                      {lines.map((line, idx) => {
                        const tier = TIER_CONFIG[line.source_tier] || { label: `T${line.source_tier}`, className: 'bg-gray-100 text-gray-700' }
                        return (
                          <tr key={idx} className="border-b border-gray-50 hover:bg-gray-50/50">
                            <td className="py-2 px-3 text-gray-700">
                              {line.label}
                              {line.notes && <span className="text-gray-400 text-xs ml-1 italic">({line.notes})</span>}
                            </td>
                            <td className="py-2 px-3 text-right font-mono">{formatEur(line.value_eur)}</td>
                            <td className="py-2 px-3 text-center">
                              <span className={`px-2 py-0.5 rounded text-xs font-medium ${tier.className}`}>{tier.label}</span>
                            </td>
                          </tr>
                        )
                      })}
                    </React.Fragment>
                  ))}
                  <tr className="border-t-2 border-gray-300 bg-gray-50">
                    <td className="py-3 px-3 font-bold text-[#1e2d4e] text-base">Total</td>
                    <td className="py-3 px-3 text-right font-bold font-mono text-[#1e2d4e] text-base">
                      {formatEur(estimate.overall_cost_eur)}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Detailed editable cost calculation breakdown */}
      {(estimate.material_breakdowns?.length > 0 || estimate.cycle_time_steps?.length > 0) && (
        <CostBreakdownDetail
          estimate={estimate}
          lotSize={context.productionParams?.lot_size ?? 100}
          marginPct={16}
          isRegenerating={isRegenerating}
          quotationId={context.quotationId ?? undefined}
          drawingAnalysis={context.drawingAnalysis ?? null}
          userNetWeightG={context.drawingAnalysis?.net_weight_g ?? null}
          costingOverrides={context.costingOverrides}
          onDirtyChange={setDetailIsDirty}
          saveTriggerRef={detailSaveRef}
          onSaveCosting={context.quotationId ? async (payload) => {
            const result = await api.quotes.saveCosting(context.quotationId!, payload)
            context.setCostEstimate({ ...estimate, overall_cost_eur: payload.final_total_eur, final_price_eur: payload.final_price_eur })
            context.setCostingOverrides({ ...payload, saved_at: new Date().toISOString() })
            return result
          } : undefined}
          onRegenerate={async (instructions) => {
            if (!context.quotationId) return
            setIsRegenerating(true)
            const t0 = performance.now()
            try {
              const result = await api.ai.regenerate({ quotation_id: context.quotationId, instructions })
              setEstimationTime((performance.now() - t0) / 1000)
              context.setCostEstimate(result.estimate)
              context.setCostingOverrides(null) // AI regeneration clears manual overrides
              if (result.diff_summary) setDiffSummary(result.diff_summary)
              await api.quotes.update(context.quotationId, {
                confidence_score: result.estimate.confidence_score,
                kb_coverage_pct:  result.estimate.kb_coverage_pct,
                overall_cost_eur: result.estimate.overall_cost_eur,
              })
              toast.success('Estimate re-run with your confirmed values!')
            } catch (err: unknown) {
              toast.error(extractApiError(err, 'Could not regenerate — please try again.'))
            } finally {
              setIsRegenerating(false)
            }
          }}
        />
      )}

      {/* Value Engineering */}
      {(estimate.value_engineering?.length ?? 0) > 0 && (
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-2.5 mb-3">
              <h3 className="font-semibold text-[#1e2d4e]">Value Engineering Opportunities</h3>
              <AIBadge label="AI-suggested" variant="suggestion" />
            </div>
            <div className="space-y-3">
              {estimate.value_engineering.map((ve, idx) => {
                const savingsRange = veSavingsRange(ve)
                return (
                  <div key={idx} className="border border-gray-200 rounded-lg p-4">
                    <div className="flex items-start justify-between mb-1">
                      <p className="font-medium text-gray-900">{ve.suggestion}</p>
                      {savingsRange && (
                        <span className="px-2 py-0.5 bg-green-100 text-green-800 text-xs rounded-full ml-2 flex-shrink-0">{savingsRange}</span>
                      )}
                    </div>
                    <p className="text-sm text-gray-600 mb-1">{ve.notes ?? ''}</p>
                    <p className="text-sm text-gray-500 italic">{ve.effort ?? ''}</p>
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>
      )}

      {/* AI Reasoning */}
      {estimate.ai_reasoning && (
        <Card>
          <CardContent className="pt-6">
            <button onClick={() => setShowReasoning(v => !v)} className="flex items-center justify-between w-full text-left">
              <div className="flex items-center gap-2.5">
                <h3 className="font-semibold text-[#1e2d4e]">AI Reasoning</h3>
                <AIBadge label="AI-generated" variant="reasoning" />
              </div>
              {showReasoning ? <ChevronUp className="w-4 h-4 text-gray-400" /> : <ChevronDown className="w-4 h-4 text-gray-400" />}
            </button>
            {showReasoning && (
              <pre className="mt-3 text-sm text-gray-600 whitespace-pre-wrap font-sans leading-relaxed">{estimate.ai_reasoning}</pre>
            )}
          </CardContent>
        </Card>
      )}

      {/* Action buttons */}
      <div className="flex gap-3 flex-wrap">
        <Button variant="outline" onClick={() => setShowRegenerateModal(true)} className="flex-1" disabled={isRegenerating}>
          {isRegenerating ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Updating…</> : <><RefreshCw className="w-4 h-4 mr-2" />Regenerate</>}
        </Button>
        {detailIsDirty && (
          <Button
            variant="outline"
            onClick={() => detailSaveRef.current.save()}
            className="flex-1 border-green-500 text-green-700 hover:bg-green-50 hover:border-green-600"
          >
            <Save className="w-4 h-4 mr-2" />Save Changes
          </Button>
        )}
        <Button
          onClick={() => context.setStep(5)}
          disabled={estimate.confidence_score < 70}
          className="flex-1 bg-[#e85c1a] hover:bg-[#d14e0f] text-white font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
        >
          Confirm & Continue
        </Button>
      </div>

      {/* Regenerate Modal */}
      {showRegenerateModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl">
            <div className="flex items-center justify-between p-6 border-b">
              <h3 className="text-lg font-semibold text-[#1e2d4e]">Regenerate Estimate</h3>
              <button onClick={() => setShowRegenerateModal(false)} className="p-1 rounded hover:bg-gray-100 text-gray-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Additional Instructions</label>
                <textarea
                  rows={4}
                  value={regenerateInstructions}
                  onChange={e => setRegenerateInstructions(e.target.value)}
                  placeholder="e.g. Use aluminium instead of steel. Add extra 15% overhead for complex tooling."
                  className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#e85c1a] focus:border-transparent resize-none"
                />
              </div>
              <div className="flex gap-3">
                <Button variant="outline" onClick={() => setShowRegenerateModal(false)} className="flex-1" disabled={isRegenerating}>Cancel</Button>
                <Button onClick={handleRegenerate} disabled={isRegenerating} className="flex-1 bg-[#e85c1a] hover:bg-[#d14e0f] text-white font-semibold">
                  {isRegenerating ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Regenerating…</> : <><RefreshCw className="w-4 h-4 mr-2" />Regenerate</>}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>

    {/* Clarification popup (outside scrolling container) */}
    <AnimatePresence>
      {showClarification && estimate?.clarification_questions?.length && (
        <ClarificationModal
          questions={estimate.clarification_questions}
          answers={clarificationAnswers}
          onChange={setClarificationAnswers}
          onSubmit={handleClarificationSubmit}
          onCancel={() => setShowClarification(false)}
          isSubmitting={isRegenerating}
        />
      )}
    </AnimatePresence>
    </>
  )
}
