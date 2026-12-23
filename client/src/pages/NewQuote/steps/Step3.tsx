import React, { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Clock, Link2, Loader2, Pencil, X, ChevronLeft } from 'lucide-react';
import { api } from '../../../lib/api';
import { useQuoteContext } from '../../../contexts/QuoteContext';
import { Button } from '../../../components/ui/button';
import { Card, CardContent } from '../../../components/ui/card';
import { HelpTooltip } from '../../../components/ui/HelpTooltip';

// Standard working days per year by country (net of public holidays)
const COUNTRY_WORKING_DAYS: Record<string, number> = {
  'Germany':        230,
  'China':          250,
  'India':          250,
  'USA':            250,
  'Vietnam':        265,
  'Thailand':       245,
  'Mexico':         247,
  'Poland':         250,
  'Romania':        248,
  'Czech Republic': 252,
  'Other':          250,
}

const schema = z.object({
  supplier_country:        z.string().min(1, 'Required'),
  supplier_currency:       z.string().min(1, 'Required'),
  annual_volume:           z.coerce.number().min(1, 'Must be at least 1'),
  lot_size:                z.coerce.number().min(1, 'Must be at least 1'),
  lots_per_year:           z.coerce.number().min(1, 'Must be at least 1'),
  shifts_per_day:          z.coerce.number().min(1).max(3),
  annual_production_hours: z.coerce.number().min(1, 'Must be at least 1'),
  procurement_type:        z.enum(['purchased', 'in_house', 'sub_contracted']),
  current_cart_price:      z.coerce.number().optional(),
  target_cart_price:       z.coerce.number().optional(),
});

type FormValues = z.infer<typeof schema>;

const COUNTRIES = [
  'Germany', 'China', 'India', 'USA', 'Vietnam', 'Thailand', 'Mexico',
  'Poland', 'Romania', 'Czech Republic', 'Other',
];
const CURRENCIES = ['EUR', 'USD', 'CNY', 'INR', 'THB', 'VND', 'MXN', 'PLN', 'RON', 'CZK'];
const PROCUREMENT_OPTIONS = [
  { value: 'in_house',      label: 'In House' },
  { value: 'purchased',     label: 'Purchased' },
  { value: 'sub_contracted',label: 'Sub Contracted' },
];

