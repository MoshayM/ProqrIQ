import React, { useState, useMemo, useCallback, useEffect } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, ChevronRight, Settings2, Gauge, Clock, Zap,
  X, CheckCircle, AlertCircle, Info, Search,
} from 'lucide-react'
import { api } from '../../../lib/api'
import { computeCT, type ComputedResult } from './formulas'
import {
  ALL_OPERATION_TYPES,
  OPERATION_TYPE_BY_ID,
  OPERATION_TYPES_BY_CATEGORY,
  CATEGORY_LABELS,
  type OperationType,
  type OperationCategory,
  type FieldDef,
} from './operationTypes'

// ─── Types ────────────────────────────────────────────────────────────────────

interface CycleTimeStep {
  id: string
  step_number: number
  process_name: string
  machine_model: string | null
  machine_cycle_time_min: number | null
  operation_type: string | null
  machining_params_json: string | null
  notes: string | null
  source_tier: number
}

interface Props {
  step: CycleTimeStep
  quotationId: string
  onClose: () => void
  onSaved: () => void
}

// ─── Category icons (SVG paths) ───────────────────────────────────────────────

const CATEGORY_COLORS: Record<OperationCategory, string> = {
  milling:  'bg-blue-50 border-blue-200 text-blue-800',
  turning:  'bg-orange-50 border-orange-200 text-orange-800',
  drilling: 'bg-green-50 border-green-200 text-green-800',
  grinding: 'bg-purple-50 border-purple-200 text-purple-800',
  other:    'bg-gray-50 border-gray-200 text-gray-800',
}

const CATEGORY_HEADER_COLORS: Record<OperationCategory, string> = {
  milling:  'bg-blue-600 text-white',
  turning:  'bg-orange-600 text-white',
  drilling: 'bg-green-600 text-white',
  grinding: 'bg-purple-600 text-white',
  other:    'bg-gray-600 text-white',
}

// ─── Helper functions ─────────────────────────────────────────────────────────

function parseParams(json: string | null): Record<string, number | string> {
  if (!json) return {}
  try { return JSON.parse(json) } catch { return {} }
}

function defaultParams(opType: OperationType): Record<string, number | string> {
  const defaults: Record<string, number | string> = {}
  for (const f of opType.fields) {
    if (f.defaultValue !== undefined) defaults[f.key] = f.defaultValue
  }
  return defaults
}

function fmt(n: number | null, dp = 2): string {
  if (n == null || isNaN(n) || !isFinite(n)) return '—'
  return n.toFixed(dp)
}

// ─── Field Renderer ───────────────────────────────────────────────────────────

interface FieldProps {
  field:    FieldDef
  value:    number | string | undefined
  onChange: (key: string, v: number | string) => void
}

