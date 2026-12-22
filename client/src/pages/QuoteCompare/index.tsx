import React from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { ArrowLeft, TrendingUp, TrendingDown, Minus, AlertTriangle } from 'lucide-react'
import { format } from 'date-fns'
import { api } from '../../lib/api'
import { Skeleton } from '../../components/ui/skeleton'
import { Badge } from '../../components/ui/badge'

const FMT = (n: number | null | undefined) =>
  n != null ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'

const CATEGORY_LABEL: Record<string, string> = {
  material:       'Material',
  manufacturing:  'Manufacturing',
  special_direct: 'Special Direct',
  overheads:      'Overheads',
}

function DeltaChip({ delta, pct }: { delta: number; pct: number }) {
  if (Math.abs(pct) < 0.5) return <span className="text-xs text-[#9aa3b2] font-mono">≈ same</span>
  const up = delta > 0
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${up ? 'text-red-600' : 'text-green-600'}`}>
      {up ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
      {up ? '+' : ''}{pct.toFixed(1)}%
    </span>
  )
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    draft: 'bg-[#f1f3f7] text-[#9aa3b2]',
    in_review: 'bg-blue-50 text-blue-700',
    pending_approval: 'bg-amber-50 text-amber-700',
    approved: 'bg-green-50 text-green-700',
    archived: 'bg-[#f1f3f7] text-[#9aa3b2]',
  }
  return <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${map[status] ?? map.draft}`}>{status.replace(/_/g, ' ')}</span>
}

