import React from 'react'
import { useParams, Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Download, AlertTriangle, CheckCircle, Printer } from 'lucide-react'
import { api } from '../../lib/api'
import { useAuth } from '../../hooks/useAuth'
import { useSubscription } from '../../hooks/useSubscription'
import { Button } from '../../components/ui/button'
import { Skeleton } from '../../components/ui/skeleton'
import { AIBadge } from '../../components/ui/AIBadge'
import { cn } from '../../lib/utils'
import { usePageTitle } from '../../hooks/usePageTitle'
import { exportNegotiationToPDF } from '../../services/pdfExport'

function fmtEur(n: number) {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(n)
}

function fmtDate(s: string) {
  return new Date(s).toLocaleDateString('en-IN', { year: 'numeric', month: 'long', day: 'numeric' })
}

export default function ReportPreview() {
  const { quoteId } = useParams<{ quoteId: string }>()
  const { user } = useAuth()
  const { plan } = useSubscription()
  usePageTitle('Negotiation Report')

  const { data: reports = [], isLoading } = useQuery({
    queryKey: ['negotiation-report', quoteId],
    queryFn: () => api.suppliers.getNegotiation(quoteId!),
    enabled: !!quoteId,
  })

  const { data: quotation } = useQuery({
    queryKey: ['quote', quoteId],
    queryFn: () => api.quotes.get(quoteId!),
    enabled: !!quoteId,
  })

  const report = reports[0]

  const compareResult = React.useMemo(() => {
    if (!report?.comparison_json) return null
    try { return JSON.parse(report.comparison_json) } catch { return null }
  }, [report])

  const talkingPoints: string[] = React.useMemo(() => {
    if (!report?.talking_points_json) return []
    try { return JSON.parse(report.talking_points_json) } catch { return [] }
  }, [report])

  function handleDownload() {
    if (!compareResult || !report) return
    exportNegotiationToPDF(
      quotation?.part?.name ?? 'Quotation',
      '',
      quoteId ?? null,
      compareResult,
      { recommended_target_eur: report.recommended_target_eur, talking_points: talkingPoints },
      { email: user?.email, id: user?.id, plan },
    )
  }

  return (
    <div className="min-h-screen bg-[#f8f9fc]">
      {/* Header bar */}
      <div className="sticky top-0 z-30 bg-white border-b border-[#e5e8ef] px-6 py-3 flex items-center justify-between print:hidden">
        <div className="flex items-center gap-3">
          <Link to={quoteId ? `/quotes/${quoteId}` : '/supplier-map'}
            className="inline-flex items-center gap-1.5 text-sm text-[#9aa3b2] hover:text-[#4a5568]">
            <ArrowLeft className="w-4 h-4" />
            Back
          </Link>
          <span className="text-[#e5e8ef]">|</span>
          <h1 className="text-sm font-semibold text-[#0f1729]">Negotiation Report Preview</h1>
          <AIBadge variant="suggestion" label="AI-assisted" />
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => window.print()}
            iconLeft={<Printer className="w-3.5 h-3.5" />}>
            Print
          </Button>
          <Button variant="primary" size="sm" onClick={handleDownload} disabled={!compareResult}
            iconLeft={<Download className="w-3.5 h-3.5" />}>
            Download PDF
          </Button>
        </div>
      </div>

      {/* Report body */}
      <div className="max-w-4xl mx-auto px-6 py-8 space-y-6 print:py-4 print:px-8">
        {isLoading ? (
          <div className="space-y-4">
            {[1, 2, 3].map(i => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}
          </div>
        ) : !report ? (
          <div className="text-center py-16">
            <p className="text-sm text-[#9aa3b2]">No negotiation report found for this quotation.</p>
            <p className="text-xs text-[#9aa3b2] mt-1">Generate one from the Supplier Map → Negotiate tab.</p>
          </div>
        ) : (
          <>
            {/* Cover */}
            <div className="bg-[#1e2d4e] text-white rounded-2xl p-6 space-y-1 print:rounded-none">
              <p className="text-xs text-white/50 uppercase tracking-widest font-medium">ProqrIQ</p>
              <h2 className="text-2xl font-bold">Supplier Negotiation Report</h2>
              <p className="text-sm text-white/70">
                {quotation?.part?.name ?? quoteId?.slice(0, 8).toUpperCase()} · Generated {fmtDate(report.created_at)}
              </p>
              <div className="flex items-center gap-4 pt-2 text-xs text-white/50">
                <span>Status: <span className="capitalize text-white/80">{report.status}</span></span>
                <span>Prepared by: <span className="text-white/80">{user?.email ?? '—'}</span></span>
              </div>
            </div>

            {/* Target price */}
            {report.recommended_target_eur != null && (
              <div className="bg-green-50 border border-green-200 rounded-2xl p-5 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-green-700 uppercase tracking-wide">Recommended Target Price</p>
                  <p className="text-3xl font-bold font-mono text-green-800 mt-1">
                    {fmtEur(report.recommended_target_eur)}
                  </p>
                  <p className="text-xs text-green-600 mt-0.5">Floored at our should-cost · AI-suggested</p>
                </div>
                {report.total_gap_eur != null && (
                  <div className="text-right">
                    <p className="text-xs text-green-700 font-medium">Total Gap</p>
                    <p className={cn('text-xl font-bold font-mono', report.total_gap_eur > 0 ? 'text-green-700' : 'text-red-600')}>
                      {report.total_gap_eur > 0 ? '+' : ''}{fmtEur(report.total_gap_eur)}
                    </p>
                    <p className="text-xs text-green-600">{report.total_gap_eur > 0 ? 'supplier cheaper' : 'supplier more expensive'}</p>
                  </div>
                )}
              </div>
            )}

            {/* Comparison table */}
            {compareResult?.by_category?.length > 0 && (
              <div className="bg-white rounded-2xl border border-[#e5e8ef] overflow-hidden">
                <div className="px-5 py-3 border-b border-[#e5e8ef]">
                  <h3 className="text-sm font-semibold text-[#0f1729]">Apple-to-Apple Cost Comparison</h3>
                  <p className="text-xs text-[#9aa3b2] mt-0.5">Deterministic — no AI in the numbers</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-[#f8f9fc] border-b border-[#e5e8ef]">
                        <th className="text-left px-5 py-2.5 text-[#9aa3b2] font-semibold uppercase tracking-wide">Category</th>
                        <th className="text-right px-4 py-2.5 text-[#9aa3b2] font-semibold uppercase tracking-wide">Our Cost</th>
                        <th className="text-right px-4 py-2.5 text-[#9aa3b2] font-semibold uppercase tracking-wide">Supplier</th>
                        <th className="text-right px-4 py-2.5 text-[#9aa3b2] font-semibold uppercase tracking-wide">Gap €</th>
                        <th className="text-right px-4 py-2.5 text-[#9aa3b2] font-semibold uppercase tracking-wide">Gap %</th>
                        <th className="text-center px-4 py-2.5 text-[#9aa3b2] font-semibold uppercase tracking-wide">Flag</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f1f3f7]">
                      {compareResult.by_category.map((cat: any) => (
                        <tr key={cat.category} className={cat.diverges ? 'bg-amber-50/40' : ''}>
                          <td className="px-5 py-3 font-medium text-[#0f1729] capitalize">{cat.category.replace(/_/g, ' ')}</td>
                          <td className="px-4 py-3 text-right font-mono text-[#4a5568]">{fmtEur(cat.our_total)}</td>
                          <td className="px-4 py-3 text-right font-mono text-[#4a5568]">{fmtEur(cat.supplier_total)}</td>
                          <td className={cn('px-4 py-3 text-right font-mono font-semibold', cat.delta_eur > 0 ? 'text-green-600' : 'text-red-600')}>
                            {cat.delta_eur > 0 ? '+' : ''}{fmtEur(cat.delta_eur)}
                          </td>
                          <td className={cn('px-4 py-3 text-right font-mono', cat.delta_pct > 0 ? 'text-green-600' : 'text-red-600')}>
                            {cat.delta_pct > 0 ? '+' : ''}{cat.delta_pct.toFixed(1)}%
                          </td>
                          <td className="px-4 py-3 text-center">
                            {cat.diverges
                              ? <AlertTriangle className="w-3.5 h-3.5 text-amber-500 mx-auto" />
                              : <CheckCircle className="w-3.5 h-3.5 text-emerald-500 mx-auto" />}
                          </td>
                        </tr>
                      ))}
                      {/* Total row */}
                      <tr className="bg-[#f8f9fc] font-bold">
                        <td className="px-5 py-3 text-[#0f1729]">TOTAL</td>
                        <td className="px-4 py-3" />
                        <td className="px-4 py-3" />
                        <td className={cn('px-4 py-3 text-right font-mono', (report.total_gap_eur ?? 0) > 0 ? 'text-green-600' : 'text-red-600')}>
                          {report.total_gap_eur != null ? ((report.total_gap_eur > 0 ? '+' : '') + fmtEur(report.total_gap_eur)) : '—'}
                        </td>
                        <td className="px-4 py-3" />
                        <td className="px-4 py-3 text-center">
                          {compareResult.divergence_flag
                            ? <AlertTriangle className="w-3.5 h-3.5 text-amber-500 mx-auto" />
                            : <CheckCircle className="w-3.5 h-3.5 text-emerald-500 mx-auto" />}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Talking points */}
            {talkingPoints.length > 0 && (
              <div className="bg-white rounded-2xl border border-[#e5e8ef] p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-[#0f1729]">Negotiation Talking Points</h3>
                  <AIBadge variant="reasoning" label="AI-generated" />
                </div>
                <div className="space-y-2.5">
                  {talkingPoints.map((pt, i) => (
                    <div key={i} className="flex gap-3 p-3 rounded-xl bg-[#f8f9fc]">
                      <span className="flex-shrink-0 w-5 h-5 rounded-full bg-[#1e2d4e]/10 text-[#1e2d4e] text-[10px] font-bold flex items-center justify-center">
                        {i + 1}
                      </span>
                      <p className="text-sm text-[#4a5568]">{pt}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Footer */}
            <p className="text-xs text-[#9aa3b2] text-center print:block hidden">
              ProqrIQ Negotiation Report · Confidential · Generated {fmtDate(report.created_at)} · {user?.email}
            </p>
          </>
        )}
      </div>
    </div>
  )
}
