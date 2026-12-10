'use client';

import { useLocale, useTranslations } from 'next-intl';
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import type { SymbolRef } from '@stocky/core';
import type {
  AccountSummary,
  PaperOrderRecord,
  PaperPositionRecord,
} from '@stocky/db';
import { type ExitKind, INSUFFICIENT_CASH_AT_FILL, exitKind, liquidationPrice, money } from '@stocky/db/pure';
import { directionClass, displayTicker, formatPrice, formatRelativeTime } from '@/lib/format';
import { HIDDEN_SYMBOL_LABEL } from '@/lib/hidden-symbol';
import { useHiddenSymbol } from '@/lib/hidden-symbol-context';
import { ConfirmDialog } from '../confirm-dialog';
import { ClosePositionDialog } from './close-position-dialog';
import { ExportClosedDialog } from './export-closed-dialog';
import { closedColumns, closedPositionsTable, closedRow } from '@/lib/closed-positions-text';
import { type Currency, useCurrency } from '@/lib/currency';
import { formatVietnamTime } from '@/lib/stock';
import { DATE_LOCALES } from '@/i18n/locales';
import { NumberInput } from '../number-input';
import { SymbolFilter, matchesSymbolQuery } from '../symbol-filter';

/** Live floating P&L for one open position, computed by the page. */
export interface PositionMark {
  price: number | undefined;
  pnl: number;
  percent: number;
}

/** The account summary as display numbers; the exact decimals stay server-side. */
export type SummaryFigures = Record<keyof AccountSummary, number>;

// ------------------------------------------------------------------ shared

/** True where every row is of one market, as in a replay session: the lists then leave the symbol and its search out. */
const SingleSymbolContext = createContext(false);
export const SingleSymbolProvider = SingleSymbolContext.Provider;

