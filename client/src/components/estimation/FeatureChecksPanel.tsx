import React from 'react'
import { ChevronDown, ChevronUp, CheckCircle2, AlertTriangle, XCircle, Shield } from 'lucide-react'
import type { AIFeatureFeasibilityCheck } from '@shared/types'

interface Props {
  checks?: AIFeatureFeasibilityCheck[] | null
}

const STATUS_CFG = {
  feasible:   { icon: CheckCircle2,  color: 'text-green-600', border: 'border-green-200 bg-green-50',  badge: 'bg-green-100 text-green-800'  },
  marginal:   { icon: AlertTriangle, color: 'text-amber-600', border: 'border-amber-200 bg-amber-50',  badge: 'bg-amber-100 text-amber-800'  },
  infeasible: { icon: XCircle,       color: 'text-red-600',   border: 'border-red-200 bg-red-50',      badge: 'bg-red-100 text-red-800'      },
} as const

export function FeatureChecksPanel({ checks }: Props) {
  const [open, setOpen] = React.useState(false)

  if (!checks?.length) return null

  const infeasible = checks.filter(c => c.status === 'infeasible').length
  const marginal   = checks.filter(c => c.status === 'marginal').length
  const feasible   = checks.filter(c => c.status === 'feasible').length

  return (
    <div className="border-t border-[#e5e8ef]">
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-4 py-2.5 bg-[#f7f8fa] hover:bg-[#f0f2f5] transition-colors"
      >
        <div className="flex items-center gap-2 flex-wrap">
          {open ? <ChevronUp className="w-3.5 h-3.5 text-[#9aa3b2]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#9aa3b2]" />}
          <Shield className="w-3.5 h-3.5 text-[#1e2d4e]" />
          <span className="text-xs font-semibold text-[#1e2d4e] uppercase tracking-wide">
            Feature Feasibility Checks
          </span>
          {infeasible > 0 && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-red-100 text-red-700 font-bold">
              {infeasible} infeasible
            </span>
          )}
          {marginal > 0 && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 font-bold">
              {marginal} marginal
            </span>
          )}
          {infeasible === 0 && marginal === 0 && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-green-100 text-green-700 font-bold">
              all clear
            </span>
          )}
        </div>
        <span className="text-xs text-gray-400 flex-shrink-0 ml-2">{checks.length} features</span>
      </button>

      {open && (
        <div className="px-4 py-3 space-y-2">
          {/* Summary strip */}
          <div className="flex items-center gap-4 text-xs text-gray-500 pb-2 border-b border-[#f0f2f5]">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-green-500 inline-block" />
              {feasible} feasible
            </span>
            {marginal > 0 && (
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                {marginal} marginal
              </span>
            )}
            {infeasible > 0 && (
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-red-500 inline-block" />
                {infeasible} infeasible
              </span>
            )}
          </div>

          {checks.map((check, i) => {
            const cfg = STATUS_CFG[check.status as keyof typeof STATUS_CFG] ?? STATUS_CFG.feasible
            const Icon = cfg.icon
            return (
              <div key={i} className={`rounded-lg border px-3 py-2.5 ${cfg.border}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 flex-1 min-w-0">
                    <Icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${cfg.color}`} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-[#1e2d4e]">{check.feature}</span>
                        {check.dimension && (
                          <span className="text-[10px] text-gray-500 font-mono bg-white/70 px-1.5 py-0.5 rounded">
                            {check.dimension}
                          </span>
                        )}
                        <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded-full ${cfg.badge}`}>
                          {check.status}
                        </span>
                      </div>
                      {check.reason && (
                        <p className="text-xs text-gray-600 mt-0.5 leading-snug">{check.reason}</p>
                      )}
                      {check.process_impact && (
                        <p className="text-[10px] text-gray-500 mt-0.5 italic leading-snug">{check.process_impact}</p>
                      )}
                    </div>
                  </div>
                  {check.type && (
                    <span className="text-[9px] text-gray-400 bg-white/80 px-1.5 py-0.5 rounded flex-shrink-0 self-start">
                      {check.type}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
