import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Link2, Loader2 } from 'lucide-react';
import { api } from '../../../lib/api';
import { useQuoteContext } from '../../../contexts/QuoteContext';
import { Button } from '../../../components/ui/button';
import { Card, CardContent } from '../../../components/ui/card';
import { HelpTooltip } from '../../../components/ui/HelpTooltip';

const schema = z.object({
  supplier_country: z.string().min(1, 'Required'),
  supplier_currency: z.string().min(1, 'Required'),
  annual_volume: z.coerce.number().min(1, 'Must be at least 1'),
  lot_size: z.coerce.number().min(1, 'Must be at least 1'),
  lots_per_year: z.coerce.number().min(1, 'Must be at least 1'),
  shifts_per_day: z.coerce.number().min(1, 'Minimum 1').max(3, 'Maximum 3'),
  annual_production_hours: z.coerce.number().min(1, 'Must be at least 1'),
  procurement_type: z.enum(['purchased', 'in_house', 'sub_contracted']),
  current_cart_price: z.coerce.number().optional(),
  target_cart_price: z.coerce.number().optional(),
});

type FormValues = z.infer<typeof schema>;

const COUNTRIES = [
  'Germany', 'China', 'India', 'USA', 'Vietnam', 'Thailand', 'Mexico',
  'Poland', 'Romania', 'Czech Republic', 'Other',
];

const CURRENCIES = ['EUR', 'USD', 'CNY', 'INR', 'THB', 'VND', 'MXN', 'PLN', 'RON', 'CZK'];

const PROCUREMENT_OPTIONS = [
  { value: 'in_house', label: 'In House' },
  { value: 'purchased', label: 'Purchased' },
  { value: 'sub_contracted', label: 'Sub Contracted' },
];