function Field({ field, value, onChange }: FieldProps) {
  const displayVal = value !== undefined ? String(value) : String(field.defaultValue ?? '')

  if (field.type === 'select') {
    return (
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">
          {field.label}
          {field.tooltip && (
            <span className="ml-1 text-gray-400 cursor-help" title={field.tooltip}>
              <Info className="inline w-3 h-3" />
            </span>
          )}
        </label>
        <select
          value={displayVal}
          onChange={e => onChange(field.key, e.target.value)}
          className="w-full text-sm border border-gray-200 rounded px-2 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-[#1e2d4e] text-gray-800"
        >
          {field.options?.map(o => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>
    )
  }

  if (field.type === 'text') {
    return (
      <div>
        <label className="block text-xs font-medium text-gray-600 mb-1">{field.label}</label>
        <input
          type="text"
          value={displayVal}
          onChange={e => onChange(field.key, e.target.value)}
          className="w-full text-sm border border-gray-200 rounded px-2 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-[#1e2d4e] text-gray-800"
        />
      </div>
    )
  }

  return (
    <div>
      <label className="block text-xs font-medium text-gray-600 mb-1">
        {field.label}
        {field.unit && <span className="ml-1 text-gray-400">({field.unit})</span>}
        {field.tooltip && (
          <span className="ml-1 text-gray-400 cursor-help" title={field.tooltip}>
            <Info className="inline w-3 h-3" />
          </span>
        )}
      </label>
      <div className="flex items-center gap-1">
        <input
          type="number"
          value={displayVal}
          min={field.min}
          step={field.step ?? 1}
          onChange={e => onChange(field.key, parseFloat(e.target.value) || 0)}
          className="flex-1 text-sm border border-gray-200 rounded px-2 py-1.5 bg-white focus:outline-none focus:ring-1 focus:ring-[#1e2d4e] font-mono text-gray-800"
        />
        {field.unit && (
          <span className="text-xs text-gray-500 w-10 flex-shrink-0">{field.unit}</span>
        )}
      </div>
    </div>
  )
}

// ─── Operation Gallery ────────────────────────────────────────────────────────

interface GalleryProps {
  onSelect: (opId: string) => void
  currentOpId: string | null
}

function OperationGallery({ onSelect, currentOpId }: GalleryProps) {
  const [search, setSearch] = useState('')
  const categories = Object.keys(OPERATION_TYPES_BY_CATEGORY) as OperationCategory[]

  const filtered = useMemo(() => {
    if (!search.trim()) return null  // show all by category
    const q = search.toLowerCase()
    return ALL_OPERATION_TYPES.filter(t => t.label.toLowerCase().includes(q) || t.category.includes(q))
  }, [search])

  return (
    <div className="flex flex-col h-full">
      {/* Search */}
      <div className="px-5 pb-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder="Search for cycle time step…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-sm border border-gray-200 rounded-lg bg-gray-50 focus:outline-none focus:ring-1 focus:ring-[#1e2d4e]"
          />
        </div>
      </div>

      {/* Grid */}
      <div className="flex-1 overflow-y-auto px-5 pb-5 space-y-5">
        {filtered ? (
          <div>
            <p className="text-xs text-gray-500 mb-2">{filtered.length} results</p>
            <div className="grid grid-cols-3 gap-2">
              {filtered.map(op => (
                <OpCard key={op.id} op={op} selected={op.id === currentOpId} onClick={() => onSelect(op.id)} />
              ))}
            </div>
          </div>
        ) : (
          categories.map(cat => {
            const ops = OPERATION_TYPES_BY_CATEGORY[cat]
            return (
              <div key={cat}>
                <h3 className={`text-xs font-bold uppercase tracking-wide px-2 py-1 rounded mb-2 inline-block ${CATEGORY_HEADER_COLORS[cat]}`}>
                  {CATEGORY_LABELS[cat]}
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  {ops.map(op => (
                    <OpCard key={op.id} op={op} selected={op.id === currentOpId} onClick={() => onSelect(op.id)} />
                  ))}
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

function OpCard({ op, selected, onClick }: { op: OperationType; selected: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`text-left rounded-lg border p-2.5 text-xs font-medium transition-all hover:shadow-sm flex items-start gap-2 group ${
        selected
          ? 'border-[#e85c1a] bg-orange-50 text-[#e85c1a] shadow-sm'
          : `${CATEGORY_COLORS[op.category]} hover:border-current`
      }`}
    >
      <Settings2 className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 opacity-70" />
      <span className="leading-tight">{op.label}</span>
    </button>
  )
}

// ─── Computed Output Bar ──────────────────────────────────────────────────────

function ComputedBar({ result, onApply }: { result: ComputedResult; onApply: () => void }) {
  const hasError = !!result.error
  const hasResult = result.ct_min != null

  return (
    <div className="border-t border-gray-200 bg-gray-50 px-5 py-3">
      {hasError ? (
        <div className="flex items-center gap-2 text-sm text-red-600">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{result.error}</span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          {/* Rotational speed */}
          <div className="flex items-center gap-1.5">
            <Gauge className="w-4 h-4 text-[#1e2d4e]" />
            <div>
              <div className="text-xs text-gray-500 leading-none">Rotational speed</div>
              <div className="text-sm font-mono font-semibold text-gray-800">
                {result.n_rpm != null ? `${result.n_rpm.toFixed(0)} rpm` : '—'}
              </div>
            </div>
          </div>

          {/* Feed rate */}
          <div className="flex items-center gap-1.5">
            <ChevronRight className="w-4 h-4 text-[#1e2d4e]" />
            <div>
              <div className="text-xs text-gray-500 leading-none">Feed rate</div>
              <div className="text-sm font-mono font-semibold text-gray-800">
                {result.feed_mm_per_min != null ? `${result.feed_mm_per_min.toFixed(1)} mm/min` : '—'}
              </div>
            </div>
          </div>

          {/* Cycle time */}
          <div className="flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-[#e85c1a]" />
            <div>
              <div className="text-xs text-gray-500 leading-none">Cycle time</div>
              <div className="text-sm font-mono font-bold text-[#e85c1a]">
                {hasResult ? (
                  result.ct_min! < 1
                    ? `${(result.ct_min! * 60).toFixed(1)} s`
                    : `${result.ct_min!.toFixed(3)} min`
                ) : '—'}
              </div>
            </div>
          </div>

          {/* Passes */}
          {result.num_passes != null && result.num_passes > 1 && (
            <div className="flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-gray-400" />
              <div>
                <div className="text-xs text-gray-500 leading-none">Passes</div>
                <div className="text-sm font-mono font-semibold text-gray-700">{result.num_passes}</div>
              </div>
            </div>
          )}

          {/* Torque */}
          {result.torque_nm != null && result.torque_nm > 0 && (
            <div className="flex items-center gap-1.5">
              <Settings2 className="w-4 h-4 text-gray-400" />
              <div>
                <div className="text-xs text-gray-500 leading-none">Torque (est.)</div>
                <div className="text-sm font-mono font-semibold text-gray-700">{result.torque_nm.toFixed(2)} Nm</div>
              </div>
            </div>
          )}

          {/* Apply button */}
          {hasResult && (
            <div className="ml-auto">
              <button
                onClick={onApply}
                className="flex items-center gap-1.5 px-4 py-1.5 bg-[#e85c1a] text-white text-sm font-semibold rounded-lg hover:bg-orange-700 transition-colors"
              >
                <CheckCircle className="w-4 h-4" />
                Apply CT to Step
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

type ViewMode = 'gallery' | 'form'

export function MachiningParamsEditor({ step, quotationId, onClose, onSaved }: Props) {
  const queryClient = useQueryClient()

  const initialOpId = step.operation_type ?? null
  const [mode, setMode]       = useState<ViewMode>(initialOpId ? 'form' : 'gallery')
  const [opId, setOpId]       = useState<string | null>(initialOpId)
  const [params, setParams]   = useState<Record<string, number | string>>(() => {
    const saved = parseParams(step.machining_params_json)
    if (initialOpId) {
      const op = OPERATION_TYPE_BY_ID[initialOpId]
      return op ? { ...defaultParams(op), ...saved } : saved
    }
    return saved
  })
  const [savedSuccess, setSavedSuccess] = useState(false)
  const [ctOverride, setCtOverride]     = useState<number | null>(null)

  const opType = opId ? OPERATION_TYPE_BY_ID[opId] : null

  // Auto-fill designation from step name
  useEffect(() => {
    if (opType && !params.designation) {
      setParams(p => ({ ...p, designation: step.process_name }))
    }
  }, [opType, step.process_name])

  // Compute live CT whenever params change
  const computed = useMemo<ComputedResult>(() => {
    if (!opType) return { n_rpm: null, feed_mm_per_min: null, ct_min: null, ct_sec: null, num_passes: null, torque_nm: null, error: 'No operation selected' }
    return computeCT(opType.formulaKey, params)
  }, [opType, params])

  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.cycleTime(quotationId).update(step.id, body),
    onSuccess: () => {
      setSavedSuccess(true)
      queryClient.invalidateQueries({ queryKey: ['cycle-times', quotationId] })
      setTimeout(() => { setSavedSuccess(false); onSaved() }, 1200)
    },
  })

  const handleSelectOp = useCallback((id: string) => {
    const op = OPERATION_TYPE_BY_ID[id]
    if (!op) return
    setOpId(id)
    setCtOverride(null)
    setParams(prev => ({
      ...defaultParams(op),
      designation: step.process_name,
      ...parseParams(step.machining_params_json),  // keep saved values if re-selecting same op
    }))
    setMode('form')
  }, [step])

  const handleParamChange = useCallback((key: string, v: number | string) => {
    setParams(prev => ({ ...prev, [key]: v }))
    setCtOverride(null)
  }, [])

  const handleApplyCT = useCallback(() => {
    if (computed.ct_min != null) setCtOverride(computed.ct_min)
  }, [computed])

  const handleSave = useCallback(() => {
    const finalCT = ctOverride ?? computed.ct_min
    mutation.mutate({
      operation_type:        opId,
      machining_params_json: JSON.stringify(params),
      machine_cycle_time_min: finalCT,
    })
  }, [opId, params, ctOverride, computed.ct_min, mutation])

  const basicFields    = opType?.fields.filter(f => f.section === 'basic')    ?? []
  const detailedFields = opType?.fields.filter(f => f.section === 'detailed') ?? []

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">

        {/* ── Header ── */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 bg-[#1e2d4e] text-white rounded-t-2xl flex-shrink-0">
          <div className="flex items-center gap-3">
            {mode === 'form' && (
              <button onClick={() => setMode('gallery')} className="p-1 hover:bg-white/10 rounded transition-colors">
                <ArrowLeft className="w-5 h-5" />
              </button>
            )}
            <div>
              <p className="text-xs text-blue-200 font-medium">
                Step {step.step_number} — Add cycle time step
              </p>
              <h2 className="text-base font-bold">
                {mode === 'gallery'
                  ? 'Select operation type'
                  : opType
                    ? `Set ${opType.label} cycle time step`
                    : 'Configure machining parameters'}
              </h2>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-white/10 rounded-lg transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ── Body ── */}
        <div className="flex-1 overflow-hidden flex flex-col">
          {mode === 'gallery' ? (
            <div className="flex-1 overflow-hidden pt-4">
              <OperationGallery onSelect={handleSelectOp} currentOpId={opId} />
            </div>
          ) : opType ? (
            <div className="flex-1 overflow-y-auto">
              {/* Two-panel params layout */}
              <div className="grid grid-cols-2 gap-5 p-5">
                {/* Basic parameters */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500 pb-1 border-b border-gray-100">
                    Basic parameters
                  </h3>
                  {basicFields.map(f => (
                    <Field key={f.key} field={f} value={params[f.key]} onChange={handleParamChange} />
                  ))}
                </div>

                {/* Detailed parameters */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500 pb-1 border-b border-gray-100">
                    Detailed parameters
                  </h3>
                  {detailedFields.map(f => (
                    <Field key={f.key} field={f} value={params[f.key]} onChange={handleParamChange} />
                  ))}
                </div>
              </div>

              {/* CT override manual field */}
              {ctOverride != null && (
                <div className="mx-5 mb-3 flex items-center gap-2 text-sm text-[#e85c1a] bg-orange-50 border border-orange-200 rounded-lg px-3 py-2">
                  <CheckCircle className="w-4 h-4 flex-shrink-0" />
                  CT applied: <span className="font-mono font-bold ml-1">{ctOverride.toFixed(3)} min</span>
                  <button onClick={() => setCtOverride(null)} className="ml-auto text-orange-400 hover:text-orange-600 text-xs underline">
                    Reset
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* ── Computed output bar (form mode only) ── */}
        {mode === 'form' && opType && (
          <ComputedBar result={computed} onApply={handleApplyCT} />
        )}

        {/* ── Footer ── */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-gray-200 bg-gray-50 flex-shrink-0 rounded-b-2xl">
          <div className="text-xs text-gray-500">
            {opType
              ? <span>Operation: <span className="font-medium text-gray-700">{opType.label}</span></span>
              : <span className="text-gray-400">Pick an operation from the gallery to configure parameters.</span>}
          </div>

          <div className="flex items-center gap-2">
            {savedSuccess && (
              <span className="flex items-center gap-1 text-sm text-green-600">
                <CheckCircle className="w-4 h-4" /> Saved!
              </span>
            )}
            {mode === 'form' && opType && (
              <>
                <button
                  onClick={() => setMode('gallery')}
                  className="px-3 py-1.5 text-sm text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-100 transition-colors"
                >
                  Change operation
                </button>
                <button
                  onClick={handleSave}
                  disabled={mutation.isPending}
                  className="px-4 py-1.5 text-sm font-semibold bg-[#1e2d4e] text-white rounded-lg hover:bg-[#162240] transition-colors disabled:opacity-50"
                >
                  {mutation.isPending ? 'Saving…' : 'Set cycle time step'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
