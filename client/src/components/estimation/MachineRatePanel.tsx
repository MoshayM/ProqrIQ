import React from 'react'
import { ChevronDown, ChevronUp, Settings } from 'lucide-react'
import type { AIMachineHourlyRate } from '@shared/types'

interface Props {
  basis?: AIMachineHourlyRate | null
  computedRate: number
}

function f2(n: number | null | undefined): string {
  if (n == null) return '—'
  return n.toFixed(2)
}

function fR(n: number | null | undefined): string {
  if (n == null) return '—'
  return Math.round(n).toString()
}

export function MachineRatePanel({ basis, computedRate }: Props) {
  const [open, setOpen] = React.useState(false)

  if (!basis) return null

  const effHrs =
    basis.annual_production_hours != null && basis.utilization_pct != null
      ? basis.annual_production_hours * (basis.utilization_pct / 100)
      : null

  const deprPerHr =
    basis.machine_purchase_cost_eur != null &&
    basis.machine_lifetime_years != null &&
    effHrs != null &&
    effHrs > 0
      ? basis.machine_purchase_cost_eur / (basis.machine_lifetime_years * effHrs)
      : null

  const energyPerHr =
    basis.power_kw != null && basis.energy_cost_eur_kwh != null
      ? basis.power_kw * basis.energy_cost_eur_kwh
      : null

  const maintPerHr =
    basis.machine_purchase_cost_eur != null &&
    basis.maintenance_pct_annual != null &&
    effHrs != null &&
    effHrs > 0
      ? (basis.machine_purchase_cost_eur * (basis.maintenance_pct_annual / 100)) / effHrs
      : null

  const floorPerHr =
    basis.floor_space_cost_eur_yr != null && effHrs != null && effHrs > 0
      ? basis.floor_space_cost_eur_yr / effHrs
      : null

  const baseSum = (deprPerHr ?? 0) + (energyPerHr ?? 0) + (maintPerHr ?? 0) + (floorPerHr ?? 0)
  const consumableAdder = basis.consumable_pct != null ? baseSum * (basis.consumable_pct / 100) : 0

  return (
    <div className="mt-2.5">
      <button
        onClick={() => setOpen(v => !v)}
        className="flex items-center justify-between w-full py-1.5 text-xs text-gray-500 hover:text-[#1e2d4e] transition-colors group"
      >
        <span className="flex items-center gap-1.5">
          <Settings className="w-3 h-3 group-hover:text-[#1e2d4e]" />
          {open ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          Machine rate basis
        </span>
        <span className="font-mono font-semibold text-[#1e2d4e]">€{fR(computedRate)}/hr</span>
      </button>

      {open && (
        <div className="bg-[#f0f4ff] border border-blue-200 rounded-lg px-3 py-2.5 mt-1 space-y-2">
          {basis.machine_name && (
            <p className="text-xs font-bold text-[#1e2d4e]">{basis.machine_name}</p>
          )}

          {/* Input parameters */}
          <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs border-b border-blue-100 pb-2">
            {basis.machine_purchase_cost_eur != null && (
              <Row label="Purchase cost" value={`€${basis.machine_purchase_cost_eur.toLocaleString()}`} />
            )}
            {basis.machine_lifetime_years != null && (
              <Row label="Lifetime" value={`${basis.machine_lifetime_years} yr`} />
            )}
            {basis.annual_production_hours != null && (
              <Row label="Annual hours" value={`${basis.annual_production_hours} hr`} />
            )}
            {basis.utilization_pct != null && (
              <Row label="Utilization" value={`${basis.utilization_pct}%`} />
            )}
            {basis.power_kw != null && (
              <Row label="Power" value={`${basis.power_kw} kW`} />
            )}
            {basis.energy_cost_eur_kwh != null && (
              <Row label="Energy" value={`€${basis.energy_cost_eur_kwh}/kWh`} />
            )}
            {basis.maintenance_pct_annual != null && (
              <Row label="Maintenance" value={`${basis.maintenance_pct_annual}% /yr`} />
            )}
            {basis.consumable_pct != null && (
              <Row label="Consumables" value={`${basis.consumable_pct}%`} />
            )}
          </div>

          {/* Rate derivation */}
          <div className="space-y-0.5 text-xs">
            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wide mb-1">
              Rate derivation
            </p>
            {effHrs != null && (
              <CalcRow
                label={`Effective hrs = ${basis.annual_production_hours ?? '?'} × ${basis.utilization_pct ?? '?'}%`}
                value={`${effHrs.toFixed(0)} hr/yr`}
              />
            )}
            {deprPerHr != null && (
              <CalcRow
                label={`Depreciation: €${basis.machine_purchase_cost_eur?.toLocaleString()} ÷ (${basis.machine_lifetime_years} yr × ${effHrs?.toFixed(0)} hr)`}
                value={`€${f2(deprPerHr)}/hr`}
              />
            )}
            {energyPerHr != null && (
              <CalcRow
                label={`Energy: ${basis.power_kw} kW × €${basis.energy_cost_eur_kwh}/kWh`}
                value={`€${f2(energyPerHr)}/hr`}
              />
            )}
            {maintPerHr != null && (
              <CalcRow
                label={`Maintenance: €${basis.machine_purchase_cost_eur?.toLocaleString()} × ${basis.maintenance_pct_annual}% ÷ ${effHrs?.toFixed(0)} hr`}
                value={`€${f2(maintPerHr)}/hr`}
              />
            )}
            {floorPerHr != null && (
              <CalcRow
                label={`Floor space: €${basis.floor_space_cost_eur_yr} ÷ ${effHrs?.toFixed(0)} hr`}
                value={`€${f2(floorPerHr)}/hr`}
              />
            )}
            {consumableAdder > 0 && (
              <CalcRow
                label={`Consumables markup: ${basis.consumable_pct}% × €${f2(baseSum)}`}
                value={`€${f2(consumableAdder)}/hr`}
              />
            )}
            <div className="flex justify-between font-bold text-[#1e2d4e] border-t border-blue-200 pt-1.5 mt-1">
              <span>Machine rate / hr</span>
              <span className="font-mono">
                €{fR(basis.computed_machine_rate_eur_hr ?? (baseSum + consumableAdder))}/hr
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-1">
      <span className="text-gray-500">{label}</span>
      <span className="font-mono font-semibold text-[#1e2d4e]">{value}</span>
    </div>
  )
}

function CalcRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-2 py-0.5">
      <span className="text-[10px] text-gray-500 leading-snug">{label}</span>
      <span className="font-mono text-xs font-semibold text-[#1e2d4e] flex-shrink-0">{value}</span>
    </div>
  )
}