export default function Step3() {
  const context = useQuoteContext();
  const pp = context.productionParams;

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
      supplier_country: (pp.supplier_country as string) || 'Germany',
      supplier_currency: (pp.supplier_currency as string) || 'EUR',
      annual_volume: pp.annual_volume || 10000,
      lot_size: pp.lot_size || 500,
      lots_per_year: pp.lots_per_year || 20,
      shifts_per_day: pp.shifts_per_day || 1,
      annual_production_hours: pp.annual_production_hours || 2000,
      procurement_type: (pp.procurement_type as any) || 'in_house',
      current_cart_price: pp.current_cart_price || undefined,
      target_cart_price: pp.target_cart_price || undefined,
    },
  });

  // Extract register results so we can override onChange while still calling the original
  const annualVolumeField = register('annual_volume');
  const lotSizeField = register('lot_size');
  const lotsPerYearField = register('lots_per_year');

  // Watch the three linked fields for the live formula display
  const annualVolume = watch('annual_volume');
  const lotSize = watch('lot_size');
  const lotsPerYear = watch('lots_per_year');
  const selectedProcurement = watch('procurement_type');

  const lotSizeNum = Number(lotSize) || 0;
  const lotsPerYearNum = Number(lotsPerYear) || 0;
  const annualVolumeNum = Number(annualVolume) || 0;
  const computedProduct = lotSizeNum * lotsPerYearNum;
  const isBalanced = computedProduct === annualVolumeNum;

  const onSubmit = async (values: FormValues) => {
    try {
      await api.quotes.update(context.quotationId!, { production_params: values });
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
    errors[name] ? (
      <p className="text-xs text-red-500 mt-1">{errors[name]?.message as string}</p>
    ) : null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-[#1e2d4e]">Production Parameters</h2>
        <p className="text-gray-500 mt-1">Set supply chain and volume parameters for cost estimation.</p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        {/* Section 1: Supply & Currency */}
        <Card>
          <CardContent className="pt-6">
            <h3 className="font-semibold text-[#1e2d4e] mb-4">Supply & Currency</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Supplier Country</label>
                <select {...register('supplier_country')} className={inputClass(!!errors.supplier_country)}>
                  {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <FieldError name="supplier_country" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Supplier Currency</label>
                <select {...register('supplier_currency')} className={inputClass(!!errors.supplier_currency)}>
                  {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
                <FieldError name="supplier_currency" />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Section 2: Volume & Batch */}
        <Card>
          <CardContent className="pt-6">
            <h3 className="font-semibold text-[#1e2d4e] mb-4">Volume & Batch</h3>

            {/* Annual Volume — the anchor that governs the linked pair */}
            <div className="mb-4">
              <label className="block text-sm font-medium text-gray-700 mb-1">Annual Volume (units)</label>
              <input
                type="number"
                min="1"
                {...annualVolumeField}
                onChange={(e) => {
                  annualVolumeField.onChange(e);
                  const vol = Number(e.target.value);
                  const ls = Number(getValues('lot_size'));
                  if (vol >= 1 && ls >= 1) {
                    setValue('lots_per_year', Math.max(1, Math.round(vol / ls)), {
                      shouldValidate: false,
                      shouldDirty: true,
                    });
                  }
                }}
                className={inputClass(!!errors.annual_volume)}
              />
              <FieldError name="annual_volume" />
            </div>

            {/* Linked pair: Lot Size ↔ Lots/Year */}
            <div className="rounded-xl border-2 border-orange-200 bg-orange-50/40 p-4 mb-4">
              <div className="flex items-center gap-2 mb-3">
                <Link2 className="w-4 h-4 text-[#e85c1a] shrink-0" />
                <span className="text-xs font-semibold text-[#e85c1a] uppercase tracking-wide">
                  Linked — Lot Size × Lots/Year = Annual Volume
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                {/* Lot Size */}
                <div className="flex-1">
                  <label className="flex items-center gap-1 text-sm font-medium text-gray-700 mb-1">
                    Lot Size (units)
                    <HelpTooltip content="Units produced per production run. Setup cost is amortised over the lot: a larger lot reduces the per-part setup cost, lowering the total." />
                  </label>
                  <input
                    type="number"
                    min="1"
                    {...lotSizeField}
                    onChange={(e) => {
                      lotSizeField.onChange(e);
                      const ls = Number(e.target.value);
                      const vol = Number(getValues('annual_volume'));
                      if (ls >= 1 && vol >= 1) {
                        setValue('lots_per_year', Math.max(1, Math.round(vol / ls)), {
                          shouldValidate: false,
                          shouldDirty: true,
                        });
                      }
                    }}
                    className={inputClass(!!errors.lot_size)}
                  />
                  <FieldError name="lot_size" />
                </div>

                {/* Chain connector */}
                <div className="flex items-center justify-center sm:pb-2 sm:px-1 gap-1 text-orange-400">
                  <div className="hidden sm:block h-px w-5 bg-orange-300" />
                  <div className="w-8 h-8 rounded-full bg-white border-2 border-orange-300 flex items-center justify-center shadow-sm">
                    <Link2 className="w-3.5 h-3.5 text-[#e85c1a]" />
                  </div>
                  <div className="hidden sm:block h-px w-5 bg-orange-300" />
                </div>

                {/* Lots per Year */}
                <div className="flex-1">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Lots per Year</label>
                  <input
                    type="number"
                    min="1"
                    {...lotsPerYearField}
                    onChange={(e) => {
                      lotsPerYearField.onChange(e);
                      const lpy = Number(e.target.value);
                      const vol = Number(getValues('annual_volume'));
                      if (lpy >= 1 && vol >= 1) {
                        setValue('lot_size', Math.max(1, Math.round(vol / lpy)), {
                          shouldValidate: false,
                          shouldDirty: true,
                        });
                      }
                    }}
                    className={inputClass(!!errors.lots_per_year)}
                  />
                  <FieldError name="lots_per_year" />
                </div>
              </div>

              {/* Live formula status bar */}
              <div className={`mt-3 flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium ${
                isBalanced
                  ? 'bg-green-50 border border-green-200 text-green-700'
                  : 'bg-amber-50 border border-amber-200 text-amber-700'
              }`}>
                <span className="font-mono">
                  {lotSizeNum.toLocaleString()} × {lotsPerYearNum.toLocaleString()} = {computedProduct.toLocaleString()} units
                </span>
                {isBalanced ? (
                  <span className="ml-auto shrink-0">✓ Balanced</span>
                ) : (
                  <span className="ml-auto shrink-0">≠ {annualVolumeNum.toLocaleString()} (Annual)</span>
                )}
              </div>
            </div>

            {/* Other batch fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Shifts per Day</label>
                <input
                  type="number"
                  min="1"
                  max="3"
                  {...register('shifts_per_day')}
                  className={inputClass(!!errors.shifts_per_day)}
                />
                <FieldError name="shifts_per_day" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Annual Production Hours</label>
                <input
                  type="number"
                  min="1"
                  {...register('annual_production_hours')}
                  className={inputClass(!!errors.annual_production_hours)}
                />
                <FieldError name="annual_production_hours" />
              </div>
            </div>

            <div className="mt-4">
              <label className="block text-sm font-medium text-gray-700 mb-2">Procurement Type</label>
              <div className="flex flex-wrap gap-3">
                {PROCUREMENT_OPTIONS.map((opt) => (
                  <label
                    key={opt.value}
                    className={`flex items-center gap-2 px-4 py-2 rounded-lg border-2 cursor-pointer transition-all ${
                      selectedProcurement === opt.value
                        ? 'border-[#e85c1a] bg-orange-50 text-[#e85c1a]'
                        : 'border-gray-200 text-gray-700 hover:border-gray-300'
                    }`}
                  >
                    <input
                      type="radio"
                      value={opt.value}
                      {...register('procurement_type')}
                      className="sr-only"
                    />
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

        {/* Section 3: Pricing (Optional) */}
        <Card>
          <CardContent className="pt-6">
            <h3 className="font-semibold text-[#1e2d4e] mb-1">Pricing (Optional)</h3>
            <p className="text-sm text-gray-500 mb-4">Enter existing prices to benchmark against the AI estimate.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Current Cart Price</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="e.g. 12.50"
                  {...register('current_cart_price')}
                  className={inputClass(!!errors.current_cart_price)}
                />
                <FieldError name="current_cart_price" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Target Cart Price</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="e.g. 9.99"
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
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Saving...
            </>
          ) : (
            'Save & Continue to Estimate'
          )}
        </Button>
      </form>
    </div>
  );
}
