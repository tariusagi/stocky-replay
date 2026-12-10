'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

/** A profit or loss's colour: green for a gain, red for a loss. */
const TONE = { up: 'text-up', down: 'text-down', flat: 'text-text-muted' } as const;

export interface TradeItem {
  id: string;
  label: string;
  /** A closed trade's result, written after its dates: the profit or loss, and its percentage of the cost when known. */
  result?: { amount: string; percent: string | null; tone: 'up' | 'down' | 'flat' };
}

interface TradesMenuProps {
  /** The closed trades on the chart: each can be hidden on its own. */
  trades?: readonly TradeItem[];
  /** Whether the closed trades are drawn at all: the group checkbox. */
  historyOn: boolean;
  onToggleHistory: () => void;
  /** The portfolios' cost lines on the chart, one for each portfolio that holds the symbol. */
  costs?: readonly TradeItem[];
  /** Whether the cost lines are drawn at all: the group checkbox. */
  costOn: boolean;
  onToggleCost: () => void;
  /** The ids of the items the reader has hidden. Every item is shown until it is hidden. */
  hidden: ReadonlySet<string>;
  onToggleItem: (id: string) => void;
}

/**
 * "Show trades": a list of the trades on the chart, each with its own checkbox, all checked to begin with. A group checkbox
 * turns the closed trades, or the portfolio cost lines, on or off as a whole; an item's own checkbox hides just that one.
 */
export function TradesMenu({ trades = [], historyOn, onToggleHistory, costs = [], costOn, onToggleCost, hidden, onToggleItem }: TradesMenuProps) {
  const t = useTranslations('Chart');
  const [open, setOpen] = useState(false);
  // Where the list is drawn, from the button's place on the screen when it opens: fixed to the viewport, so a narrow screen or a
  // clipped toolbar cannot cut it off.
  const [place, setPlace] = useState<{ top: number; left: number; width: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  function toggle(): void {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      const width = Math.min(300, window.innerWidth - 16);
      // Under the button, right-aligned to it, but never past either side of the screen.
      const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
      setPlace({ top: rect.bottom + 6, left, width });
    }
    setOpen(true);
  }

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent): void {
      if (!containerRef.current?.contains(event.target as Node) && !listRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') setOpen(false);
    }
    // The list is placed where the button was: a scroll or a resize moves the button, so the list closes.
    function onMove(event: Event): void {
      // Scrolling the list itself is not the page moving.
      if (event.target instanceof Node && listRef.current?.contains(event.target)) return;
      setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onMove, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onMove, true);
    };
  }, [open]);

  const shown = (groupOn: boolean, items: readonly TradeItem[]) => (groupOn ? items.filter((item) => !hidden.has(item.id)).length : 0);
  const count = shown(historyOn, trades) + shown(costOn, costs);
  const total = trades.length + costs.length;

  /** A row's name, then its profit or loss and its percentage, coloured green for a gain and red for a loss. */
  const withResult = (label: string, result: TradeItem['result']): React.ReactNode => (
    <>
      {label}
      {result && (
        <span className={`ml-2 tabular ${TONE[result.tone]}`}>
          {result.amount}
          {result.percent !== null && <span className="ml-1.5">({result.percent})</span>}
        </span>
      )}
    </>
  );

  const row = (checked: boolean, disabled: boolean, label: React.ReactNode, onChange: () => void, key: string) => (
    <label
      key={key}
      className={`flex items-center gap-2 px-3 py-1.5 text-[13px] ${disabled ? 'opacity-50' : 'cursor-pointer hover:bg-surface-raised'}`}
    >
      <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} className="h-3.5 w-3.5 accent-[var(--primary)]" />
      <span className="tabular min-w-0 truncate">{label}</span>
    </label>
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('tradesHint')}
        className={`flex items-center gap-1.5 whitespace-nowrap rounded-inner border px-2.5 py-1 text-[12px] transition-colors ${
          open ? 'border-primary text-primary' : 'border-border-subtle text-text-muted hover:border-border-strong hover:text-text'
        }`}
      >
        {t('showCost')}
        <span className="tabular text-[11px] text-text-subtle">
          {count}/{total}
        </span>
        <span aria-hidden="true" className="text-[9px] leading-none opacity-70">
          {open ? '▲' : '▼'}
        </span>
      </button>

      {open && place && (
        <div
          ref={listRef}
          role="menu"
          aria-label={t('showCost')}
          style={{ position: 'fixed', top: place.top, left: place.left, width: place.width }}
          className="z-50 max-h-[min(440px,70vh)] overflow-y-auto rounded-inner border border-border-subtle bg-surface py-1 shadow-xl"
        >
          {trades.length > 0 && (
            <div className="border-b border-border-subtle pb-1">
              {row(historyOn, false, `${t('closedTrades')} (${trades.length})`, onToggleHistory, 'history-group')}
              {trades.map((trade) =>
                row(
                  !hidden.has(trade.id),
                  !historyOn,
                  withResult(trade.label, trade.result),
                  () => onToggleItem(trade.id),
                  trade.id,
                ),
              )}
            </div>
          )}
          {costs.length > 0 && (
            <div className="pt-1">
              {row(costOn, false, t('portfolioCost'), onToggleCost, 'cost-group')}
              {costs.map((cost) =>
                row(!hidden.has(cost.id), !costOn, withResult(cost.label, cost.result), () => onToggleItem(cost.id), cost.id),
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