export default function QuoteCompare() {
  const [params] = useSearchParams()
  const a = params.get('a') ?? ''
  const b = params.get('b') ?? ''

  const { data, isLoading, error } = useQuery({
    queryKey: ['compare', a, b],
    queryFn:  () => api.quotes.compare(a, b),
    enabled:  !!a && !!b,
  })

  if (!a || !b) return (
    <div className="p-8 text-center">
      <AlertTriangle className="w-10 h-10 text-amber-500 mx-auto mb-3" />
      <p className="text-sm text-[#4a5568]">Use <code className="bg-[#f4f6fb] px-1 rounded">/quotes/compare?a=ID&b=ID</code> to compare two quotes.</p>
    </div>
  )

  if (isLoading) return (
    <div className="max-w-5xl mx-auto p-8 space-y-4">
      {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14 rounded-xl" />)}
    </div>
  )

  if (error || !data) return (
    <div className="p-8 text-center text-sm text-[#9aa3b2]">Could not load comparison. Check the quote IDs.</div>
  )

  const { a: qA, b: qB } = data as any
  const linesA = (qA.cost_lines ?? []) as any[]
  const linesB = (qB.cost_lines ?? []) as any[]

  const categories = ['material', 'manufacturing', 'special_direct', 'overheads']
  const catRows = categories.map(cat => {
    const sumA = linesA.filter((l: any) => l.category === cat).reduce((s: number, l: any) => s + (l.value_eur ?? 0), 0)
    const sumB = linesB.filter((l: any) => l.category === cat).reduce((s: number, l: any) => s + (l.value_eur ?? 0), 0)
    const delta = sumB - sumA
    const pct   = sumA > 0 ? (delta / sumA) * 100 : 0
    return { cat, sumA, sumB, delta, pct }
  })

  const totalA = qA.overall_cost_eur ?? 0
  const totalB = qB.overall_cost_eur ?? 0
  const totalDelta = totalB - totalA
  const totalPct   = totalA > 0 ? (totalDelta / totalA) * 100 : 0

  return (
    <div className="max-w-5xl mx-auto px-6 py-8">
      {/* Header */}
      <div className="flex items-center gap-3 mb-8">
        <Link to="/quotes" className="p-1.5 rounded-lg hover:bg-[#f4f6fb] text-[#9aa3b2] hover:text-[#4a5568]">
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-[#0f1729]">Quote comparison</h1>
          <p className="text-sm text-[#9aa3b2]">Side-by-side cost breakdown</p>
        </div>
      </div>

      {/* Quote header cards */}
      <div className="grid grid-cols-2 gap-4 mb-6">
        {([['A', qA], ['B', qB]] as [string, any][]).map(([label, q]) => (
          <motion.div
            key={label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-white rounded-xl border border-[#e5e8ef] p-5"
          >
            <div className="flex items-start justify-between mb-2">
              <span className="text-xs font-bold text-[#9aa3b2] uppercase tracking-wide">Quote {label}</span>
              <StatusBadge status={q.status} />
            </div>
            <p className="text-sm font-semibold text-[#0f1729] truncate">{q.part?.part_name ?? 'Unknown part'}</p>
            <p className="text-xs text-[#9aa3b2] mb-3">{q.part?.part_number ?? q.id.slice(0,8).toUpperCase()}</p>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-extrabold font-mono text-[#0f1729]">€{FMT(q.overall_cost_eur)}</span>
            </div>
            <p className="text-xs text-[#9aa3b2] mt-1">
              Confidence: <span className="font-medium text-[#4a5568]">{q.confidence_score ?? '—'}%</span>
              {q.created_at && <> · {format(new Date(q.created_at), 'dd MMM yyyy')}</>}
            </p>
            <Link to={`/quotes/${q.id}`} className="mt-2 inline-block text-xs text-[#1e2d4e] hover:underline">View quote →</Link>
          </motion.div>
        ))}
      </div>

      {/* Cost breakdown table */}
      <div className="bg-white rounded-xl border border-[#e5e8ef] overflow-hidden mb-6">
        <div className="grid grid-cols-[1fr_1fr_1fr_auto] bg-[#f4f6fb] border-b border-[#e5e8ef]">
          <div className="px-5 py-3 text-xs font-bold text-[#9aa3b2] uppercase tracking-wide">Category</div>
          <div className="px-5 py-3 text-xs font-bold text-[#9aa3b2] uppercase tracking-wide text-right">Quote A</div>
          <div className="px-5 py-3 text-xs font-bold text-[#9aa3b2] uppercase tracking-wide text-right">Quote B</div>
          <div className="px-5 py-3 text-xs font-bold text-[#9aa3b2] uppercase tracking-wide text-right">Change</div>
        </div>

        {catRows.map(({ cat, sumA, sumB, delta, pct }, i) => (
          <motion.div
            key={cat}
            initial={{ opacity: 0, x: -4 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: i * 0.05 }}
            className="grid grid-cols-[1fr_1fr_1fr_auto] border-b border-[#f4f6fb] last:border-0 hover:bg-[#fafbff]"
          >
            <div className="px-5 py-4 text-sm font-medium text-[#0f1729]">{CATEGORY_LABEL[cat] ?? cat}</div>
            <div className="px-5 py-4 text-sm font-mono text-[#4a5568] text-right">€{FMT(sumA)}</div>
            <div className="px-5 py-4 text-sm font-mono text-[#4a5568] text-right">€{FMT(sumB)}</div>
            <div className="px-5 py-4 text-right"><DeltaChip delta={delta} pct={pct} /></div>
          </motion.div>
        ))}

        {/* Total row */}
        <div className="grid grid-cols-[1fr_1fr_1fr_auto] bg-[#f4f6fb] border-t-2 border-[#e5e8ef]">
          <div className="px-5 py-4 text-sm font-bold text-[#0f1729]">Total</div>
          <div className="px-5 py-4 text-sm font-bold font-mono text-[#0f1729] text-right">€{FMT(totalA)}</div>
          <div className="px-5 py-4 text-sm font-bold font-mono text-[#0f1729] text-right">€{FMT(totalB)}</div>
          <div className="px-5 py-4 text-right">
            <DeltaChip delta={totalDelta} pct={totalPct} />
          </div>
        </div>
      </div>

      {/* Confidence comparison */}
      <div className="grid grid-cols-2 gap-4">
        {([['A', qA], ['B', qB]] as [string, any][]).map(([label, q]) => {
          const conf = q.confidence_score ?? 0
          const color = conf >= 90 ? '#16a34a' : conf >= 70 ? '#d97706' : '#dc2626'
          return (
            <div key={label} className="bg-white rounded-xl border border-[#e5e8ef] p-5">
              <p className="text-xs font-semibold text-[#9aa3b2] mb-2 uppercase tracking-wide">Quote {label} · Confidence</p>
              <div className="flex items-center gap-3">
                <div className="flex-1 h-2 bg-[#f4f6fb] rounded-full overflow-hidden">
                  <div className="h-full rounded-full transition-all" style={{ width: `${conf}%`, background: color }} />
                </div>
                <span className="text-sm font-bold font-mono" style={{ color }}>{conf}%</span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
