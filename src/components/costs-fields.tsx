'use client';

import { useTranslations } from 'next-intl';
import type { TradingCosts } from '@stocky/db/pure';
import { ExpandableHint } from './expandable-hint';

/** Costs as typed: kept as text so a field can be cleared and retyped. */
export interface CostsInput {
  feePct: string;
  sellTaxPct: string;
}

export function costsInput(costs: TradingCosts): CostsInput {
  return { feePct: String(costs.feePct), sellTaxPct: String(costs.sellTaxPct) };
}

/** The typed costs as numbers; an empty field counts as none. */
export function costsValue(input: CostsInput): TradingCosts {
  const pct = (raw: string) => (raw.trim() === '' ? 0 : Number(raw.replace(',', '.')));
  return { feePct: pct(input.feePct), sellTaxPct: pct(input.sellTaxPct) };
}

/** "0.15% fee · 0.1% tax on sales", or "No fees or tax". */
export function useCostsLabel() {
  const t = useTranslations('Costs');
  return (costs: TradingCosts) =>
    costs.feePct === 0 && costs.sellTaxPct === 0
      ? t('none')
      : t('summary', { fee: costs.feePct, tax: costs.sellTaxPct });
}

/**
 * A session's or run's trading costs: a fee on every trade and a tax on every
 * sale, each in % of the trade's value, prefilled with the market's usual ones.
 */
export function CostsFields({
  value,
  onChange,
}: {
  value: CostsInput;
  onChange: (next: CostsInput) => void;
}) {
  const t = useTranslations('Costs');
  const field =
    'h-[38px] w-full rounded-inner border border-border-subtle bg-surface px-3 text-[14px] tabular outline-none focus:border-primary';
  const input = (key: keyof CostsInput, label: string) => (
    <label className="block space-y-1.5">
      <span className="text-[12px] text-text-muted">{label}</span>
      <span className="relative block">
        <input
          type="number"
          inputMode="decimal"
          min="0"
          max="5"
          step="0.01"
          value={value[key]}
          onChange={(e) => onChange({ ...value, [key]: e.target.value })}
          className={`${field} pr-7`}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-text-subtle">%</span>
      </span>
    </label>
  );
  return (
    <fieldset className="min-w-0 space-y-1.5">
      <legend className="text-[12px] text-text-muted">{t('title')}</legend>
      <div className="grid grid-cols-2 gap-3">
        {input('feePct', t('fee'))}
        {input('sellTaxPct', t('tax'))}
      </div>
      <ExpandableHint className="text-[11px] leading-relaxed text-text-subtle" paragraphs={[t('hint')]} />
    </fieldset>
  );
}