/** The search box under a card's header. */
function SymbolFilterBar({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  if (useContext(SingleSymbolContext)) return null;
  return (
    <div className="border-b border-border-subtle px-4 py-2">
      <SymbolFilter value={value} onChange={onChange} />
    </div>
  );
}

function Card({
  title,
  count,
  tabs,
  actions,
  trailing,
  children,
}: {
  title: string;
  count?: number;
  /** Tabs in place of the title, whose own tab is the first: the header then reads as a row of tabs. */
  tabs?: { active: string; items: Array<{ id: string; label: string }>; onSelect: (id: string) => void };
  /** Controls placed right after the counter, e.g. a bulk action. */
  actions?: React.ReactNode;
  /** Right-aligned, level with the right edge of the rows below. */
  trailing?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-card border border-border-subtle bg-surface">
      <div className="flex min-h-[49px] items-center gap-2 border-b border-border-subtle px-4 py-2.5">
        {tabs ? (
          <>
            <h2 className="sr-only">{title}</h2>
            <div role="tablist" className="flex items-center gap-3">
              {tabs.items.map((item, index) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tabs.active === item.id}
                  onClick={() => tabs.onSelect(item.id)}
                  className={`flex items-center gap-2 text-[15px] font-semibold transition-colors ${
                    tabs.active === item.id ? 'text-text' : 'text-text-subtle hover:text-text-muted'
                  }`}
                >
                  {item.label}
                  {index === 0 && count !== undefined && count > 0 && (
                    <span className="rounded-full bg-bg px-2 py-0.5 text-[11px] font-medium text-text-muted">{count}</span>
                  )}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <h2 className="text-[15px] font-semibold">{title}</h2>
            {count !== undefined && count > 0 && (
              <span className="rounded-full bg-bg px-2 py-0.5 text-[11px] font-medium text-text-muted">{count}</span>
            )}
          </>
        )}
        {actions}
        {trailing !== undefined && <div className="ml-auto">{trailing}</div>}
      </div>
      {children}
    </section>
  );
}

/** A small destructive button for a card header. */
function BulkButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="rounded-md border border-border-subtle px-2 py-0.5 text-[11px] font-medium text-text-muted transition-colors hover:border-down/40 hover:bg-down-soft hover:text-down disabled:opacity-40"
    >
      {label}
    </button>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-4 py-6 text-center text-[13px] text-text-muted">{children}</p>;
}

function SideBadge({ side }: { side: 'LONG' | 'SHORT' | 'BUY' | 'SELL' }) {
  const t = useTranslations('Account');
  const up = side === 'LONG' || side === 'BUY';
  return (
    <span
      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${
        up ? 'bg-up-soft text-up' : 'bg-down-soft text-down'
      }`}
    >
      {t(`sides.${side}`)}
    </span>
  );
}

function SymbolButton({
  symbolId,
  symbols,
  onSelect,
}: {
  symbolId: string;
  symbols: ReadonlyMap<string, SymbolRef>;
  onSelect: (symbolId: string) => void;
}) {
  const t = useTranslations('Account');
  if (useContext(SingleSymbolContext)) return null;
  return (
    <button
      type="button"
      onClick={() => onSelect(symbolId)}
      className="truncate text-[13px] font-semibold hover:text-primary"
      title={t('showOnChart')}
    >
      {symbols.get(symbolId)?.baseAsset ?? displayTicker(symbolId)}
    </button>
  );
}

/**
 * A list row that can be the chart's current selection: tinted, marked on its
 * left edge and scrolled into view when its line is clicked on the chart.
 */
function SelectableItem({
  highlighted,
  onToggle,
  label,
  className = '',
  children,
}: {
  highlighted: boolean;
  /** Clicking the row (outside its own buttons and fields) toggles the highlight. */
  onToggle?: () => void;
  /** Accessible name, e.g. "BTC long position". */
  label?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (highlighted) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [highlighted]);

  // The row's own controls (Close, Cancel, SL/TP, the symbol link, the edit
  // fields) keep doing their job; only clicks on the rest of the row select it.
  const fromControl = (target: EventTarget) =>
    target instanceof Element && target.closest('button, input, label, a') !== null;

  return (
    <li
      ref={ref}
      tabIndex={onToggle ? 0 : undefined}
      aria-label={label}
      aria-current={highlighted || undefined}
      onClick={(event) => {
        if (onToggle && !fromControl(event.target)) onToggle();
      }}
      onKeyDown={(event) => {
        if (!onToggle || event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onToggle();
        }
      }}
      className={`transition-colors ${onToggle ? 'cursor-pointer outline-none focus-visible:bg-surface-raised' : ''} ${
        highlighted
          ? 'bg-primary-soft shadow-[inset_3px_0_0_var(--primary)]'
          : onToggle
            ? 'hover:bg-surface-raised'
            : ''
      } ${className}`}
    >
      {children}
    </li>
  );
}

/** Signed money: the sign carries the direction, so a loss never reads "$-5". */
function signedPrice(value: number, currency: Currency): string {
  if (value === 0) return formatPrice(0, currency);
  return `${value > 0 ? '+' : '−'}${formatPrice(Math.abs(value), currency)}`;
}

function signedPercent(value: number): string {
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}%`;
}

function quantity(value: string): string {
  return value.includes('.') ? value.replace(/\.?0+$/, '') : value;
}

function price(value: string | null, currency: Currency): string {
  return value === null ? '—' : formatPrice(Number(value), currency);
}

// ---------------------------------------------------------- open positions

export function OpenPositionsCard({
  positions,
  priceScale = 1,
  marks,
  symbols,
  pending,
  onSelect,
  onClose,
  onCloseAll,
  onUpdateProtection,
  selectedId = null,
  onToggleSelected,
  sellableAt = {},
  clock,
  formatEta,
  news,
  onEditIdea,
  closeRequest,
}: {
  /** Opens the close dialog of a position (a right click on its entry line on the chart); `seq` makes a repeat count. */
  closeRequest?: { id: string; seq: number } | null;
  /** Replays: saves a position's reworded idea (double click its idea row). */
  onEditIdea?: (positionId: string, idea: string) => void;
  /** What to show on a News tab after the positions, e.g. the news of what is traded; no tab without it. */
  news?: React.ReactNode;
  /** The factor the prices are shown at, when a replay hides them: the money is worked out from the real prices. */
  priceScale?: number;
  positions: PaperPositionRecord[];
  marks: ReadonlyMap<string, PositionMark>;
  symbols: ReadonlyMap<string, SymbolRef>;
  pending: boolean;
  onSelect: (symbolId: string) => void;
  /** Closes a position; `quantity` is omitted to close all of it. */
  onClose: (positionId: string, quantity?: string) => void;
  onCloseAll: () => void;
  onUpdateProtection: (positionId: string, stopLoss: string, takeProfit: string) => Promise<boolean>;
  /** The position selected on the chart, if any. */
  selectedId?: string | null;
  /** Highlights a position on the chart, or clears it if it is the current one. */
  onToggleSelected?: (positionId: string, symbolId: string) => void;
  /** When still-settling positions' shares can be sold (Vietnamese T+2), by id. */
  sellableAt?: Readonly<Record<string, number>>;
  /** The clock settlement is measured on (a replay's); the wall clock by default. */
  clock?: number;
  /** How the time the shares arrive reads, e.g. a bar number in a replay. */
  formatEta?: (time: number) => string;
}) {
  const currency = useCurrency();
  const t = useTranslations('Account');
  const tFilter = useTranslations('SymbolFilter');
  const [confirming, setConfirming] = useState(false);
  // The position whose Close button was pressed; the dialog asks how much.
  const [closingId, setClosingId] = useState<string | null>(null);
  const closing = positions.find((p) => p.id === closingId) ?? null;
  // A close asked for from outside (the chart's menu on an entry line).
  const closeSeq = closeRequest?.seq;
  useEffect(() => {
    if (closeRequest) setClosingId(closeRequest.id);
    // Only a new request opens the dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closeSeq]);
  const hideSymbol = useHiddenSymbol();
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'positions' | 'news'>('positions');
  const showNews = news !== undefined && view === 'news';
  const shown = positions.filter((p) => (hideSymbol ? matchesSymbolQuery(query, HIDDEN_SYMBOL_LABEL, HIDDEN_SYMBOL_LABEL) : matchesSymbolQuery(query, displayTicker(p.symbolId), p.symbolId, symbols.get(p.symbolId)?.name, symbols.get(p.symbolId)?.baseAsset)));

  let totalPnl = 0;
  for (const position of positions) totalPnl += marks.get(position.id)?.pnl ?? 0;
  // Positions whose market has no live price yet count as flat in the total.
  const unpriced = positions.filter((p) => marks.get(p.id)?.price === undefined).length;

  return (
    <Card
      title={t('openPositions')}
      count={positions.length}
      tabs={
        news === undefined
          ? undefined
          : {
              active: view,
              items: [
                { id: 'positions', label: t('openPositions') },
                { id: 'news', label: t('tabNews') },
              ],
              onSelect: (id) => setView(id === 'news' ? 'news' : 'positions'),
            }
      }
      actions={
        !showNews && positions.length > 0 && (
          <BulkButton label={t('closeAll')} disabled={pending} onClick={() => setConfirming(true)} />
        )
      }
      trailing={
        !showNews && positions.length > 0 && (
          <span
            className={`tabular text-[13px] font-semibold ${directionClass(totalPnl)}`}
            title={t('totalFloating')}
          >
            {signedPrice(totalPnl, currency)}
          </span>
        )
      }
    >
      <ConfirmDialog
        open={confirming}
        title={t('confirmCloseAll', { count: positions.length })}
        confirmLabel={t('closeAll')}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          onCloseAll();
        }}
      >
        <p>{t('closeAllBody')}</p>
        <div className="tabular mt-3 flex items-center justify-between rounded-inner bg-bg px-3 py-2.5">
          <span>{t('totalFloating')}</span>
          <span className={`text-[16px] font-semibold ${directionClass(totalPnl)}`}>
            {signedPrice(totalPnl, currency)}
          </span>
        </div>
        <p className="mt-2 text-[12px] text-text-subtle">
          {t('closeAllNote')}
          {unpriced > 0 && ` ${t('unpricedNote', { count: unpriced })}`}
        </p>
      </ConfirmDialog>
      {showNews && <div className="max-h-[480px] overflow-y-auto overscroll-contain">{news}</div>}
      {!showNews && positions.length > 0 && <SymbolFilterBar value={query} onChange={setQuery} />}
      {showNews ? null : positions.length === 0 ? (
        <Empty>{t('noOpenPositions')}</Empty>
      ) : shown.length === 0 ? (
        <Empty>{tFilter('noMatches')}</Empty>
      ) : (
        <ul className="divide-y divide-border-subtle">
          {shown.map((position) => (
            <OpenPositionRow
              key={position.id}
              position={position}
              priceScale={priceScale}
              highlighted={position.id === selectedId}
              onToggle={
                onToggleSelected && (() => onToggleSelected(position.id, position.symbolId))
              }
              mark={marks.get(position.id)}
              symbols={symbols}
              pending={pending}
              onSelect={onSelect}
              onClose={setClosingId}
              onUpdateProtection={onUpdateProtection}
              sellableAt={sellableAt[position.id]}
              clock={clock}
              formatEta={formatEta}
              onEditIdea={onEditIdea}
            />
          ))}
        </ul>
      )}
      <ClosePositionDialog
        position={closing}
        asset={
          closing ? (symbols.get(closing.symbolId)?.baseAsset ?? displayTicker(closing.symbolId)) : ''
        }
        price={closing ? marks.get(closing.id)?.price : undefined}
        priceScale={priceScale}
        onCancel={() => setClosingId(null)}
        onConfirm={(quantity) => {
          if (closing) onClose(closing.id, quantity);
          setClosingId(null);
        }}
      />
    </Card>
  );
}

/** A leveraged position's or order's leverage, e.g. "100x"; nothing at 1x. */
function LeverageBadge({ leverage, title }: { leverage: number; title: string }) {
  if (leverage === 1) return null;
  return (
    <span className="rounded bg-primary-soft px-1.5 py-px text-[11px] font-medium text-primary" title={title}>
      {leverage === 0 ? '∞' : `${leverage}x`}
    </span>
  );
}

function OpenPositionRow({
  position,
  priceScale = 1,
  highlighted,
  onToggle,
  mark,
  symbols,
  pending,
  onSelect,
  onClose,
  onUpdateProtection,
  sellableAt,
  clock,
  formatEta,
  onEditIdea,
}: {
  onEditIdea?: (positionId: string, idea: string) => void;
  priceScale?: number;
  position: PaperPositionRecord;
  highlighted: boolean;
  onToggle?: () => void;
  mark: PositionMark | undefined;
  symbols: ReadonlyMap<string, SymbolRef>;
  pending: boolean;
  onSelect: (symbolId: string) => void;
  onClose: (positionId: string) => void;
  onUpdateProtection: (positionId: string, stopLoss: string, takeProfit: string) => Promise<boolean>;
  /** When the shares arrive and can be sold, while they are still settling. */
  sellableAt?: number;
  clock?: number;
  formatEta?: (time: number) => string;
}) {
  const currency = useCurrency();
  const t = useTranslations('Account');
  const fields = useTranslations('Fields');
  const locale = useLocale();
  // Settled once the time passes, without waiting for the page to reload.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (clock !== undefined || sellableAt === undefined || sellableAt <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(sellableAt - now + 1_000, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [clock, sellableAt, now]);
  const settling = sellableAt !== undefined && sellableAt > (clock ?? now);
  const [editing, setEditing] = useState(false);
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const pnl = mark?.pnl ?? 0;
  const leveraged = position.leverage !== 1;
  // Shown at the screen's prices: the liquidation is the entry less the margin per share, and the margin is scaled with the prices.
  const liquidation = leveraged
    ? liquidationPrice(position.side, position.entryPrice, position.quantity, money(String(Number(position.margin) * priceScale)))
    : null;

  function startEditing(): void {
    setStopLoss(position.stopLoss ?? '');
    setTakeProfit(position.takeProfit ?? '');
    setEditing(true);
  }

  async function save(): Promise<void> {
    if (await onUpdateProtection(position.id, stopLoss, takeProfit)) setEditing(false);
  }

  return (
    <SelectableItem
      highlighted={highlighted}
      onToggle={onToggle}
      label={t('positionLabel', {
        asset: symbols.get(position.symbolId)?.baseAsset ?? displayTicker(position.symbolId),
        side: position.side,
      })}
      className="px-4 py-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <SymbolButton symbolId={position.symbolId} symbols={symbols} onSelect={onSelect} />
          <SideBadge side={position.side} />
          <span className="tabular text-[12px] text-text-muted">{quantity(position.quantity)}</span>
          {position.orderType && (
            <span className="text-[12px] text-text-muted" title={t('openedWith')}>
              {t(`types.${position.orderType}`)}
            </span>
          )}
          <LeverageBadge
            leverage={position.leverage}
            title={t('isolatedMargin', { amount: formatPrice(Number(position.margin), currency) })}
          />
        </div>
        <span className={`tabular text-[13px] font-semibold ${directionClass(pnl)}`}>
          {signedPrice(pnl, currency)}
        </span>
      </div>

      <div className="tabular mt-1 flex items-center justify-between gap-3 text-[12px] text-text-muted">
        <span>
          {price(position.entryPrice, currency)} → {mark?.price !== undefined ? formatPrice(mark.price, currency) : '—'}
        </span>
        <span className={directionClass(pnl)}>{signedPercent(mark?.percent ?? 0)}</span>
      </div>
      {/* When it was opened: on a replay's clock in a replay, in Vietnam's time otherwise. */}
      <p className="mt-0.5 text-[11px] text-text-subtle">
        {t('enteredAt', {
          time: formatEta
            ? formatEta(new Date(position.openedAt).getTime())
            : formatVietnamTime(new Date(position.openedAt).getTime(), DATE_LOCALES[locale as keyof typeof DATE_LOCALES] ?? 'en-GB'),
        })}
      </p>
      {settling && (
        <p className="mt-0.5 text-[11px] text-text-subtle" title={t('settlingTitle')}>
          {t('settling', {
            time: formatEta
              ? formatEta(sellableAt!)
              : formatVietnamTime(sellableAt!, DATE_LOCALES[locale as keyof typeof DATE_LOCALES] ?? 'en-GB'),
          })}
        </p>
      )}
      {liquidation !== null && (
        <div className="tabular mt-0.5 flex justify-between gap-3 text-[11px] text-text-subtle">
          <span>{t('margin', { amount: formatPrice(Number(position.margin), currency) })}</span>
          <span>
            {t('liq')} <span className="text-down">{formatPrice(Number(liquidation), currency)}</span>
          </span>
        </div>
      )}

      {editing ? (
        <div className="mt-2.5 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <InlinePrice label={fields('stopLoss')} value={stopLoss} onChange={setStopLoss} />
            <InlinePrice label={fields('takeProfit')} value={takeProfit} onChange={setTakeProfit} />
          </div>
          <p className="text-[11px] text-text-subtle">{t('leaveEmpty')}</p>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-md px-2.5 py-1 text-[12px] text-text-muted hover:text-text"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void save()}
              className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-fg hover:bg-primary-hover disabled:opacity-60"
            >
              {t('save')}
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-1.5 flex flex-wrap items-end justify-between gap-2">
          <dl className="tabular grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 text-[11px]">
            <Level label={t('sl')} tone="down">
              {position.stopLoss === null ? <NoStopLoss /> : price(position.stopLoss, currency)}
            </Level>
            <Level label={t('tp')} tone="up">
              {price(position.takeProfit, currency)}
            </Level>
            <MoneyAt label={t('risk')} side={position.side} entry={position.entryPrice} qty={position.quantity} level={position.stopLoss} scale={priceScale} />
            <MoneyAt label={t('target')} side={position.side} entry={position.entryPrice} qty={position.quantity} level={position.takeProfit} scale={priceScale} />
          </dl>
          <span className="flex gap-1">
            <button
              type="button"
              onClick={startEditing}
              className="rounded-md px-2 py-0.5 text-[12px] text-text-muted transition-colors hover:bg-surface-raised hover:text-text"
            >
              {t('sltp')}
            </button>
            <button
              type="button"
              disabled={pending || settling}
              title={settling ? t('settlingTitle') : undefined}
              onClick={() => onClose(position.id)}
              className="rounded-md px-2 py-0.5 text-[12px] font-medium text-text-muted transition-colors hover:bg-down-soft hover:text-down disabled:opacity-40"
            >
              {t('close')}
            </button>
          </span>
        </div>
      )}
      <IdeaLine idea={position.idea} onEdit={onEditIdea && ((idea) => onEditIdea(position.id, idea))} />
    </SelectableItem>
  );
}

function InlinePrice({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useTranslations('Account');
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] text-text-muted">{label}</span>
      <NumberInput
        autoComplete="off"
        value={value}
        onValueChange={onChange}
        placeholder={t('none')}
        className="tabular h-[32px] w-full rounded-md border border-border-subtle bg-surface px-2 text-[13px] outline-none placeholder:text-text-subtle focus:border-primary"
      />
    </label>
  );
}

// ---------------------------------------------------------- pending orders

export function PendingOrdersCard({
  orders,
  priceScale = 1,
  symbols,
  pending,
  onSelect,
  onCancel,
  onCancelAll,
  onUpdateProtection,
  onEditIdea,
  selectedId = null,
  onToggleSelected,
}: {
  orders: PaperOrderRecord[];
  /** The factor the prices are shown at, when a replay hides them: the money is worked out from the real prices. */
  priceScale?: number;
  symbols: ReadonlyMap<string, SymbolRef>;
  pending: boolean;
  onSelect: (symbolId: string) => void;
  onCancel: (orderId: string) => void;
  onCancelAll: () => void;
  /** Replays: saves a pending order's reworded idea (click its idea row). */
  onEditIdea?: (orderId: string, idea: string) => void;
  /** Sets or clears an order's SL and TP; blank means none. True when saved. */
  onUpdateProtection: (orderId: string, stopLoss: string, takeProfit: string) => Promise<boolean>;
  /** The order selected on the chart, if any. */
  selectedId?: string | null;
  /** Highlights an order on the chart, or clears it if it is the current one. */
  onToggleSelected?: (orderId: string, symbolId: string) => void;
}) {
  const t = useTranslations('Account');
  const [confirming, setConfirming] = useState(false);
  const open = orders.filter((o) => o.status === 'PENDING');
  // A rejection happens later, in the matcher, so it has to be shown somewhere
  // or the order would just silently vanish.
  const rejected = orders.filter((o) => o.status === 'REJECTED' && o.type !== 'MARKET');

  return (
    <Card
      title={t('pendingOrders')}
      count={open.length}
      actions={
        open.length > 0 && (
          <BulkButton label={t('cancelAll')} disabled={pending} onClick={() => setConfirming(true)} />
        )
      }
    >
      <ConfirmDialog
        open={confirming}
        title={t('confirmCancelAll', { count: open.length })}
        confirmLabel={t('cancelAll')}
        cancelLabel={t('keepOrders')}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          onCancelAll();
        }}
      >
        <p>{t('cancelAllBody')}</p>
      </ConfirmDialog>
      {open.length === 0 && rejected.length === 0 ? (
        <Empty>{t('noPendingOrders')}</Empty>
      ) : (
        <ul className="divide-y divide-border-subtle">
          {open.map((order) => (
            <PendingOrderRow
              key={order.id}
              order={order}
              priceScale={priceScale}
              symbols={symbols}
              pending={pending}
              highlighted={order.id === selectedId}
              onToggle={onToggleSelected && (() => onToggleSelected(order.id, order.symbolId))}
              onSelect={onSelect}
              onCancel={onCancel}
              onUpdateProtection={onUpdateProtection}
              onEditIdea={onEditIdea}
            />
          ))}
          {rejected.map((order) => (
            <li key={order.id} className="px-4 py-2.5 opacity-70">
              <div className="flex items-center gap-2">
                <SymbolButton symbolId={order.symbolId} symbols={symbols} onSelect={onSelect} />
                <SideBadge side={order.side} />
                <span className="text-[12px] text-text-muted">{t(`types.${order.type}`)}</span>
                <span className="rounded bg-down-soft px-1.5 py-0.5 text-[10px] font-medium text-down">
                  {t('rejected')}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-text-muted">
                {order.rejectReason === INSUFFICIENT_CASH_AT_FILL ? t('rejectedNoCash') : order.rejectReason}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function PendingOrderRow({
  order,
  priceScale = 1,
  symbols,
  pending,
  highlighted,
  onToggle,
  onSelect,
  onCancel,
  onUpdateProtection,
  onEditIdea,
}: {
  order: PaperOrderRecord;
  onEditIdea?: (orderId: string, idea: string) => void;
  priceScale?: number;
  symbols: ReadonlyMap<string, SymbolRef>;
  pending: boolean;
  highlighted: boolean;
  onToggle?: () => void;
  onSelect: (symbolId: string) => void;
  onCancel: (orderId: string) => void;
  onUpdateProtection: (orderId: string, stopLoss: string, takeProfit: string) => Promise<boolean>;
}) {
  const currency = useCurrency();
  const t = useTranslations('Account');
  const fields = useTranslations('Fields');
  const [editing, setEditing] = useState(false);
  const [stopLoss, setStopLoss] = useState('');
  const [takeProfit, setTakeProfit] = useState('');
  const missing = order.stopLoss === null || order.takeProfit === null;
  // SL and TP money is measured from where the order expects to enter.
  const orderSide = order.side === 'BUY' ? ('LONG' as const) : ('SHORT' as const);
  const orderEntry = order.type === 'STOP' ? order.stopPrice : order.limitPrice;

  function startEditing(): void {
    setStopLoss(order.stopLoss ?? '');
    setTakeProfit(order.takeProfit ?? '');
    setEditing(true);
  }

  async function save(): Promise<void> {
    if (await onUpdateProtection(order.id, stopLoss, takeProfit)) setEditing(false);
  }

  return (
    <SelectableItem
      highlighted={highlighted}
      onToggle={onToggle}
      label={t('orderLabel', {
        asset: symbols.get(order.symbolId)?.baseAsset ?? displayTicker(order.symbolId),
        side: order.side,
        type: order.type,
      })}
      className="px-4 py-3"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <SymbolButton symbolId={order.symbolId} symbols={symbols} onSelect={onSelect} />
          <SideBadge side={order.side} />
          <span className="text-[12px] text-text-muted">{t(`types.${order.type}`)}</span>
          <LeverageBadge leverage={order.leverage} title={t('leverageTitle')} />
          {order.triggeredAt && (
            <span className="rounded bg-primary-soft px-1.5 py-0.5 text-[10px] font-medium text-primary">
              {t('triggered')}
            </span>
          )}
        </div>
        <span className="flex gap-1">
          <button
            type="button"
            onClick={startEditing}
            className="rounded-md px-2 py-0.5 text-[12px] text-text-muted transition-colors hover:bg-surface-raised hover:text-text"
          >
            {t('sltp')}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => onCancel(order.id)}
            className="rounded-md px-2 py-0.5 text-[12px] text-text-muted transition-colors hover:bg-down-soft hover:text-down disabled:opacity-40"
          >
            {t('cancel')}
          </button>
        </span>
      </div>
      <dl className="tabular mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[12px]">
        <Detail label={t('qty')} value={quantity(order.quantity)} />
        {order.type === 'STOP_LIMIT' ? (
          <Detail
            label={t('entry')}
            value={`${price(order.stopPrice, currency)} → ${price(order.limitPrice, currency)}`}
            title={t('stopThenLimit')}
          />
        ) : order.type === 'MARKET' ? (
          // Queued while the market was shut: it takes the price the next session opens at.
          <Detail label={t('entry')} value={t('atNextOpen')} title={t('atNextOpenHint')} />
        ) : (
          <Detail label={t('entry')} value={price(order.type === 'STOP' ? order.stopPrice : order.limitPrice, currency)} />
        )}
        {order.stopLoss === null ? (
          <div className="flex justify-between gap-2">
            <dt className="text-text-subtle">{t('sl')}</dt>
            <dd>
              <NoStopLoss />
            </dd>
          </div>
        ) : (
          <Detail label={t('sl')} value={price(order.stopLoss, currency)} tone="down" />
        )}
        <Detail label={t('tp')} value={price(order.takeProfit, currency)} tone="up" />
        <MoneyAt label={t('risk')} side={orderSide} entry={orderEntry} qty={order.quantity} level={order.stopLoss} spread scale={priceScale} />
        <MoneyAt label={t('target')} side={orderSide} entry={orderEntry} qty={order.quantity} level={order.takeProfit} spread scale={priceScale} />
      </dl>

      {editing && (
        <div className="mt-2.5 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <InlinePrice label={fields('stopLoss')} value={stopLoss} onChange={setStopLoss} />
            <InlinePrice label={fields('takeProfit')} value={takeProfit} onChange={setTakeProfit} />
          </div>
          <p className="text-[11px] text-text-subtle">{t('measuredFromEntry')}</p>
          <div className="flex justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-md px-2.5 py-1 text-[12px] text-text-muted hover:text-text"
            >
              {t('cancel')}
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={() => void save()}
              className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-fg hover:bg-primary-hover disabled:opacity-60"
            >
              {t('save')}
            </button>
          </div>
        </div>
      )}

      {/* The chart gesture is invisible otherwise, so say so where it applies. */}
      {highlighted && missing && !editing && (
        <p className="mt-1.5 text-[11px] text-primary">
          {t('tip', {
            missing:
              order.stopLoss === null && order.takeProfit === null
                ? 'both'
                : order.stopLoss === null
                  ? 'sl'
                  : 'tp',
          })}
        </p>
      )}
      <IdeaLine idea={order.idea} onEdit={onEditIdea && ((idea) => onEditIdea(order.id, idea))} singleClick />
    </SelectableItem>
  );
}

/**
 * A missing stop loss, flagged in the danger colour: without one, nothing
 * limits the loss on the trade. For a short, only liquidation does.
 */
/** A label and value side by side, e.g. an open position's SL. */
function Level({
  label,
  tone,
  children,
}: {
  label: string;
  tone?: 'up' | 'down';
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <dt className="text-text-subtle">{label}</dt>
      <dd className={tone === 'up' ? 'text-up' : tone === 'down' ? 'text-down' : ''}>{children}</dd>
    </div>
  );
}

/**
 * What closing at an SL (Risk) or TP (Target) gains or loses, measured from
 * the entry. A stop moved past the entry shows the profit it locks in.
 * `spread`: label and value at either end, as in a pending order's details.
 */
function MoneyAt({
  label,
  side,
  entry,
  qty,
  level,
  spread = false,
  scale = 1,
}: {
  label: string;
  side: 'LONG' | 'SHORT';
  entry: string | null;
  qty: string;
  level: string | null;
  spread?: boolean;
  /** The prices' factor when they are shown scaled: the move is worked out in the real prices. */
  scale?: number;
}) {
  const currency = useCurrency();
  const move =
    level === null || entry === null
      ? Number.NaN
      : side === 'LONG'
        ? (Number(level) - Number(entry)) / scale
        : (Number(entry) - Number(level)) / scale;
  const pnl = move * Number(qty);
  const known = Number.isFinite(pnl);
  return (
    <div className={`flex items-center ${spread ? 'justify-between gap-2' : 'gap-1.5'}`}>
      <dt className="text-text-subtle">{label}</dt>
      <dd className={known ? directionClass(pnl) : 'text-text-subtle'}>{known ? signedPrice(pnl, currency) : '—'}</dd>
    </div>
  );
}

function NoStopLoss() {
  const t = useTranslations('Account');
  return (
    <span
      title={t('noStopTitle')}
      className="rounded bg-down-soft px-1.5 py-px text-[11px] font-semibold text-down"
    >
      <span aria-hidden="true">⚠ </span>
      {t('none')}
    </span>
  );
}

/** The idea an order was placed with, under its row; nothing when it had none. With `onEdit`, a double click turns it into a box to reword it. */
function IdeaLine({ idea, onEdit, singleClick = false }: { idea?: string | null; onEdit?: (idea: string) => void; singleClick?: boolean }) {
  const t = useTranslations('Account');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  if (!idea) return null;
  const finish = (save: boolean) => {
    setEditing(false);
    if (save && draft.trim() !== idea) onEdit?.(draft);
  };
  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        maxLength={500}
        aria-label={t('idea')}
        onChange={(event) => setDraft(event.target.value)}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === 'Enter') finish(true);
          else if (event.key === 'Escape') finish(false);
        }}
        onBlur={() => finish(true)}
        className="mt-1.5 w-full rounded-inner border border-primary bg-bg px-2 py-1 text-[12px] outline-none"
      />
    );
  }
  return (
    <p
      className={`mt-1.5 text-[12px] leading-snug text-text-muted ${onEdit ? 'cursor-text' : ''}`}
      title={onEdit ? t(singleClick ? 'ideaEditClickHint' : 'ideaEditHint') : undefined}
      onClick={
        onEdit && singleClick
          ? (event) => {
              event.stopPropagation();
              setDraft(idea);
              setEditing(true);
            }
          : undefined
      }
      onDoubleClick={
        onEdit && !singleClick
          ? (event) => {
              event.stopPropagation();
              setDraft(idea);
              setEditing(true);
            }
          : undefined
      }
    >
      <span className="font-medium text-text-subtle">{t('idea')}:</span> {idea}
    </p>
  );
}

