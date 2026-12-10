'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';
import type { Quote, SymbolRef } from '@stocky/core';
import { directionClass, directionGlyph, displayTicker, formatPercent, formatPrice } from '@/lib/format';
import { type Currency, useCurrency } from '@/lib/currency';

/** What the account has going on in one market. */
export interface StripActivity {
  positions: number;
  orders: number;
  /** Floating P&L across the market's open positions. */
  pnl: number;
}

interface SymbolStripProps {
  symbolIds: readonly string[];
  symbols: ReadonlyMap<string, SymbolRef>;
  quotes: ReadonlyMap<string, Quote>;
  selectedId: string;
  onSelect: (symbolId: string) => void;
  /** Markets with open positions or pending orders; they are highlighted. */
  activity?: ReadonlyMap<string, StripActivity>;
}

/** "+$12.30" or "−$4.10": the sign carries the direction. */
function signedMoney(value: number, currency: Currency): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${formatPrice(Math.abs(value), currency)}`;
}

/**
 * A horizontally scrolling row of markets, each with its last price and 24h
 * change. Clicking one loads it into the chart and the order ticket.
 */
export function SymbolStrip({
  symbolIds,
  symbols,
  quotes,
  selectedId,
  onSelect,
  activity,
}: SymbolStripProps) {
  const currency = useCurrency();
  const t = useTranslations('SymbolStrip');
  const scrollerRef = useRef<HTMLDivElement>(null);

  // Most mice only scroll vertically. Turn that into sideways movement while
  // the pointer is over the strip, but only when it actually overflows, so it
  // never hijacks the page scroll for nothing.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    function onWheel(event: WheelEvent): void {
      if (!scroller || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      if (scroller.scrollWidth <= scroller.clientWidth) return;
      event.preventDefault();
      scroller.scrollLeft += event.deltaY;
    }
    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', onWheel);
  }, []);

  // Bring the selection into view, e.g. after picking a market from search.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const item = scroller?.querySelector<HTMLElement>(`[data-symbol="${CSS.escape(selectedId)}"]`);
    item?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [selectedId]);

  return (
    <div
      ref={scrollerRef}
      role="listbox"
      aria-label={t('label')}
      // Padded so the selected tile's outer ring is not clipped by the scroller.
      className="-mx-1 flex gap-2.5 overflow-x-auto px-1 py-1 [scrollbar-width:thin]"
    >
      {symbolIds.map((id) => {
        const symbol = symbols.get(id);
        const quote = quotes.get(id);
        const change = quote?.changePercent ?? 0;
        const selected = id === selectedId;
        const base = symbol?.baseAsset ?? displayTicker(id);
        const quoteAsset = symbol?.quoteAsset;
        const active = activity?.get(id);
        const count = active ? active.positions + active.orders : 0;
        const activeLabel = active
          ? [
              active.positions > 0 && t('positions', { count: active.positions }),
              active.orders > 0 && t('orders', { count: active.orders }),
            ]
              .filter(Boolean)
              .join(', ')
          : '';

        return (
          <button
            key={id}
            type="button"
            role="option"
            aria-selected={selected}
            data-symbol={id}
            onClick={() => onSelect(id)}
            title={activeLabel || undefined}
            // The market on the chart gets a solid double outline so it can't be
            // mistaken for the others; markets with trades only get a tinted
            // border, next to their badge and P&L.
            className={`min-w-[128px] shrink-0 rounded-inner border px-3 py-2 text-left transition-colors ${
              selected
                ? 'border-primary bg-primary-soft ring-2 ring-primary ring-offset-2 ring-offset-surface'
                : count > 0
                  ? 'border-primary/40 hover:border-primary hover:bg-surface-raised'
                  : 'border-border-subtle hover:border-border-strong hover:bg-surface-raised'
            }`}
          >
            <span className="flex items-center gap-1.5 whitespace-nowrap text-[13px] font-semibold">
              <span>
                {base}
                {quoteAsset && (
                  <span className="font-normal text-text-subtle">/{quoteAsset}</span>
                )}
              </span>
              {count > 0 && (
                <span
                  aria-label={activeLabel}
                  className="rounded-full bg-primary px-1.5 text-[10px] font-semibold leading-4 text-primary-fg"
                >
                  {count}
                </span>
              )}
              {active && active.positions > 0 && (
                <span className={`tabular text-[11px] font-medium ${directionClass(active.pnl)}`}>
                  {signedMoney(active.pnl, currency)}
                </span>
              )}
            </span>
            <span className="tabular mt-0.5 block text-[13px]">
              {quote ? formatPrice(quote.price, currency) : '—'}
            </span>
            <span className={`tabular block text-[12px] ${directionClass(change)}`}>
              {quote ? (
                <>
                  <span aria-hidden="true">{directionGlyph(change)} </span>
                  {formatPercent(change)}
                </>
              ) : (
                <span className="text-text-subtle">24h —</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
