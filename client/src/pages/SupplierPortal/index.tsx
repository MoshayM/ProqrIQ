import React, { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery, useMutation } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { CheckCircle2, Package, AlertTriangle, Building2 } from 'lucide-react'
import { toast } from 'sonner'
import { api, extractApiError } from '../../lib/api'
import { Logo } from '../../components/ui/logo'
import { Skeleton } from '../../components/ui/skeleton'

const CATEGORY_LABELS: Record<string, { label: string; desc: string }> = {
  material:       { label: 'Material',        desc: 'Raw material and stock costs' },
  manufacturing:  { label: 'Manufacturing',   desc: 'Machining, forming, processing, labour' },
  special_direct: { label: 'Special Direct',  desc: 'Surface treatment, coatings, special processes' },
  overheads:      { label: 'Overheads',       desc: 'Tooling, setup, logistics, packaging' },
}

interface PortalData {
  supplier_quote_id: string
  already_submitted: boolean
  expires_at: string | null
  part_name: string
  part_number: string | null
  commodity_type: string | null
  supplier_name: string
  categories: Array<{ category: string; our_total_eur: number }>
}

export default function SupplierPortal() {
  const { token } = useParams<{ token: string }>()

  const { data, isLoading, error } = useQuery<PortalData>({
    queryKey: ['portal', token],
    queryFn:  () => api.suppliers.getPortal(token!),
    enabled:  !!token,
    retry:    false,
  })

  const [lines, setLines] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const submitMut = useMutation({
    mutationFn: () => {
      const payload = data!.categories.map(c => ({
        category:  c.category,
        label:     CATEGORY_LABELS[c.category]?.label ?? c.category,
        value_eur: parseFloat(lines[c.category] || '0') || 0,
      }))
      return api.suppliers.submitPortal(token!, { lines: payload, notes })
    },
    onSuccess: () => setSubmitted(true),
    onError:   (err) => toast.error(extractApiError(err)),
  })

  if (isLoading) return (
    <div className="min-h-screen bg-[#f4f6fb] flex items-center justify-center">
      <div className="w-full max-w-lg p-8 space-y-4">
        {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-16 rounded-xl" />)}
      </div>
    </div>
  )

  if (error || !data) return (
    <div className="min-h-screen bg-[#f4f6fb] flex items-center justify-center px-4">
      <div className="text-center max-w-sm">
        <AlertTriangle className="w-12 h-12 text-amber-500 mx-auto mb-4" />
        <h2 className="text-lg font-bold text-[#0f1729] mb-2">Portal link not found</h2>
        <p className="text-sm text-[#9aa3b2]">This link may have expired or already been used. Contact your ProqrIQ customer for a new link.</p>
      </div>
    </div>
  )

  if (submitted || data.already_submitted) return (
    <div className="min-h-screen bg-[#f4f6fb] flex items-center justify-center px-4">
      <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="text-center max-w-sm">
        <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
          <CheckCircle2 className="w-8 h-8 text-green-600" />
        </div>
        <h2 className="text-xl font-bold text-[#0f1729] mb-2">Quote submitted</h2>
        <p className="text-sm text-[#9aa3b2]">Thank you! Your pricing has been received and will be compared against our cost estimate.</p>
      </motion.div>
    </div>
  )

  const allFilled = data.categories.every(c => parseFloat(lines[c.category] || '0') > 0)

  return (
    <div className="min-h-screen bg-[#f4f6fb]">
      <nav className="bg-white border-b border-[#e5e8ef]">
        <div className="max-w-2xl mx-auto px-6 h-14 flex items-center justify-between">
          <Logo size="sm" />
          <span className="text-xs text-[#9aa3b2]">Supplier Quote Portal</span>
        </div>
      </nav>

      <div className="max-w-2xl mx-auto px-6 py-10">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
          {/* Part info */}
          <div className="bg-white rounded-2xl border border-[#e5e8ef] p-6">
            <div className="flex items-start gap-4">
              <div className="w-10 h-10 bg-[#f0f4ff] rounded-xl flex items-center justify-center flex-shrink-0">
                <Package className="w-5 h-5 text-[#1e2d4e]" />
              </div>
              <div>
                <p className="text-xs text-[#9aa3b2] uppercase tracking-wide font-semibold mb-0.5">Part to quote</p>
                <p className="text-base font-bold text-[#0f1729]">{data.part_name}</p>
                {data.part_number && <p className="text-xs text-[#9aa3b2]">P/N: {data.part_number}</p>}
                {data.commodity_type && <p className="text-xs text-[#9aa3b2]">{data.commodity_type}</p>}
              </div>
            </div>
            <div className="flex items-center gap-2 mt-4 pt-4 border-t border-[#f4f6fb]">
              <Building2 className="w-4 h-4 text-[#9aa3b2]" />
              <span className="text-sm text-[#4a5568]">Quoting as <strong>{data.supplier_name}</strong></span>
            </div>
          </div>

          {/* Instructions */}
          <div className="bg-[#e8f0fe] border border-blue-100 rounded-xl px-5 py-4">
            <p className="text-sm font-semibold text-[#1a56db] mb-1">How to fill this in</p>
            <p className="text-sm text-[#1a56db]/80">
              Enter your price in EUR for each cost category below. We'll compare it to our internal estimate. All fields are required.
            </p>
          </div>

          {/* Category inputs */}
          <div className="bg-white rounded-2xl border border-[#e5e8ef] divide-y divide-[#f4f6fb]">
            {data.categories.map((cat, i) => {
              const meta = CATEGORY_LABELS[cat.category] ?? { label: cat.category, desc: '' }
              return (
                <motion.div key={cat.category} initial={{ opacity: 0, x: -4 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.06 }} className="px-6 py-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <p className="text-sm font-semibold text-[#0f1729]">{meta.label}</p>
                      <p className="text-xs text-[#9aa3b2]">{meta.desc}</p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className="text-sm text-[#9aa3b2] font-mono">€</span>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={lines[cat.category] ?? ''}
                        onChange={e => setLines(prev => ({ ...prev, [cat.category]: e.target.value }))}
                        placeholder="0.00"
                        className="w-32 text-right font-mono text-sm px-3 py-2 border border-[#e5e8ef] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1e2d4e]/30 bg-[#f4f6fb]"
                      />
                    </div>
                  </div>
                </motion.div>
              )
            })}
          </div>

          {/* Total */}
          <div className="bg-white rounded-xl border border-[#e5e8ef] px-6 py-4 flex items-center justify-between">
            <span className="text-sm font-semibold text-[#0f1729]">Total quoted price</span>
            <span className="text-xl font-extrabold font-mono text-[#0f1729]">
              €{data.categories.reduce((s, c) => s + (parseFloat(lines[c.category] || '0') || 0), 0).toFixed(2)}
            </span>
          </div>

          {/* Notes */}
          <textarea
            value={notes}
            onChange={e => setNotes(e.target.value)}
            placeholder="Optional notes (lead time, MOQ, payment terms, validity…)"
            rows={3}
            className="w-full px-4 py-3 border border-[#e5e8ef] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#1e2d4e]/30 bg-white resize-none"
          />

          <button
            onClick={() => submitMut.mutate()}
            disabled={!allFilled || submitMut.isPending}
            className="w-full py-3.5 bg-[#1e2d4e] text-white text-sm font-bold rounded-xl hover:bg-[#162244] disabled:opacity-40 transition-colors"
          >
            {submitMut.isPending ? 'Submitting…' : 'Submit quote'}
          </button>

          {data.expires_at && (
            <p className="text-center text-xs text-[#9aa3b2]">
              This link expires on {new Date(data.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
            </p>
          )}
        </motion.div>
      </div>
    </div>
  )
}
