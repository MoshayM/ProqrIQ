import React, { useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Check, ChevronLeft, Loader2 } from 'lucide-react'
import { useQuoteContext, QuoteProvider, type WizardStep } from '../../contexts/QuoteContext'
import { Button } from '../../components/ui/button'
import { Logo } from '../../components/ui/logo'
import Step1 from './steps/Step1'
import Step2 from './steps/Step2'
import Step3 from './steps/Step3'
import Step4 from './steps/Step4'
import Step5 from './steps/Step5'
import Step6 from './steps/Step6'
import { cn } from '../../lib/utils'
import { usePageTitle } from '../../hooks/usePageTitle'
import { api } from '../../lib/api'

const STEPS = [
  { number: 1, label: 'Drawing' },
  { number: 2, label: 'Geometry' },
  { number: 3, label: 'Production' },
  { number: 4, label: 'Estimate' },
  { number: 5, label: 'Assumptions' },
  { number: 6, label: 'Review' },
]

function NewQuoteInner() {
  usePageTitle('New Quote')
  const context = useQuoteContext()
  const { currentStep, maxStepReached, setStep } = context
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const resumeId = searchParams.get('resume')
  const [resumeLoading, setResumeLoading] = useState(false)

  // Load saved draft data in the background — wizard shell always renders immediately
  useEffect(() => {
    if (!resumeId) return
    setResumeLoading(true)
    ;(async () => {
      try {
        const quote: any = await api.quotes.get(resumeId)
        context.setQuotationId(quote.id)

        if (quote.supplier_country) {
          context.setProductionParams({
            supplier_country:        quote.supplier_country,
            supplier_currency:       quote.supplier_currency ?? 'EUR',
            annual_volume:           quote.annual_volume ?? 1000,
            lot_size:                quote.lot_size ?? 100,
            lots_per_year:           quote.lots_per_year ?? 10,
            shifts_per_day:          quote.shifts_per_day ?? 1,
            annual_production_hours: quote.annual_production_hours ?? 1760,
            procurement_type:        quote.procurement_type ?? 'in_house',
            current_cart_price:      quote.current_cart_price ?? null,
            target_cart_price:       quote.target_cart_price ?? null,
          })
        }

        if (quote.part_id) {
          context.setPartId(quote.part_id)
          try {
            const part: any = await api.parts.get(quote.part_id)
            if (part?.ai_inference_json) {
              const inf: any = part.ai_inference_json
              context.setDrawingAnalysis({
                ...inf,
                feature_feasibility_checks: Array.isArray(inf?.feature_feasibility_checks)
                  ? inf.feature_feasibility_checks
                  : [],
              })
            } else if (part) {
              context.setDrawingAnalysis({
                part_name:             part.part_name,
                part_number:           part.part_number ?? null,
                commodity_type:        part.commodity_type,
                material_grade:        part.material_grade ?? null,
                manufacturing_process: part.manufacturing_process ?? null,
                surface_finish:        part.surface_finish ?? null,
                tolerance_class:       part.tolerance_class ?? null,
                dimensions_json:       part.dimensions_json ?? null,
                net_weight_g:          part.net_weight_g ?? null,
                feasibility:           'feasible',
                feasibility_notes:     null,
                inferred_process_steps:[],
                confidence_score:      quote.confidence_score ?? 80,
                raw_analysis:          {},
                feature_feasibility_checks: [],
              })
            }
          } catch { /* part fetch failed — continue without drawing analysis */ }
        }

        if (quote.cost_lines?.length > 0) {
          context.setCostEstimate({
            confidence_score:    quote.confidence_score ?? 0,
            kb_coverage_pct:     quote.kb_coverage_pct ?? 0,
            overall_cost_eur:    quote.overall_cost_eur ?? 0,
            final_price_eur:     quote.final_price_eur ?? 0,
            one_time_cost_eur:   quote.one_time_cost_eur ?? 0,
            routing_path:        quote.routing_path ?? '',
            ai_reasoning:        (quote as any).ai_reasoning ?? quote.ai_reasoning_json ?? '',
            clarification_questions: null,
            weight_calc:         (quote as any).weight_calc         ?? null,
            feasibility_checks:  (quote as any).feasibility_checks  ?? [],
            cost_lines: (quote.cost_lines as any[]).map((l: any) => ({
              category:    l.category,
              label:       l.sub_item,
              value_eur:   l.cost_eur ?? 0,
              source_tier: l.source_tier,
              source_ref:  l.source_label ?? null,
              is_one_time: false,
              notes:       l.assumption_note ?? null,
              sort_order:  l.display_order ?? 0,
            })),
            cycle_time_steps: (quote.cycle_time_steps as any[] ?? []).map((s: any) => {
              const rawParams = s.machining_params_json
                ? (() => { try { return JSON.parse(s.machining_params_json) } catch { return null } })()
                : null
              const { machine_rate_basis = null, ...machiningParamsOnly } = rawParams ?? {}
              return {
                step_number:         s.step_number,
                process_name:        s.process_name,
                machine_model:       s.machine_model ?? null,
                cycle_time_sec:      s.cycle_time_sec ?? (s.machine_cycle_time_min != null ? s.machine_cycle_time_min * 60 : null),
                setup_time_min:      s.setup_time_min ?? s.machine_setup_time_min ?? null,
                labour_cost_eur:     s.labour_cost_eur ?? s.labour_cost_per_part ?? null,
                machine_cost_eur:    s.machine_cost_eur ?? s.machine_cost_per_part ?? null,
                machine_rate_eur_hr: s.machine_rate_eur_hr ?? s.machine_rate_per_hr ?? null,
                labour_rate_eur_hr:  s.labour_rate_eur_hr ?? s.labour_rate_per_hr ?? null,
                notes:               s.notes ?? null,
                source_tier:         s.source_tier ?? 5,
                machining_params:    rawParams ? machiningParamsOnly : null,
                machine_rate_basis:  machine_rate_basis ?? null,
              }
            }),
            material_breakdowns: (quote.material_breakdowns as any[] ?? []).map((m: any) => ({
              material_name:    m.material_name,
              material_grade:   m.material_grade ?? m.grade ?? null,
              quantity_kg:      m.quantity_kg ?? m.weight_per_part_kg ?? null,
              price_per_kg_eur: m.price_per_kg_eur ?? null,
              scrap_pct:        m.scrap_pct ?? (m.scrap_factor != null ? (m.scrap_factor - 1) * 100 : null),
              total_cost_eur:   m.total_cost_eur ?? m.cost_per_part_eur ?? null,
              source_tier:      m.source_tier ?? 5,
              source_ref:       m.source_ref ?? m.source_label ?? null,
              notes:            m.notes ?? null,
            })),
            assumptions:         quote.assumptions         ?? [],
            value_engineering:   quote.value_engineering   ?? [],
            overhead_detail:     (quote as any).overhead_detail ?? null,
          })

          // Load saved manual costing overrides if present
          if ((quote as any).costing_overrides) {
            context.setCostingOverrides((quote as any).costing_overrides)
          }
        }

        let step: WizardStep = 1
        if (quote.cost_lines?.length > 0)                 step = 5
        else if (quote.part_id && quote.supplier_country) step = 4
        else if (quote.part_id)                           step = 3
        setStep(step)
      } catch {
        // restore failed — stay at step 1
      } finally {
        setResumeLoading(false)
      }
    })()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeId])

  const renderStep = () => {
    switch (currentStep) {
      case 1: return <Step1 />
      case 2: return <Step2 />
      case 3: return <Step3 />
      case 4: return <Step4 />
      case 5: return <Step5 />
      case 6: return <Step6 />
      default: return <Step1 />
    }
  }

  const progress = ((currentStep - 1) / (STEPS.length - 1)) * 100

  return (
    <div className="min-h-screen bg-surface-2 pb-24 relative">
      {/* Resume loading overlay — sits on top, doesn't block shell from rendering */}
      <AnimatePresence>
        {resumeLoading && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-white/80 backdrop-blur-sm"
          >
            <div className="flex flex-col items-center gap-3 text-center">
              <Loader2 className="w-9 h-9 animate-spin text-[#e85c1a]" />
              <p className="text-sm font-semibold text-[#1e2d4e]">Restoring your draft…</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top stepper bar */}
      <div className="bg-white border-b border-[#e5e8ef] shadow-xs sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-8 py-4">
          {/* Brand + progress label row */}
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-3">
              <button
                onClick={() => navigate('/quotes')}
                className="p-1.5 rounded-lg hover:bg-surface-3 text-[#9aa3b2] hover:text-[#4a5568] transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <Logo size="sm" />
            </div>
            <span className="text-sm text-[#9aa3b2] font-medium">
              Step {currentStep} of {STEPS.length}
            </span>
          </div>

          {/* Step indicators */}
          <div className="flex items-center">
            {STEPS.map((step, index) => {
              const isActive    = step.number === currentStep
              const isVisited   = step.number <= maxStepReached && !isActive
              const isFuture    = step.number > maxStepReached

              return (
                <React.Fragment key={step.number}>
                  <div
                    className={cn('flex flex-col items-center', isVisited && 'cursor-pointer group')}
                    onClick={isVisited ? () => setStep(step.number as WizardStep) : undefined}
                    title={isVisited ? `Go back to ${step.label}` : undefined}
                  >
                    <motion.div
                      animate={{
                        scale: isActive ? 1.1 : 1,
                        backgroundColor: isVisited ? '#1e2d4e' : isActive ? '#e85c1a' : '#f1f3f7',
                        borderColor: isVisited ? '#1e2d4e' : isActive ? '#e85c1a' : '#e5e8ef',
                      }}
                      transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                      className={cn(
                        'w-8 h-8 rounded-full flex items-center justify-center text-sm font-semibold border-2 transition-colors',
                        isFuture && 'text-[#9aa3b2]',
                        (isVisited || isActive) && 'text-white',
                        isVisited && 'group-hover:opacity-80',
                      )}
                    >
                      {isVisited ? (
                        <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500 }}>
                          <Check className="w-3.5 h-3.5" />
                        </motion.span>
                      ) : step.number}
                    </motion.div>
                    <span className={cn(
                      'mt-1.5 text-xs whitespace-nowrap font-medium',
                      isActive   && 'text-brand',
                      isVisited  && 'text-navy group-hover:text-brand',
                      isFuture   && 'text-[#9aa3b2]',
                    )}>
                      {step.label}
                    </span>
                  </div>
                  {index < STEPS.length - 1 && (
                    <div className="flex-1 mx-2 mb-5 h-0.5 rounded-full overflow-hidden bg-[#e5e8ef]">
                      <motion.div
                        className="h-full bg-navy rounded-full"
                        animate={{ width: step.number < maxStepReached || step.number < currentStep ? '100%' : '0%' }}
                        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                      />
                    </div>
                  )}
                </React.Fragment>
              )
            })}
          </div>

          {/* Overall progress bar */}
          <div className="mt-3 h-1 rounded-full bg-[#e5e8ef] overflow-hidden">
            <motion.div
              className="h-full bg-brand rounded-full"
              animate={{ width: `${progress}%` }}
              transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            />
          </div>
        </div>
      </div>

      {/* Content area */}
      <div className="max-w-5xl mx-auto px-4 py-8">
        <AnimatePresence mode="wait">
          <motion.div
            key={currentStep}
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          >
            {renderStep()}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Bottom nav bar */}
      <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-[#e5e8ef] shadow-[0_-4px_12px_rgba(0,0,0,0.06)] px-8 py-4 flex justify-between items-center z-20">
        <Button
          variant="secondary"
          onClick={() => setStep((currentStep - 1) as 1 | 2 | 3 | 4 | 5 | 6)}
          disabled={currentStep === 1}
          iconLeft={<ChevronLeft className="w-4 h-4" />}
        >
          {currentStep > 1 ? `Back to ${STEPS[currentStep - 2].label}` : 'Back'}
        </Button>
        <div className="flex items-center gap-2">
          {STEPS.map(s => (
            <div
              key={s.number}
              className={cn(
                'w-1.5 h-1.5 rounded-full transition-all duration-300',
                s.number < currentStep ? 'bg-navy' : s.number === currentStep ? 'bg-brand w-4' : 'bg-[#e5e8ef]',
              )}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

export default function NewQuote() {
  return (
    <QuoteProvider>
      <NewQuoteInner />
    </QuoteProvider>
  )
}
