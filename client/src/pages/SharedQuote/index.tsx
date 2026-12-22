import React from 'react'
import { useParams, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle, AlertTriangle, Shield, Clock, Download } from 'lucide-react'
import { api } from '../../lib/api'
import { Skeleton } from '../../components/ui/skeleton'
import { cn } from '../../lib/utils'
import { usePageTitle } from '../../hooks/usePageTitle'
import { Logo } from '../../components/ui/logo'

function fmtEur(n: number | null | undefined) {
  if (n == null) return '—'
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n)
}
function fmtDate(s: string | null | undefined) {
  if (!s) return '—'
  return new Date(s).toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' })
}

export default function SharedQuote() {
  const { token } = useParams<{ token: string }>()
  usePageTitle('Shared Quotation')

  const { data, isLoading, error } = useQuery({
    queryKey: ['shared-quote', token],
    queryFn: () => api.share.view(token!),
    enabled: !!token,
    retry: false,
  })

  const quote = data?.quote as any
  const part  = data?.part  as any

  return (
    <div className="min-h-screen bg-[#f4f6fb]">
      {/* Top bar */}
      <header className="bg-[#1e2d4e] px-6 py-4 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2">
          <Logo size="sm" inverted />
        </Link>
        <div className="flex items-center gap-2 text-xs text-white/50">
          <Shield className="w-3.5 h-3.5" />
          Read-only shared view
        </div>
      </header>

      <div className="max-w-4xl mx-auto px-6 py-8 space-y-6">
        {isLoading ? (
          <div className="space-y-4">
            {[1, 2, 3].map(i => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}
          </div>
        ) : error ? (
          <div className="text-center py-16 space-y-3">
            <AlertTriangle className="w-10 h-10 text-amber-400 mx-auto" />
            <p className="text-base font-semibold text-[#0f1729]">Share link not found or expired</p>
            <p className="text-sm text-[#9aa3b2]">This link may have been revoked or has passed its 30-day validity.</p>
            <Link to="/login" className="inline-block mt-2 text-sm text-[#1e2d4e] hover:underline font-medium">
              Sign in to ProqrIQ →
            </Link>
          </div>
        ) : !quote ? null : (
          <>
            {/* Cover */}
            <div className="bg-[#1e2d4e] text-white rounded-2xl p-6">
              <p className="text-xs text-white/40 uppercase tracking-widest mb-1">ProqrIQ · Shared Quotation</p>
              <h1 className="text-2xl font-bold">{part?.part_name ?? 'Quotation'}</h1>
              {part?.part_number && <p className="text-sm text-white/60 mt-0.5">{part.part_number}</p>}
              <div className="flex flex-wrap gap-4 mt-4 text-xs text-white/50">
                <span>Prepared by: <span className="text-white/80">{data?.created_by_name ?? '—'}</span></span>
                <span>Date: <span className="text-white/80">{fmtDate(quote.created_at)}</span></span>
                {quote.expires_at && (
                  <span className="flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    Link valid until {fmtDate(quote.expires_at)}
                  </span>
                )}
              </div>
            </div>

            {/* Status + approval */}
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="bg-white rounded-2xl border border-[#e5e8ef] p-5">
                <p className="text-xs text-[#9aa3b2] uppercase tracking-wide font-semibold mb-1">Status</p>
                <p className={cn(
                  'text-sm font-semibold capitalize',
                  quote.status === 'approved' ? 'text-green-600' : 'text-amber-600',
                )}>{(quote.status as string).replace(/_/g, ' ')}</p>
                {quote.ceo_approved && (
                  <div className="flex items-center gap-1.5 mt-2 text-xs text-green-600">
                    <CheckCircle className="w-3.5 h-3.5" /> CEO approved {fmtDate(quote.approved_at)}
                  </div>
                )}
              </div>
              <div className="bg-white rounded-2xl border border-[#e5e8ef] p-5">
                <p className="text-xs text-[#9aa3b2] uppercase tracking-wide font-semibold mb-1">Confidence Score</p>
                <p className={cn(
                  'text-2xl font-bold font-mono',
                  (quote.confidence_score ?? 0) >= 90 ? 'text-green-600'
                  : (quote.confidence_score ?? 0) >= 70 ? 'text-amber-600'
                  : 'text-red-600',
                )}>
                  {quote.confidence_score != null ? `${quote.confidence_score.toFixed(0)}%` : '—'}
                </p>
              </div>
            </div>

            {/* Part details */}
            {part && (
              <div className="bg-white rounded-2xl border border-[#e5e8ef] p-5">
                <h2 className="text-sm font-semibold text-[#0f1729] mb-3">Part Specification</h2>
                <div className="grid sm:grid-cols-3 gap-3 text-xs">
                  {[
                    ['Commodity', part.commodity_type],
                    ['Material', part.material_grade],
                    ['Process', part.manufacturing_process],
                    ['Supplier Country', quote.supplier_country],
                    ['Annual Volume', quote.annual_volume ? String(quote.annual_volume) : null],
                    ['Lot Size', quote.lot_size ? String(quote.lot_size) : null],
                  ].filter(([, v]) => v).map(([label, value]) => (
                    <div key={label as string}>
                      <p className="text-[#9aa3b2] font-medium uppercase tracking-wide text-[10px]">{label}</p>
                      <p className="text-[#0f1729] font-semibold mt-0.5 capitalize">{value}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Pricing */}
            <div className="bg-white rounded-2xl border border-[#e5e8ef] overflow-hidden">
              <div className="px-5 py-3 border-b border-[#e5e8ef]">
                <h2 className="text-sm font-semibold text-[#0f1729]">Cost Summary</h2>
              </div>
              <div className="grid sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[#e5e8ef]">
                {[
                  { label: 'Should-Cost (pre-margin)', value: fmtEur(quote.overall_cost_eur as number) },
                  { label: `Margin (${quote.margin_pct ?? 16}%)`, value: quote.overall_cost_eur && quote.margin_pct
                    ? fmtEur((quote.overall_cost_eur as number) * ((quote.margin_pct as number) / 100))
                    : '—' },
                  { label: 'Final Price', value: fmtEur(quote.final_price_eur as number), highlight: true },
                ].map(({ label, value, highlight }) => (
                  <div key={label} className="p-5 text-center">
                    <p className="text-xs text-[#9aa3b2] uppercase tracking-wide font-semibold mb-1">{label}</p>
                    <p className={cn('text-xl font-bold font-mono', highlight ? 'text-[#1e2d4e]' : 'text-[#4a5568]')}>{value}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Cost lines */}
            {(data?.cost_lines?.length ?? 0) > 0 && (
              <div className="bg-white rounded-2xl border border-[#e5e8ef] overflow-hidden">
                <div className="px-5 py-3 border-b border-[#e5e8ef]">
                  <h2 className="text-sm font-semibold text-[#0f1729]">Cost Lines</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-[#f8f9fc] border-b border-[#e5e8ef]">
                        {['Category', 'Label', 'Value (EUR)', 'Source Tier'].map(h => (
                          <th key={h} className="text-left px-5 py-2.5 text-[#9aa3b2] font-semibold uppercase tracking-wide">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f1f3f7]">
                      {(data!.cost_lines as any[]).map((cl: any) => (
                        <tr key={cl.id}>
                          <td className="px-5 py-3 font-medium text-[#0f1729] capitalize">{cl.category?.replace(/_/g, ' ')}</td>
                          <td className="px-5 py-3 text-[#4a5568]">{cl.label}</td>
                          <td className="px-5 py-3 font-mono text-[#4a5568]">{fmtEur(cl.value_eur)}</td>
                          <td className="px-5 py-3 text-[#9aa3b2]">{cl.source_tier ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Routing */}
            {quote.routing_path && (
              <div className="bg-white rounded-2xl border border-[#e5e8ef] p-5">
                <h2 className="text-sm font-semibold text-[#0f1729] mb-2">Manufacturing Routing</h2>
                <p className="text-sm text-[#4a5568]">{quote.routing_path}</p>
              </div>
            )}

            {/* Footer */}
            <div className="text-center py-4 space-y-2">
              <p className="text-xs text-[#9aa3b2]">
                This is a read-only view shared from ProqrIQ. All cost estimates are AI-generated and must be validated by qualified engineers.
              </p>
              <Link to="/login" className="inline-block text-xs text-[#1e2d4e] hover:underline font-medium">
                Sign in to ProqrIQ to cost your own parts →
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