export default function Step3() {
  const context = useQuoteContext();
  const pp = context.productionParams;

  const initCountry = (pp.supplier_country as string) || 'Germany';
  const initDays    = COUNTRY_WORKING_DAYS[initCountry] ?? 230;

  // Local state driving the auto-calculated production hours
  const [hoursPerShift, setHoursPerShift] = useState(8);
  const [workingDays,   setWorkingDays]   = useState(initDays);
  const [editHours,     setEditHours]     = useState(false);
  // Draft values shown while edit panel is open (applied on "Apply")
  const [draftHours, setDraftHours] = useState(8);
  const [draftDays,  setDraftDays]  = useState(initDays);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    watch,
    setValue,
    getValues,
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      supplier_country:        initCountry,
      supplier_currency:       (pp.supplier_currency as string) || 'EUR',
      annual_volume:           pp.annual_volume           || 10000,
      lot_size:                pp.lot_size                || 500,
      lots_per_year:           pp.lots_per_year           || 20,
      shifts_per_day:          pp.shifts_per_day          || 1,
      annual_production_hours: pp.annual_production_hours || (1 * 8 * initDays),
      procurement_type:        (pp.procurement_type as any) || 'in_house',
      current_cart_price:      pp.current_cart_price      || undefined,
      target_cart_price:       pp.target_cart_price       || undefined,
    },
  });

  // Extract register refs for the linked fields so we can intercept onChange
  const annualVolumeField  = register('annual_volume');
  const lotSizeField       = register('lot_size');
  const lotsPerYearField   = register('lots_per_year');

  const selectedCountry   = watch('supplier_country');
  const shiftsPerDay      = watch('shifts_per_day');
  const lotSize           = watch('lot_size');
  const lotsPerYear       = watch('lots_per_year');
  const annualVolume      = watch('annual_volume');
  const selectedProcure   = watch('procurement_type');

  const shiftsNum         = Number(shiftsPerDay) || 1;
  const lotSizeNum        = Number(lotSize) || 0;
  const lotsPerYearNum    = Number(lotsPerYear) || 0;
  const annualVolumeNum   = Number(annualVolume) || 0;
  const computedProduct   = lotSizeNum * lotsPerYearNum;
  const isBalanced        = computedProduct === annualVolumeNum;
  const computedHours     = shiftsNum * hoursPerShift * workingDays;
  const draftComputed     = shiftsNum * draftHours * draftDays;

  // When country changes, reset working days to country standard
  const skipFirstCountry = useRef(true);
  useEffect(() => {
    if (skipFirstCountry.current) { skipFirstCountry.current = false; return; }
    const days = COUNTRY_WORKING_DAYS[selectedCountry] ?? 250;
    setWorkingDays(days);
    setDraftDays(days);
  }, [selectedCountry]);

  // Auto-recalculate annual_production_hours whenever any factor changes
  useEffect(() => {
    const computed = Math.round(shiftsNum * hoursPerShift * workingDays);
    setValue('annual_production_hours', computed, { shouldValidate: false, shouldDirty: true });
  }, [shiftsNum, hoursPerShift, workingDays, setValue]);

  const applyEdit = () => {
    setHoursPerShift(draftHours);
    setWorkingDays(draftDays);
    setEditHours(false);
  };

  const cancelEdit = () => {
    setDraftHours(hoursPerShift);
    setDraftDays(workingDays);
    setEditHours(false);
  };

  const onSubmit = async (values: FormValues) => {
    try {
      await api.quotes.update(context.quotationId!, values);
      context.setProductionParams(values);
      toast.success('Production parameters saved!');
      context.setStep(4);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save production parameters.');
    }
  };

  const inputClass = (hasError: boolean) =>
    `w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#e85c1a] focus:border-transparent ${
      hasError ? 'border-red-400' : 'border-gray-300'
    }`;

  const FieldError = ({ name }: { name: keyof typeof errors }) =>
    errors[name] ? <p className="text-xs text-red-500 mt-1">{errors[name]?.message as string}</p> : null;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-2xl font-bold text-[#1e2d4e]">Production Parameters</h2>
          <p className="text-gray-500 mt-1">Set supply chain and volume parameters for cost estimation.</p>
        </div>
        <button
          onClick={() => context.setStep(2)}
          className="inline-flex items-center gap-1 text-sm text-[#e85c1a] hover:text-[#c94d10] font-medium transition-colors mt-1"
        >
          <ChevronLeft className="w-4 h-4" />
          Back to Geometry
        </button>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        {/* Hidden inputs — controlled via setValue, still participate in form submission */}
        <input type="hidden" {...register('shifts_per_day')} />
        <input type="hidden" {...register('annual_production_hours')} />

        {/* ── Supply & Currency ───────────────────────────────────────────── */}
        <Card>
          <CardContent className="pt-6">
            <h3 className="font-semibold text-[#1e2d4e] mb-4">Supply & Currency</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Supplier Country</label>
                <select {...register('supplier_country')} className={inputClass(!!errors.supplier_country)}>
                  {COUNTRIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <FieldError name="supplier_country" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Supplier Currency</label>
                <select {...register('supplier_currency')} className={inputClass(!!errors.supplier_currency)}>
                  {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <FieldError name="supplier_currency" />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ── Volume & Batch ───────────────────────────────────────────────── */}
        <Card>
          <CardContent className="pt-6">
            <h3 className="font-semibold text-[#1e2d4e] mb-4">Volume & Batch</h3>

            {/* Annual Volume — anchor for the linked pair */}
            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 mb-1">Annual Volume (units)</label>
              <input
                type="number" min="1"
                {...annualVolumeField}
                onChange={e => {
                  annualVolumeField.onChange(e);
                  const vol = Number(e.target.value);
                  const ls  = Number(getValues('lot_size'));
                  if (vol >= 1 && ls >= 1)
                    setValue('lots_per_year', Math.max(1, Math.round(vol / ls)), { shouldValidate: false, shouldDirty: true });
                }}
                className={inputClass(!!errors.annual_volume)}
              />
              <FieldError name="annual_volume" />
            </div>

            {/* Linked pair: Lot Size ↔ Lots per Year */}
            <div className="rounded-xl border-2 border-orange-200 bg-orange-50/40 p-4">
              <div className="flex items-center gap-2 mb-3">
                <Link2 className="w-4 h-4 text-[#e85c1a] shrink-0" />
                <span className="text-xs font-semibold text-[#e85c1a] uppercase tracking-wide">
                  Linked — Lot Size × Lots/Year = Annual Volume
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                <div className="flex-1">
                  <label className="flex items-center gap-1 text-sm font-medium text-gray-700 mb-1">
                    Lot Size (units)
                    <HelpTooltip content="Units produced per production run. Setup cost is amortised over the lot: a larger lot reduces the per-part setup cost, lowering the total." />
                  </label>
                  <input
                    type="number" min="1"
                    {...lotSizeField}
                    onChange={e => {
                      lotSizeField.onChange(e);
                      const ls  = Number(e.target.value);
                      const vol = Number(getValues('annual_volume'));
                      if (ls >= 1 && vol >= 1)
                        setValue('lots_per_year', Math.max(1, Math.round(vol / ls)), { shouldValidate: false, shouldDirty: true });
                    }}
                    className={inputClass(!!errors.lot_size)}
                  />
                  <FieldError name="lot_size" />
                </div>

                {/* Chain connector */}
                <div className="flex items-center justify-center sm:pb-2 sm:px-1 gap-1">
                  <div className="hidden sm:block h-px w-5 bg-orange-300" />
                  <div className="w-8 h-8 rounded-full bg-white border-2 border-orange-300 flex items-center justify-center shadow-sm">
                    <Link2 className="w-3.5 h-3.5 text-[#e85c1a]" />
                  </div>
                  <div className="hidden sm:block h-px w-5 bg-orange-300" />
                </div>

                <div className="flex-1">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Lots per Year</label>
                  <input
                    type="number" min="1"
                    {...lotsPerYearField}
                    onChange={e => {
                      lotsPerYearField.onChange(e);
                      const lpy = Number(e.target.value);
                      const vol = Number(getValues('annual_volume'));
                      if (lpy >= 1 && vol >= 1)
                        setValue('lot_size', Math.max(1, Math.round(vol / lpy)), { shouldValidate: false, shouldDirty: true });
                    }}
                    className={inputClass(!!errors.lots_per_year)}
                  />
                  <FieldError name="lots_per_year" />
                </div>
              </div>

              {/* Live formula status */}
              <div className={`mt-3 flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium ${
                isBalanced
                  ? 'bg-green-50 border border-green-200 text-green-700'
                  : 'bg-amber-50 border border-amber-200 text-amber-700'
              }`}>
                <span className="font-mono">
                  {lotSizeNum.toLocaleString()} × {lotsPerYearNum.toLocaleString()} = {computedProduct.toLocaleString()} units
                </span>
                {isBalanced
                  ? <span className="ml-auto shrink-0">✓ Balanced</span>
                  : <span className="ml-auto shrink-0">≠ {annualVolumeNum.toLocaleString()} (Annual)</span>
                }
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ── Production Schedule ──────────────────────────────────────────── */}
        <Card>
          <CardContent className="pt-6">
            <h3 className="font-semibold text-[#1e2d4e] mb-4">Production Schedule</h3>

            {/* Shifts per Day — pill buttons */}
            <div className="mb-5">
              <label className="block text-sm font-medium text-gray-700 mb-2">Shifts per Day</label>
              <div className="flex gap-3">
                {[1, 2, 3].map(n => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setValue('shifts_per_day', n, { shouldValidate: false, shouldDirty: true })}
                    className={`flex-1 py-2.5 rounded-lg border-2 text-sm font-semibold transition-all ${
                      shiftsNum === n
                        ? 'border-[#e85c1a] bg-orange-50 text-[#e85c1a]'
                        : 'border-gray-200 text-gray-600 hover:border-gray-300'
                    }`}
                  >
                    {n} {n === 1 ? 'Shift' : 'Shifts'}
                  </button>
                ))}
              </div>
            </div>

            {/* Annual Production Hours — auto-calculated */}
            <div className="mb-5">
              <label className="block text-sm font-medium text-gray-700 mb-2">Annual Production Hours</label>

              {/* Summary row */}
              <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3">
                <Clock className="w-4 h-4 text-[#e85c1a] shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-gray-600">
                    <span className="font-mono">
                      {shiftsNum} shift{shiftsNum > 1 ? 's' : ''} × {hoursPerShift} hrs × {workingDays} days
                    </span>
                    {' = '}
                    <span className="font-mono font-bold text-[#1e2d4e]">
                      {computedHours.toLocaleString()} hrs/year
                    </span>
                  </p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Based on {selectedCountry} standard ({workingDays} working days/year)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { setDraftHours(hoursPerShift); setDraftDays(workingDays); setEditHours(true); }}
                  className="shrink-0 flex items-center gap-1.5 text-xs font-semibold text-[#e85c1a] hover:text-[#d14e0f] px-2 py-1 rounded-md hover:bg-orange-50 transition-colors"
                >
                  <Pencil className="w-3 h-3" />
                  Edit
                </button>
              </div>

              {/* Edit panel */}
              {editHours && (
                <div className="mt-2 rounded-xl border-2 border-orange-200 bg-orange-50/40 p-4">
                  <div className="grid grid-cols-2 gap-4 mb-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1.5">Hours per Shift</label>
                      <input
                        type="number" min="1" max="12"
                        value={draftHours}
                        onChange={e => setDraftHours(Math.min(12, Math.max(1, Number(e.target.value) || 1)))}
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#e85c1a] focus:border-transparent"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 mb-1.5">Working Days / Year</label>
                      <input
                        type="number" min="1" max="365"
                        value={draftDays}
                        onChange={e => setDraftDays(Math.min(365, Math.max(1, Number(e.target.value) || 1)))}
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#e85c1a] focus:border-transparent"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <span className="text-xs text-gray-500 font-mono">
                      {shiftsNum} × {draftHours}h × {draftDays} days ={' '}
                      <strong className="text-[#1e2d4e]">{draftComputed.toLocaleString()} hrs/year</strong>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={cancelEdit}
                        className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 px-2 py-1 rounded transition-colors"
                      >
                        <X className="w-3 h-3" /> Cancel
                      </button>
                      <button
                        type="button"
                        onClick={applyEdit}
                        className="flex items-center gap-1.5 text-xs font-semibold bg-[#e85c1a] hover:bg-[#d14e0f] text-white px-3 py-1.5 rounded-lg transition-colors"
                      >
                        Apply
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Procurement Type */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">Procurement Type</label>
              <div className="flex flex-wrap gap-3">
                {PROCUREMENT_OPTIONS.map(opt => (
                  <label
                    key={opt.value}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg border-2 cursor-pointer transition-all ${
                      selectedProcure === opt.value
                        ? 'border-[#e85c1a] bg-orange-50 text-[#e85c1a]'
                        : 'border-gray-200 text-gray-700 hover:border-gray-300'
                    }`}
                  >
                    <input type="radio" value={opt.value} {...register('procurement_type')} className="sr-only" />
                    <span className="text-sm font-medium">{opt.label}</span>
                  </label>
                ))}
              </div>
              {errors.procurement_type && (
                <p className="text-xs text-red-500 mt-1">{errors.procurement_type.message}</p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* ── Pricing (Optional) ──────────────────────────────────────────── */}
        <Card>
          <CardContent className="pt-6">
            <h3 className="font-semibold text-[#1e2d4e] mb-1">Pricing (Optional)</h3>
            <p className="text-sm text-gray-500 mb-4">Enter existing prices to benchmark against the AI estimate.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Current Cart Price</label>
                <input
                  type="number" step="0.01" min="0" placeholder="e.g. 12.50"
                  {...register('current_cart_price')}
                  className={inputClass(!!errors.current_cart_price)}
                />
                <FieldError name="current_cart_price" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Target Cart Price</label>
                <input
                  type="number" step="0.01" min="0" placeholder="e.g. 9.99"
                  {...register('target_cart_price')}
                  className={inputClass(!!errors.target_cart_price)}
                />
                <FieldError name="target_cart_price" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Button
          type="submit"
          disabled={isSubmitting}
          className="w-full bg-[#e85c1a] hover:bg-[#d14e0f] text-white h-12 text-base font-semibold disabled:opacity-50"
        >
          {isSubmitting ? (
            <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Saving...</>
          ) : (
            'Save & Continue to Estimate'
          )}
        </Button>
      </form>
    </div>
  );
}