function Detail({
  label,
  value,
  tone,
  title,
}: {
  label: string;
  value: string;
  tone?: 'up' | 'down';
  title?: string;
}) {
  return (
    <div className="flex justify-between gap-2" title={title}>
      <dt className="text-text-subtle">{label}</dt>
      <dd className={`truncate ${value === '—' ? 'text-text-subtle' : tone === 'up' ? 'text-up' : tone === 'down' ? 'text-down' : ''}`}>
        {value}
      </dd>
    </div>
  );
}

// -------------------------------------------------------- closed positions

/** Reason badges, coloured by what closed the trade; worded under Account.closeReasons. */
const CLOSE_REASON_CLASSES: Record<ExitKind, string> = {
  STOP_LOSS: 'bg-down-soft text-down',
  // A stop trailed into profit and hit there.
  TRAIL_PROFIT: 'bg-up-soft text-up',
  TAKE_PROFIT: 'bg-up-soft text-up',
  MANUAL: 'bg-bg text-text-muted',
  // Neither SL, TP nor manual: the position lost its whole margin.
  LIQUIDATION: 'bg-down-soft text-down',
};

export function ClosedPositionsCard({
  positions,
  priceScale = 1,
  symbols,
  onSelect,
  selectedId = null,
  onToggleSelected,
  formatTime,
  exportable = false,
}: {
  /** The factor the prices are shown at, when a replay hides them: the money is worked out from the real prices. */
  priceScale?: number;
  positions: PaperPositionRecord[];
  symbols: ReadonlyMap<string, SymbolRef>;
  onSelect: (symbolId: string) => void;
  /** Offers an Export button at the header's right: every closed position as aligned text (a replay review's). */
  exportable?: boolean;
  /** The trade picked to show on the chart, if any. */
  selectedId?: string | null;
  /** Shows a trade on the chart, or clears it if it is the current one. */
  onToggleSelected?: (positionId: string, symbolId: string) => void;
  /** When each closed; "3 days ago" by default, replay time in a replay. */
  formatTime?: (time: number) => string;
}) {
  const currency = useCurrency();
  const t = useTranslations('Account');
  const locale = useLocale();
  const timeOf = formatTime ?? ((time: number) => formatRelativeTime(time, locale));
  const tFilter = useTranslations('SymbolFilter');
  const hideSymbol = useHiddenSymbol();
  const [query, setQuery] = useState('');
  const shown = positions.filter((p) => (hideSymbol ? matchesSymbolQuery(query, HIDDEN_SYMBOL_LABEL, HIDDEN_SYMBOL_LABEL) : matchesSymbolQuery(query, displayTicker(p.symbolId), p.symbolId, symbols.get(p.symbolId)?.name, symbols.get(p.symbolId)?.baseAsset)));
  const tExport = useTranslations('ClosedExport');
  const [exported, setExported] = useState<string | null>(null);
  function buildExport(): string {
    const columns = closedColumns((key) => tExport(key));
    const rows = positions.map((position) => {
      const kind = exitKind(position);
      return closedRow(
        {
          side: position.side,
          quantity: position.quantity,
          entryPrice: position.entryPrice,
          exitPrice: position.exitPrice,
          realizedPnl: position.realizedPnl,
          openedAt: new Date(position.openedAt).getTime(),
          closedAt: position.closedAt ? new Date(position.closedAt).getTime() : null,
          idea: position.idea ?? null,
        },
        { symbol: hideSymbol ? HIDDEN_SYMBOL_LABEL : displayTicker(position.symbolId), reason: kind ? t(`closeReasons.${kind}.label`) : '', timeOf },
      );
    });
    return closedPositionsTable(columns, rows);
  }
  return (
    <Card
      title={t('closedPositions')}
      count={positions.length}
      trailing={
        exportable ? (
          <button
            type="button"
            disabled={positions.length === 0}
            onClick={() => setExported(buildExport())}
            className="rounded-inner border border-border-subtle px-2.5 py-1 text-[12px] font-medium text-text-muted transition-colors hover:border-border-strong hover:text-text disabled:opacity-40"
          >
            {tExport('export')}
          </button>
        ) : undefined
      }
    >
      <ExportClosedDialog text={exported} onClose={() => setExported(null)} />
      {positions.length > 0 && <SymbolFilterBar value={query} onChange={setQuery} />}
      {positions.length === 0 ? (
        <Empty>{t('nothingClosed')}</Empty>
      ) : shown.length === 0 ? (
        <Empty>{tFilter('noMatches')}</Empty>
      ) : (
        <ul className="max-h-[360px] divide-y divide-border-subtle overflow-y-auto">
          {shown.map((position) => {
            const pnl = Number(position.realizedPnl ?? 0);
            return (
              <SelectableItem
                key={position.id}
                highlighted={position.id === selectedId}
                onToggle={
                  onToggleSelected && (() => onToggleSelected(position.id, position.symbolId))
                }
                label={t('tradeLabel', {
                  asset: symbols.get(position.symbolId)?.baseAsset ?? displayTicker(position.symbolId),
                  side: position.side,
                })}
                className="px-4 py-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <SymbolButton symbolId={position.symbolId} symbols={symbols} onSelect={onSelect} />
                    <SideBadge side={position.side} />
                    <span className="tabular text-[12px] text-text-muted">
                      {quantity(position.quantity)}
                    </span>
                    {(position.orderType || position.partial) && (
                      <span
                        className="text-[12px] text-text-muted"
                        title={
                          position.partial ? t('openedWithPartial') : t('openedWith')
                        }
                      >
                        {[position.orderType && t(`types.${position.orderType}`), position.partial && t('partial')]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    )}
                  </div>
                  <span className={`tabular text-[13px] font-semibold ${directionClass(pnl)}`}>
                    {signedPrice(pnl, currency)}
                    {Number(position.entryPrice) * Number(position.quantity) > 0 && (
                      <span className="ml-1 font-normal">
                        ({signedPercent((pnl / ((Number(position.entryPrice) / priceScale) * Number(position.quantity))) * 100)})
                      </span>
                    )}
                  </span>
                </div>
                <div className="tabular mt-1 flex items-center justify-between gap-3 text-[12px] text-text-muted">
                  <span>
                    {price(position.entryPrice, currency)} → {price(position.exitPrice, currency)}
                  </span>
                  <span className="flex items-center gap-1.5">
                    {exitKind(position) && (
                      <span
                        title={t(`closeReasons.${exitKind(position)!}.title`)}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${CLOSE_REASON_CLASSES[exitKind(position)!]}`}
                      >
                        {t(`closeReasons.${exitKind(position)!}.label`)}
                      </span>
                    )}
                    {position.closedAt && timeOf(new Date(position.closedAt).getTime())}
                  </span>
                </div>
                <IdeaLine idea={position.idea} />
              </SelectableItem>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ assets

export function AssetsCard({
  summary,
  positions,
  marks,
  symbols,
  onSelect,
}: {
  summary: SummaryFigures;
  positions: PaperPositionRecord[];
  marks: ReadonlyMap<string, PositionMark>;
  symbols: ReadonlyMap<string, SymbolRef>;
  onSelect: (symbolId: string) => void;
}) {
  const currency = useCurrency();
  const t = useTranslations('Account');
  return (
    <Card title={t('assets')}>
      <div className="px-4 pb-1 pt-3">
        <p className="text-[12px] text-text-muted">{t('equity')}</p>
        <p className="tabular text-[22px] font-semibold tracking-tight">{formatPrice(summary.equity, currency)}</p>
      </div>
      <dl className="tabular space-y-1.5 px-4 py-3 text-[13px]">
        <Row label={t('initialBalance')} value={formatPrice(summary.initialBalance, currency)} />
        <Row label={t('cash')} value={formatPrice(summary.cash, currency)} />
        {summary.reservedCash > 0 && (
          <Row label={t('reserved')} value={formatPrice(summary.reservedCash, currency)} muted />
        )}
        <Row label={t('inPositions')} value={formatPrice(summary.usedMargin, currency)} muted />
        <Row
          label={t('totalPnl')}
          value={`${signedPrice(summary.totalPnl, currency)} (${signedPercent(summary.totalPnlPercent)})`}
          tone={summary.totalPnl}
          strong
        />
        <Row label={t('realized')} value={signedPrice(summary.realizedPnl, currency)} tone={summary.realizedPnl} muted />
        <Row label={t('floating')} value={signedPrice(summary.floatingPnl, currency)} tone={summary.floatingPnl} muted />
      </dl>

      <div className="border-t border-border-subtle px-4 py-3">
        <p className="mb-2 text-[12px] font-medium text-text-muted">{t('openPositions')}</p>
        {positions.length === 0 ? (
          <p className="text-[12px] text-text-subtle">{t('noneYet')}</p>
        ) : (
          <ul className="space-y-1.5">
            {positions.map((position) => {
              const pnl = marks.get(position.id)?.pnl ?? 0;
              return (
                <li key={position.id} className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="flex min-w-0 items-center gap-2">
                    <SymbolButton symbolId={position.symbolId} symbols={symbols} onSelect={onSelect} />
                    <SideBadge side={position.side} />
                  </span>
                  <span className={`tabular font-medium ${directionClass(pnl)}`}>{signedPrice(pnl, currency)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}

function Row({
  label,
  value,
  tone,
  muted,
  strong,
}: {
  label: string;
  value: string;
  tone?: number;
  muted?: boolean;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className={muted ? 'text-text-subtle' : 'text-text-muted'}>{label}</dt>
      <dd className={`${strong ? 'font-semibold' : ''} ${tone === undefined ? '' : directionClass(tone)}`}>
        {value}
      </dd>
    </div>
  );
}
