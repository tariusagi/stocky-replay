'use client';

import type { PositionAlertApi } from '@/lib/position-alerts';
import { ConfirmDialog } from '../confirm-dialog';
import type { ReplayIndexSource } from '@/hooks/use-index-candles';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import type { ToolbarLayout } from '@/lib/chart-toolbars';
import type { Candle, Interval, SymbolRef } from '@stocky/core';
import type { Money, PaperOrderRecord, PaperPositionRecord } from '@stocky/db';
import type { TradingCosts } from '@stocky/db/pure';
import {
  computeReservedCash,
  money,
  pnlPercent,
  stopLocksProfit,
  summarizeAccount,
  toNumber,
  unrealizedPnl,
} from '@stocky/db/pure';
import { realOrder, realPosition, realPrice } from '@/lib/replay-price-scale';
import { atr } from '@stocky/indicators';
import type { PaperOrderInput } from '@/app/trade/actions';
import type { ActionResult } from '@/lib/action-helpers';
import type { ChartSettings } from '@/lib/chart-settings';
import type { TradeSettings } from '@/lib/trade-settings';
import { ChartPanel, type ChartStore } from '../chart-panel';
import type { ChartEntry, ChartPriceLine, ChartTrade, SpawnKind } from '../price-chart';
import { alertOfLine } from '@/lib/alert-lines';
import { type EquityData, EquityPanel } from './equity-panel';
import { DRAFT_OWNER, OrderCard } from './order-card';
import { ReplayOrderCard } from './replay-order-card';
import { PaneHandle, usePaneWidths } from './pane-handle';
import type { StripActivity } from './symbol-strip';
import {
  AssetsCard,
  ClosedPositionsCard,
  OpenPositionsCard,
  PendingOrdersCard,
  SingleSymbolProvider,
  type PositionMark,
  type SummaryFigures,
} from './account-cards';
import { directionClass, formatPrice, priceCurrency, priceDecimals } from '@/lib/format';
import { type Bounds } from '@/lib/replay-order-plan';
import { levelBounds } from '@/lib/replay-order-plan';
import { type Currency, CurrencyProvider } from '@/lib/currency';

/**
 * Where the workspace's trading goes: the live paper account (server actions)
 * or a bar replay session (the replay engine). Every call resolves to a
 * result for the notification; `refresh` runs after one that changed things.
 */
export interface TradeBackend {
  placeOrder: (input: PaperOrderInput) => Promise<ActionResult>;
  cancelOrder: (orderId: string) => Promise<ActionResult>;
  cancelAllOrders: () => Promise<ActionResult>;
  closePosition: (positionId: string, quantity?: string) => Promise<ActionResult>;
  closeAllPositions: () => Promise<ActionResult>;
  updateProtection: (
    positionId: string,
    levels: { stopLoss: string; takeProfit: string },
  ) => Promise<ActionResult>;
  modifyOrder: (
    orderId: string,
    changes: { limitPrice?: string; stopPrice?: string; stopLoss?: string; takeProfit?: string },
  ) => Promise<ActionResult>;
  /** Replays: rewrites an open position's idea. */
  updateIdea?: (positionId: string, idea: string) => Promise<ActionResult>;
  /** Replays: rewords a pending order's idea. */
  updateOrderIdea?: (orderId: string, idea: string) => Promise<ActionResult>;
  refresh: () => void;
}

/** The candles on the chart and how to change their timeframe (see `useCandles`). */
export interface CandleFeed {
  candles: Candle[];
  interval: Interval;
  loadedInterval: Interval;
  loadedSymbolId: string;
  setInterval: (interval: Interval) => void;
  loading: boolean;
}

/** The account's money; its positions and orders come separately. */
export interface WorkspaceAccount {
  initialBalance: Money;
  cash: Money;
  realizedPnl: Money;
}

export type Toast = { tone: 'ok' | 'error'; text: string };

interface TradeWorkspaceProps {
  /** The page heading, e.g. "Paper trading"; the account's figures follow it. */
  title: React.ReactNode;
  subtitle: React.ReactNode;
  /** The heading row's right-hand side, e.g. the live-connection status. */
  headerAside?: React.ReactNode;
  /** Between the heading and the chart, e.g. the replay controls; also shown in chart fullscreen. */
  controls?: React.ReactNode;
  /** Above `controls`, outside fullscreen, e.g. a replay's statistics. */
  aboveControls?: React.ReactNode;
  /** The News tab of the Open positions card, e.g. the news of what is traded; no tab without it. */
  positionsNews?: React.ReactNode;
  /** Inside the chart card above its toolbar, e.g. the market strip. */
  chartHeader: React.ReactNode;
  /** Whether the chart's toolbars offer Reset layout (not in a replay session). */
  showLayoutReset?: boolean;
  /** Whether the heading shows the account's figures after the title (not in a replay session). */
  showSummary?: boolean;
  /** The side panes sit flush against the chart, with no column gap between them. */
  flushPanes?: boolean;
  /** Told whether an order is being set up: the replay holds its play and step until it is confirmed or cancelled. */
  onDraftingChange?: (drafting: boolean) => void;
  selectedId: string;
  onSelectSymbol: (symbolId: string) => void;
  symbolMap: ReadonlyMap<string, SymbolRef>;
  chart: CandleFeed;
  /** A replay: where its chart's VN-Index bars come from, and the clock they are cut at. */
  indexSource?: ReplayIndexSource;
  chartSettings: ChartSettings;
  /** Keep chart settings and drawings here instead of the user's preferences. */
  chartStore?: ChartStore;
  /** Labels chart times instead of dates, e.g. bar numbers. */
  timeFormatter?: (timeMs: number) => string;
  /** False in a replay: its chart does not show the real market's open or closed state. */
  liveMarket?: boolean;
  /** How a closed trade's time is shown. */
  formatTime?: (timeMs: number) => string;
  tradeSettings: TradeSettings;
  /** Null until the user has an account to trade (live). */
  account: WorkspaceAccount | null;
  openPositions: PaperPositionRecord[];
  closedPositions: PaperPositionRecord[];
  orders: PaperOrderRecord[];
  /** Current prices by symbol. */
  prices: ReadonlyMap<string, Money>;
  /** The selected market's price. */
  marketPrice: number | undefined;
  backend: TradeBackend | null;
  /** Looked at, not traded: no order ticket, and every action refused. */
  readOnly?: boolean;
  /** The equity curve's source; by default the paper session `accountId`'s. */
  equity?: { load: () => Promise<EquityData>; historyKey: string };
  /** The paper session traded here. */
  accountId?: string;
  /** The account's currency, which every amount below is shown in. */
  currency?: Currency;
  /** When still-settling positions' shares can be sold (Vietnamese T+2), by id. */
  sellableAt?: Readonly<Record<string, number>>;
  /** The clock settlement is measured on: the replay's; the wall clock by default. */
  clock?: number;
  /** The chart's timeframes; every one by default. */
  chartIntervals?: readonly Interval[];
  /** In place of the Trade panel when there is no account yet. */
  noAccount?: React.ReactNode;
  /** A notification from outside, e.g. a replayed fill; `seq` makes a repeat count. */
  notice?: (Toast & { seq: number }) | null;
  /** Sets a price alert where the chart is right clicked; none in a replay. */
  onCreateAlert?: (price: number) => void;
  /** How long and short positions drawn on the chart keep alerts; see ChartPanel. */
  positionAlerts?: PositionAlertApi;
  /** Price alert levels to draw on the chart, e.g. the selected market's. */
  alertLines?: readonly ChartPriceLine[];
  /** An alert line dragged to a new price. */
  onMoveAlert?: (alertId: string, price: number) => void;
  /** Removes an alert, from the menu of its line. */
  onRemoveAlert?: (alertId: string) => void;
  /**
   * A bar replay's way of trading: the order card is one Buy button that sets an order up on the chart with levels from the ATR; the lines of a
   * confirmed order are thin and dashed (solid once filled), carry their profit or loss, and a take profit can be removed from its menu.
   */
  simpleTicket?: boolean;
  /** The stop loss each locked order was placed with, by order id: the lowest its stop may be moved to (see the replay engine). */
  stopFloors?: Readonly<Record<string, string>>;
  /**
   * A replay's play bar: the top of the right-hand panel (above the chart on a narrow screen, and in the chart's fullscreen bar). In a replay the
   * closed positions and the assets are at the chart's left, under `leftTop`, and not in the right-hand panel.
   */
  sideTop?: React.ReactNode;
  /** At the top of the chart's left side in a replay, above the assets and the closed positions: its statistics. */
  leftTop?: React.ReactNode;
  /** A replay review: a card under the assets, and no pending orders (a finished session has none to act on). */
  belowAssets?: React.ReactNode;
  hidePendingOrders?: boolean;
  /** Offers an Export of the closed positions as text (a replay review's). */
  exportClosed?: boolean;
  /** A replay: told when the idea pop-up of the order ticket opens or closes, so the replay can wait while it is open. */
  onAskingIdea?: (open: boolean) => void;
  /** A replay: the session's trading costs, for the fees in the cash an order needs. */
  costs?: TradingCosts;
  /** The chart's toolbars as the account keeps them: open or closed, where they sit, and the timeframes pinned. Absent: the browser's own. */
  chartToolbars?: { open?: boolean; layout?: ToolbarLayout; pinned?: Interval[] };
  /** Lines of what has just been hit (a closed trade's levels), drawn solid and not draggable while a notice about them is on screen. */
  ghostLines?: readonly ChartPriceLine[];
  /** A replay's statistics, shown above the year table of the equity curve's full view. */
  equityStatistics?: React.ReactNode;
  /**
   * A replay that shows its prices scaled: the positions, orders, prices and candles given are the shown ones. Money is worked out from
   * the real prices, which are these divided by the scale. 1 (the default) when they are real.
   */
  priceScale?: number;
  /** The previous day's close in real prices, for the day's price band of a replay order (null where there is none). */
  dayReference?: number | null;
}

/** "+$500.00" or "−$42.10": the sign carries the direction. */
function signedMoney(value: number, currency: Currency): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${formatPrice(Math.abs(value), currency)}`;
}

/** "+5.0%" or "−2.3%", to one decimal as a headline figure. */
function signedPercent(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${Math.abs(value).toFixed(1)}%`;
}

/**
 * The trading screen: chart with the account's levels on it, the order
 * ticket, the account cards and the equity curve. Shared by Paper trading and
 * Bar replay, which differ only in where prices come from and where orders go
 * (`backend`).
 */
export function TradeWorkspace({
  title,
  subtitle,
  headerAside,
  controls,
  aboveControls,
  positionsNews,
  chartHeader,
  showLayoutReset = true,
  showSummary = true,
  flushPanes = false,
  onDraftingChange,
  selectedId,
  onSelectSymbol,
  symbolMap,
  chart,
  chartSettings,
  chartStore,
  timeFormatter,
  liveMarket = true,
  formatTime,
  tradeSettings,
  account,
  openPositions,
  closedPositions,
  orders,
  prices,
  marketPrice,
  backend,
  readOnly = false,
  equity,
  accountId,
  currency = 'USD',
  sellableAt,
  clock,
  chartIntervals,
  noAccount,
  notice,
  onCreateAlert,
  positionAlerts,
  alertLines,
  onMoveAlert,
  onRemoveAlert,
  simpleTicket = false,
  stopFloors,
  ghostLines,
  equityStatistics,
  priceScale = 1,
  dayReference = null,
  sideTop,
  leftTop,
  onAskingIdea,
  indexSource,
  belowAssets,
  hidePendingOrders = false,
  exportClosed = false,
  costs,
  chartToolbars,
}: TradeWorkspaceProps) {
  const t = useTranslations('Workspace');
  const ticket = useTranslations('OrderCard');
  const accountText = useTranslations('Account');
  const [pending, startTransition] = useTransition();
  const [draftLines, setDraftLines] = useState<ChartPriceLine[]>([]);
  // While a new order is being placed (the ticket draws on the chart), the
  // existing positions, orders and closed trades step aside so only it shows.
  // The liquidation level alone does not count: a leveraged market ticket
  // always has one, as its entry is the market price.
  const drafting = draftLines.some((line) => line.id !== 'draft-liquidation');
  useEffect(() => {
    onDraftingChange?.(drafting);
  }, [drafting, onDraftingChange]);
  const [toast, setToast] = useState<Toast | null>(null);
  /**
   * The latest price clicked on the chart, for the order ticket to drop into
   * its armed price field. `seq` makes a second click at the same price count.
   */
  const [chartPick, setChartPick] = useState<{ price: number; seq: number } | null>(null);
  // A line of the order being placed, dropped at a new price on the chart.
  const [draftMove, setDraftMove] = useState<{ id: string; price: number; seq: number } | null>(null);
  const [closeRequest, setCloseRequest] = useState<{ id: string; seq: number } | null>(null);
  // The pending order whose Cancel order was picked on its chart line, waiting for the reader to confirm.
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [draftRemove, setDraftRemove] = useState<{ seq: number } | null>(null);
  /** The closed trade picked in the Closed positions card. */
  const [selectedTradeId, setSelectedTradeId] = useState<string | null>(null);
  /** The position or order whose lines were clicked on the chart. */
  const [selectedOwner, setSelectedOwner] = useState<string | null>(null);
  /**
   * Where dragged lines were dropped, shown until the reloaded account catches
   * up, so a line does not jump back while its save is in flight. `settled`
   * marks the saves that succeeded; those go once fresh data arrives.
   */
  const [dragged, setDragged] = useState<Map<string, { price: number; settled: boolean }>>(
    () => new Map(),
  );

  const pendingOrders = useMemo(() => orders.filter((o) => o.status === 'PENDING'), [orders]);

  // The money the screen works out, from the real prices (the same as the shown ones when they are real). Shares and cash are as they are.
  const moneyOf = useCallback((position: PaperPositionRecord) => (priceScale === 1 ? position : realPosition(position, priceScale)), [priceScale]);
  const moneyPrices = useMemo(
    () => (priceScale === 1 ? prices : new Map([...prices].map(([symbolId, price]) => [symbolId, money(realPrice(Number(price), priceScale))]))),
    [prices, priceScale],
  );
  const moneyPositions = useMemo(() => openPositions.map(moneyOf), [openPositions, moneyOf]);
  const moneyPending = useMemo(
    () => (priceScale === 1 ? pendingOrders : pendingOrders.map((order) => realOrder(order, priceScale))),
    [pendingOrders, priceScale],
  );

  // The latest ATR(14) on the chart's timeframe: the ticket's default SL/TP distance.
  const latestAtr = useMemo(() => {
    if (chart.candles.length < 15) return null;
    return atr(chart.candles, 14).at(-1) ?? null;
  }, [chart.candles]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4_000);
    return () => clearTimeout(timer);
  }, [toast]);

  const noticeSeq = notice?.seq;
  useEffect(() => {
    if (notice) setToast({ tone: notice.tone, text: notice.text });
    // Only a new notice shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noticeSeq]);

  // ---- valuation ----

  const marks = useMemo(() => {
    const map = new Map<string, PositionMark>();
    for (const position of openPositions) {
      const price = prices.get(position.symbolId);
      const moneyPrice = moneyPrices.get(position.symbolId);
      const real = moneyOf(position);
      map.set(position.id, {
        price: price === undefined ? undefined : toNumber(price),
        pnl: moneyPrice === undefined ? 0 : toNumber(unrealizedPnl(real, moneyPrice)),
        percent: moneyPrice === undefined ? 0 : pnlPercent(real, moneyPrice),
      });
    }
    return map;
  }, [openPositions, prices, moneyPrices, moneyOf]);

  // What each market has going on: floating P&L for the equity panel.
  const stripActivity = useMemo(() => {
    const activity = new Map<string, StripActivity>();
    const entry = (symbolId: string): StripActivity => {
      let found = activity.get(symbolId);
      if (!found) {
        found = { positions: 0, orders: 0, pnl: 0 };
        activity.set(symbolId, found);
      }
      return found;
    };
    for (const position of openPositions) {
      const item = entry(position.symbolId);
      item.positions += 1;
      item.pnl += marks.get(position.id)?.pnl ?? 0;
    }
    for (const order of pendingOrders) entry(order.symbolId).orders += 1;
    return activity;
  }, [openPositions, pendingOrders, marks]);

  // Each open position's entry label, with its live P&L, e.g.
  // "SHORT 0.0123 +$45.00". Handed to the chart as label overrides, so a
  // price tick relabels the lines instead of redrawing them all.
  const entryTitles = useMemo(() => {
    const titles = new Map<string, string>();
    for (const position of openPositions) {
      if (position.symbolId !== selectedId) continue;
      const mark = marks.get(position.id);
      if (!mark || mark.price === undefined) continue;
      const qty = position.quantity.replace(/\.?0+$/, '');
      const noSl =
        position.stopLoss === null &&
        position.id === selectedOwner &&
        !dragged.has(`${position.id}:sl`)
          ? ` · ${t('noSl')}`
          : '';
      titles.set(
        `${position.id}:entry`,
        `${accountText(`sides.${position.side}`)} ${qty} ${signedMoney(mark.pnl, currency)}${noSl}`,
      );
    }
    return titles;
  }, [openPositions, marks, selectedId, selectedOwner, dragged, t, accountText]);

  // A replay's open entries carry their floating profit or loss as a tag at the right of the chart, above the line, live with the price:
  // the money and its share of what the position cost.
  const positionTags = useMemo(() => {
    const tags = new Map<string, { text: string; tone: 'up' | 'down' | 'cost'; head: string; pnl: null }>();
    for (const position of openPositions) {
      const mark = marks.get(position.id);
      if (!mark || mark.price === undefined) continue;
      const sign = mark.pnl > 0 ? '+' : mark.pnl < 0 ? '−' : '';
      tags.set(`${position.id}:entry`, {
        text: `${signedMoney(mark.pnl, currency)} (${sign}${Math.abs(mark.percent).toFixed(2)}%)`,
        tone: mark.pnl > 0 ? 'up' : mark.pnl < 0 ? 'down' : 'cost',
        head: '',
        pnl: null,
      });
    }
    return tags;
  }, [openPositions, marks, currency]);

  // An ongoing replay's total floating P&L over its open positions, in money and as a share of what they cost, above the price line.
  const floatingTag = useMemo(() => {
    if (!simpleTicket || readOnly) return null;
    let pnl = 0;
    let cost = 0;
    let marked = 0;
    for (const position of openPositions) {
      if (position.symbolId !== selectedId) continue;
      const mark = marks.get(position.id);
      if (!mark || mark.price === undefined) continue;
      pnl += mark.pnl;
      cost += toNumber(moneyOf(position).entryPrice) * toNumber(position.quantity);
      marked += 1;
    }
    if (marked === 0) return null;
    const percent = cost > 0 ? (pnl / cost) * 100 : 0;
    const sign = pnl > 0 ? '+' : pnl < 0 ? '−' : '';
    return {
      text: `${signedMoney(pnl, currency)} (${sign}${Math.abs(percent).toFixed(2)}%)`,
      tone: pnl > 0 ? ('up' as const) : pnl < 0 ? ('down' as const) : ('cost' as const),
    };
  }, [simpleTicket, readOnly, openPositions, selectedId, marks, currency, moneyOf]);

  // For the equity panel: live floating P&L per market, and a key that
  // changes whenever positions open, close or resize, so history is rebuilt.
  const liveFloating = useMemo(() => {
    const floating = new Map<string, number>();
    for (const [symbolId, activity] of stripActivity) floating.set(symbolId, activity.pnl);
    return floating;
  }, [stripActivity]);
  const equityHistoryKey = useMemo(
    () =>
      [
        ...openPositions.map((p) => `${p.id}:${p.quantity}`),
        ...closedPositions.map((p) => p.id),
      ].join('|'),
    [openPositions, closedPositions],
  );

  const summary = useMemo<SummaryFigures | null>(() => {
    if (!account) return null;
    const exact = summarizeAccount({
      initialBalance: account.initialBalance,
      cash: account.cash,
      // Reserved as the engine reserves it: the pending orders' costs too, at the price now.
      reservedCash: computeReservedCash(moneyPending, moneyPrices.get(selectedId) ?? null, costs),
      realizedPnl: account.realizedPnl,
      positions: moneyPositions,
      prices: moneyPrices,
    });
    return {
      initialBalance: toNumber(exact.initialBalance),
      cash: toNumber(exact.cash),
      reservedCash: toNumber(exact.reservedCash),
      availableCash: toNumber(exact.availableCash),
      usedMargin: toNumber(exact.usedMargin),
      floatingPnl: toNumber(exact.floatingPnl),
      realizedPnl: toNumber(exact.realizedPnl),
      equity: toNumber(exact.equity),
      totalPnl: toNumber(exact.totalPnl),
      totalPnlPercent: exact.totalPnlPercent,
    };
  }, [account, moneyPending, moneyPositions, moneyPrices, selectedId, costs]);

  // ---- chart overlays for the selected market ----
  //
  // Line ids are `<owner id>:<field>`, which is how a drag finds what to save.
  //
  // Styles: large-dashed for a level not yet reached (a pending order's entry and
  // stop, every SL and TP), solid for one already filled (a position's entry).
  // Selecting a position or order hides every other one, and turns its own
  // lines solid and heavier, ready to drag.

  const priceLines = useMemo<ChartPriceLine[]>(() => {
    const lines: ChartPriceLine[] = [];
    const add = (
      ownerId: string,
      field: string,
      price: string,
      title: string,
      tone: ChartPriceLine['tone'],
      draggable: boolean,
      trade?: ChartPriceLine['pnlAt'],
      spawn?: ChartPriceLine['spawn'],
      extra?: Partial<ChartPriceLine>,
    ) => {
      // While one position or order is highlighted, the rest step aside.
      if (selectedOwner !== null && ownerId !== selectedOwner) return;
      const id = `${ownerId}:${field}`;
      const selected = ownerId === selectedOwner;
      const filled = field === 'entry' && openPositions.some((p) => p.id === ownerId);
      lines.push({
        id,
        price: dragged.get(id)?.price ?? toNumber(price),
        title,
        tone,
        ownerId,
        draggable,
        // A replay's levels are thin: dashed until reached, solid once filled or picked.
        style: selected || filled ? 'solid' : simpleTicket ? 'dashed' : 'largeDashed',
        emphasized: selected,
        // A highlighted trade's SL and TP labels show the money at stake.
        // A replay's stop and target always carry theirs, as a tag.
        pnlAt: selected || simpleTicket ? trade : undefined,
        tag: simpleTicket && (field === 'sl' || field === 'tp') ? true : undefined,
        spawn: selected ? spawn : undefined,
        protection: field === 'sl' || field === 'tp' ? true : undefined,
        ...extra,
      });
    };
    // The price steps a dragged level may not be dropped closer than, and the price now, for where each may go.
    const tickSize = symbolMap.get(selectedId)?.tickSize;
    // Scaled with the shown prices, so a dragged level steps by the same amount on the screen as the market's step is in the real prices.
    const tick = (tickSize ?? 10 ** -priceDecimals(tickSize, marketPrice ?? 0)) * priceScale;
    const nowPrice = marketPrice;

    // A right click on any of a position's lines offers to close it, and on a pending order's entry to cancel it.
    const closeMenu: Partial<ChartPriceLine> = readOnly ? {} : { menuItems: [{ key: 'close', label: t('closePositionMenu') }] };
    const cancelMenu: Partial<ChartPriceLine> = readOnly ? {} : { menuItems: [{ key: 'cancel', label: t('cancelOrderMenu') }] };
    for (const position of openPositions) {
      if (position.symbolId !== selectedId) continue;
      const qty = position.quantity.replace(/\.?0+$/, '');
      const trade = {
        side: position.side,
        entry: toNumber(position.entryPrice),
        quantity: toNumber(position.quantity),
        scale: priceScale,
      };
      // A dropped-but-unsaved SL or TP counts as there, so its line shows at once.
      const stopLoss = position.stopLoss ?? (dragged.has(`${position.id}:sl`) ? '0' : null);
      const takeProfit = position.takeProfit ?? (dragged.has(`${position.id}:tp`) ? '0' : null);

      // A filled position's entry is history and never moves. While the
      // position is highlighted and lacks an SL or TP, dragging the entry
      // pulls one out. Which one depends on the side of the market price it
      // is dropped on, as the server judges SL and TP: for a long, below the
      // market is a stop loss and above it a take profit.
      const missingSl = stopLoss === null;
      const missingTp = takeProfit === null;
      const spawn =
        missingSl || missingTp
          ? {
              above: position.side === 'LONG' ? (missingTp ? 'tp' as const : null) : (missingSl ? 'sl' as const : null),
              below: position.side === 'LONG' ? (missingSl ? 'sl' as const : null) : (missingTp ? 'tp' as const : null),
              trade,
              pivot: 'market' as const,
            }
          : undefined;
      // Highlighted with no stop loss: say so on the entry line itself too.
      const noSl = missingSl && position.id === selectedOwner ? ` · ${t('noSl')}` : '';
      // A replay's entry is blue and carries the floating profit or loss at its right, always (see `positionTags`).
      add(position.id, 'entry', position.entryPrice, `${accountText(`sides.${position.side}`)} ${qty}${noSl}`,
        simpleTicket ? 'primary' : position.side === 'LONG' ? 'up' : 'down', spawn !== undefined, undefined, spawn,
        { ...(simpleTicket ? { tag: true } : {}), ...closeMenu });
      // A stop may be raised to the price now but not past it, and not below the level it was placed at; a target stays above the price.
      const floor = position.orderId ? stopFloors?.[position.orderId] : undefined;
      const slBounds = simpleTicket && nowPrice !== undefined ? { min: floor !== undefined ? Number(floor) : tick, max: nowPrice - tick } : undefined;
      const tpBounds = simpleTicket && nowPrice !== undefined ? { min: nowPrice + tick } : undefined;
      // A stop trailed past the entry locks a profit in: labelled Trail, on a green tag.
      const trailing = position.stopLoss !== null && stopLocksProfit(position.side, position.entryPrice, position.stopLoss);
      if (stopLoss !== null) {
        add(position.id, 'sl', stopLoss, trailing ? t('trailStop') : 'SL', trailing ? 'up' : 'down', true, trade, undefined,
          { ...(slBounds ? { bounds: slBounds } : {}), ...(trailing ? { tag: true, tagTone: 'up' as const } : {}), ...closeMenu });
      }
      if (takeProfit !== null) {
        add(position.id, 'tp', takeProfit, 'TP', 'up', true, trade, undefined, { ...(simpleTicket ? { bounds: tpBounds, removeLabel: t('removeTp') } : {}), ...closeMenu });
      }
    }

    for (const order of pendingOrders) {
      if (order.symbolId !== selectedId) continue;
      const entry = order.type === 'STOP' ? order.stopPrice : order.limitPrice;
      // Where a replay order's levels may be dragged (see `levelBounds`): none for an order without a stop loss and a target.
      const orderPlan =
        simpleTicket && entry !== null && order.stopLoss !== null && order.takeProfit !== null
          ? {
              type: order.type === 'STOP_LIMIT' && order.triggeredAt ? ('LIMIT' as const) : order.type,
              entry: toNumber(order.type === 'STOP' || (order.type === 'STOP_LIMIT' && !order.triggeredAt) ? (order.stopPrice ?? entry) : entry),
              stopLoss: toNumber(order.stopLoss),
              takeProfit: toNumber(order.takeProfit),
              limit: order.type === 'STOP_LIMIT' && !order.triggeredAt && order.limitPrice !== null ? toNumber(order.limitPrice) : null,
            }
          : null;
      const levelAt = (level: 'entry' | 'limit' | 'sl' | 'tp', stopFloor?: number): { bounds: Bounds } | undefined => {
        if (!orderPlan || nowPrice === undefined) return undefined;
        const bounds = levelBounds(level, orderPlan, nowPrice, tick, stopFloor);
        return bounds.min !== undefined && bounds.max !== undefined && bounds.min > bounds.max ? undefined : { bounds };
      };
      // Once a stop-limit has triggered its stop is spent; only the limit remains.
      if (order.type === 'STOP_LIMIT' && order.stopPrice !== null && !order.triggeredAt) {
        add(order.id, 'stop', order.stopPrice, ticket('lineStop', { side: order.side }), 'primary', true, undefined, undefined,
          { ...levelAt('entry'), ...cancelMenu });
      }
      // An order's SL and TP are measured from where it expects to enter, which
      // follows its entry line if that is being dragged too.
      const entryId = `${order.id}:entry`;
      const trade =
        entry === null
          ? undefined
          : {
              side: order.side === 'BUY' ? ('LONG' as const) : ('SHORT' as const),
              entry: dragged.get(entryId)?.price ?? toNumber(entry),
              quantity: toNumber(order.quantity),
            };
      // A dropped-but-unsaved SL or TP counts as there, so its line shows at once.
      const stopLoss = order.stopLoss ?? (dragged.has(`${order.id}:sl`) ? '0' : null);
      const takeProfit = order.takeProfit ?? (dragged.has(`${order.id}:tp`) ? '0' : null);

      if (entry !== null) {
        // A plain drag moves the order; Shift+drag pulls out a missing SL or
        // TP, on the side of the entry the server will check it against.
        const isBuy = order.side === 'BUY';
        const spawn =
          trade && (stopLoss === null || takeProfit === null)
            ? {
                above: isBuy ? (takeProfit === null ? 'tp' as const : null) : (stopLoss === null ? 'sl' as const : null),
                below: isBuy ? (stopLoss === null ? 'sl' as const : null) : (takeProfit === null ? 'tp' as const : null),
                trade,
                pivot: 'line' as const,
                modifier: 'shift' as const,
              }
            : undefined;
        const noSl = stopLoss === null && order.id === selectedOwner ? ` · ${t('noSl')}` : '';
        const title = ticket(order.type === 'STOP' ? 'lineStop' : 'lineLimit', { side: order.side });
        // A stop-limit's limit is yellow, apart from its blue stop.
        const stopLimit = simpleTicket && order.type === 'STOP_LIMIT';
        add(order.id, 'entry', entry, stopLimit ? ticket('lineLimit', { side: order.side }) : `${title}${noSl}`,
          stopLimit ? 'warn' : 'primary', true, undefined, spawn, { ...(stopLimit ? levelAt('limit') : levelAt('entry')), ...cancelMenu });
      }
      const orderFloor = stopFloors?.[order.id];
      if (stopLoss !== null) add(order.id, 'sl', stopLoss, 'SL', 'down', true, trade, undefined, levelAt('sl', orderFloor === undefined ? undefined : Number(orderFloor)));
      if (takeProfit !== null) {
        add(order.id, 'tp', takeProfit, 'TP', 'up', true, trade, undefined,
          simpleTicket ? { ...levelAt('tp'), removeLabel: t('removeTp') } : undefined);
      }
    }
    return drafting ? draftLines : [...lines, ...(ghostLines ?? []), ...draftLines];
    // draftMove: a refused drop leaves the ticket as it was, and a fresh array
    // redraws the line back where the ticket has it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openPositions, pendingOrders, selectedId, draftLines, drafting, selectedOwner, dragged, draftMove, t, ticket, accountText, simpleTicket, stopFloors, ghostLines, marketPrice, symbolMap, readOnly, priceScale]);

  // The chart market's open positions, each marked on the bar it was opened on.
  const chartEntries = useMemo<ChartEntry[]>(
    () =>
      openPositions
        .filter((p) => p.symbolId === selectedId)
        .map((p) => ({
          id: p.id,
          time: new Date(p.openedAt).getTime(),
          price: toNumber(p.entryPrice),
          side: p.side === 'SHORT' ? ('short' as const) : ('long' as const),
          label: `${t(p.side === 'SHORT' ? 'markShort' : 'markBuy')} ${formatPrice(toNumber(p.entryPrice), priceCurrency(p.symbolId))}`,
          idea: p.idea,
        })),
    [openPositions, selectedId, t],
  );

  // The ideas of the chart market's pending orders, written under their entry levels at the latest bar.
  const pendingIdeas = useMemo(
    () =>
      pendingOrders
        .filter((o) => o.symbolId === selectedId && o.idea)
        .map((o) => ({ id: o.id, price: toNumber((o.type === 'STOP' ? o.stopPrice : o.limitPrice) ?? o.stopPrice ?? '0'), idea: o.idea! }))
        .filter((o) => o.price > 0),
    [pendingOrders, selectedId],
  );

  // The chart market's closed trades, drawn entry to exit when History is on.
  const chartTrades = useMemo<ChartTrade[]>(
    () =>
      closedPositions
        .filter((p) => p.symbolId === selectedId && p.closedAt && p.exitPrice !== null)
        .map((p) => ({
          id: p.id,
          entryTime: new Date(p.openedAt).getTime(),
          entryPrice: toNumber(p.entryPrice),
          exitTime: new Date(p.closedAt!).getTime(),
          exitPrice: toNumber(p.exitPrice!),
          pnl: toNumber(p.realizedPnl ?? '0'),
          quantity: toNumber(p.quantity),
          idea: p.idea,
          stopLoss: p.initialStopLoss ? toNumber(p.initialStopLoss) : null,
          takeProfit: p.initialTakeProfit ? toNumber(p.initialTakeProfit) : null,
        })),
    [closedPositions, selectedId],
  );

  // A picked trade only stays picked while its market is on the chart.
  useEffect(() => {
    if (!selectedTradeId) return;
    const trade = closedPositions.find((p) => p.id === selectedTradeId);
    if (!trade || trade.symbolId !== selectedId) setSelectedTradeId(null);
  }, [selectedTradeId, closedPositions, selectedId]);

  /**
   * Picks a closed trade from the list, bringing its market onto the chart
   * first if need be, which then centres on it. Picking it again clears it.
   */
  function toggleTrade(tradeId: string, symbolId: string): void {
    if (selectedTradeId === tradeId) {
      setSelectedTradeId(null);
      return;
    }
    if (symbolId !== selectedId) onSelectSymbol(symbolId);
    setSelectedTradeId(tradeId);
  }

  // A highlighted position or order without a stop loss is flagged on the chart
  // in the danger colour, with how to add one. A just-dropped SL still saving
  // counts as there.
  const missingStopLoss = useMemo(() => {
    if (!selectedOwner || dragged.has(`${selectedOwner}:sl`)) return null;
    const position = openPositions.find((p) => p.id === selectedOwner);
    if (position) return position.stopLoss === null ? 'position' : null;
    const order = pendingOrders.find((o) => o.id === selectedOwner);
    if (order) return order.stopLoss === null ? 'order' : null;
    return null;
  }, [selectedOwner, openPositions, pendingOrders, dragged]);

  // A selection only lasts while its position or order is open, and on this market.
  useEffect(() => {
    if (!selectedOwner) return;
    const onChart =
      openPositions.some((p) => p.id === selectedOwner && p.symbolId === selectedId) ||
      pendingOrders.some((o) => o.id === selectedOwner && o.symbolId === selectedId);
    if (!onChart) setSelectedOwner(null);
  }, [selectedOwner, openPositions, pendingOrders, selectedId]);

  // Fresh account data has the saved levels, so settled drags are no longer needed.
  useEffect(() => {
    setDragged((previous) => {
      if (![...previous.values()].some((d) => d.settled)) return previous;
      return new Map([...previous].filter(([, d]) => !d.settled));
    });
  }, [openPositions, pendingOrders]);

  /**
   * Highlights a position or order picked in the Trade panel, bringing its
   * market onto the chart first if need be. Picking it again clears it.
   */
  function toggleSelected(ownerId: string, symbolId: string): void {
    if (selectedOwner === ownerId) {
      setSelectedOwner(null);
      return;
    }
    if (symbolId !== selectedId) onSelectSymbol(symbolId);
    setSelectedOwner(ownerId);
  }

  /**
   * Saves a line dropped at a new price: an SL/TP on a position, any level on
   * an order, or a new SL/TP pulled out of a position's entry (`spawned`).
   */
  async function dropLine(line: ChartPriceLine, rawPrice: number, spawned?: SpawnKind): Promise<void> {
    if (!backend || !line.ownerId) return;
    // A level pulled out of the entry is saved as that level.
    const field = spawned ?? line.id.slice(line.ownerId.length + 1);
    line = spawned ? { ...line, id: `${line.ownerId}:${spawned}` } : line;
    const price = rawPrice.toFixed(priceDecimals(symbolMap.get(selectedId)?.tickSize, rawPrice));

    const forget = () =>
      setDragged((previous) => {
        const next = new Map(previous);
        next.delete(line.id);
        return next;
      });
    setDragged((previous) => new Map(previous).set(line.id, { price: Number(price), settled: false }));

    let result: { ok: true; message?: string } | { ok: false; error: string };
    const position = openPositions.find((p) => p.id === line.ownerId);
    const order = pendingOrders.find((o) => o.id === line.ownerId);
    if (position) {
      result = await backend.updateProtection(position.id, {
        stopLoss: field === 'sl' ? price : (position.stopLoss ?? ''),
        takeProfit: field === 'tp' ? price : (position.takeProfit ?? ''),
      });
    } else if (order) {
      result = await backend.modifyOrder(
        order.id,
        field === 'sl'
          ? { stopLoss: price }
          : field === 'tp'
            ? { takeProfit: price }
            : field === 'stop' || order.type === 'STOP'
              ? { stopPrice: price }
              : { limitPrice: price },
      );
    } else {
      forget();
      return;
    }

    if (!result.ok) {
      // Refused (e.g. an SL dragged past the market): the line snaps back.
      forget();
      setToast({ tone: 'error', text: result.error });
      return;
    }
    setDragged((previous) => {
      const next = new Map(previous);
      const entry = next.get(line.id);
      if (entry) next.set(line.id, { ...entry, settled: true });
      return next;
    });
    setToast({ tone: 'ok', text: result.message ?? t('updated') });
    backend.refresh();
  }

  // ---- account actions ----

  function run(action: () => Promise<ActionResult>): void {
    if (readOnly || !backend) {
      setToast({ tone: 'error', text: t('finished') });
      return;
    }
    startTransition(async () => {
      const result = await action();
      setToast(
        result.ok
          ? { tone: 'ok', text: result.message ?? t('done') }
          : { tone: 'error', text: result.error },
      );
      if (result.ok) backend.refresh();
    });
  }

  /** Takes the take profit off a position or a pending order, from the menu of its line. The stop loss has no such menu: it stays. */
  async function removeTakeProfit(ownerId: string): Promise<void> {
    if (!backend || readOnly) return;
    const position = openPositions.find((p) => p.id === ownerId);
    const order = pendingOrders.find((o) => o.id === ownerId);
    const result = position
      ? await backend.updateProtection(position.id, { stopLoss: position.stopLoss ?? '', takeProfit: '' })
      : order
        ? await backend.modifyOrder(order.id, { takeProfit: '' })
        : null;
    if (!result) return;
    setToast(result.ok ? { tone: 'ok', text: result.message ?? t('updated') } : { tone: 'error', text: result.error });
    if (result.ok) backend.refresh();
  }

  async function updateOrderProtection(orderId: string, stopLoss: string, takeProfit: string) {
    if (!backend || readOnly) return false;
    const result = await backend.modifyOrder(orderId, { stopLoss, takeProfit });
    if (!result.ok) {
      setToast({ tone: 'error', text: result.error });
      return false;
    }
    setToast({ tone: 'ok', text: result.message ?? t('updated') });
    backend.refresh();
    return true;
  }

  async function updateProtection(positionId: string, stopLoss: string, takeProfit: string) {
    if (!backend || readOnly) return false;
    const result = await backend.updateProtection(positionId, { stopLoss, takeProfit });
    if (!result.ok) {
      setToast({ tone: 'error', text: result.error });
      return false;
    }
    setToast({ tone: 'ok', text: result.message ?? t('updated') });
    backend.refresh();
    return true;
  }

  const selectedSymbol = symbolMap.get(selectedId);

  const closedCard =
    account && summary && backend ? (
      <ClosedPositionsCard
        positions={closedPositions}
        priceScale={priceScale}
        symbols={symbolMap}
        onSelect={onSelectSymbol}
        selectedId={selectedTradeId}
        onToggleSelected={toggleTrade}
        formatTime={formatTime}
        exportable={exportClosed}
      />
    ) : null;
  const { widths: paneWidths, setWidths: setPaneWidths, save: savePaneWidths } = usePaneWidths({ left: 320, right: 380 });

  const openCard = backend ? (
      <OpenPositionsCard
        positions={openPositions}
        priceScale={priceScale}
        marks={marks}
        symbols={symbolMap}
        pending={pending}
        onSelect={onSelectSymbol}
        onClose={(id, quantity) => run(() => backend.closePosition(id, quantity))}
        onCloseAll={() => run(() => backend.closeAllPositions())}
        onUpdateProtection={updateProtection}
        selectedId={selectedOwner}
        onToggleSelected={toggleSelected}
        sellableAt={sellableAt}
        clock={clock}
        formatEta={formatTime}
        news={positionsNews}
        closeRequest={closeRequest}
        onEditIdea={backend.updateIdea ? (id, idea) => run(() => backend.updateIdea!(id, idea)) : undefined}
      />
  ) : null;

  const equityPanel =
    account && summary ? (
      <EquityPanel
        symbols={symbolMap}
        liveEquity={summary.equity}
        liveFloating={liveFloating}
        historyKey={equity?.historyKey ?? equityHistoryKey}
        load={equity?.load}
        accountId={accountId}
        refetch={!equity}
        timeFormatter={timeFormatter}
        statistics={equityStatistics}
      />
    ) : null;

  const pendingCard = !hidePendingOrders ? (
    <PendingOrdersCard
      orders={orders}
      priceScale={priceScale}
      symbols={symbolMap}
      pending={pending}
      onSelect={onSelectSymbol}
      onCancel={(id) => run(() => backend!.cancelOrder(id))}
      onCancelAll={() => run(() => backend!.cancelAllOrders())}
      onUpdateProtection={updateOrderProtection}
      onEditIdea={backend?.updateOrderIdea ? (id, idea) => run(() => backend.updateOrderIdea!(id, idea)) : undefined}
      selectedId={selectedOwner}
      onToggleSelected={toggleSelected}
    />
  ) : null;

  const assetsCard =
    account && summary && backend ? (
      <AssetsCard summary={summary} positions={openPositions} marks={marks} symbols={symbolMap} onSelect={onSelectSymbol} />
    ) : null;

  // The trade's lines and the alert lines, merged once per change: a new
  // array on every render would redraw every line on each price tick.
  const chartLines = useMemo(
    () => (alertLines && alertLines.length > 0 ? [...priceLines, ...alertLines] : priceLines),
    [priceLines, alertLines],
  );

  return (
    <CurrencyProvider currency={currency}>
    <SingleSymbolProvider value={simpleTicket}>
    <div className={`w-full ${flushPanes ? '' : 'space-y-4'}`}>
      <ConfirmDialog
        open={cancelling !== null}
        title={t('cancelOrderTitle')}
        confirmLabel={t('cancelOrderConfirm')}
        cancelLabel={t('cancelOrderKeep')}
        tone="danger"
        onConfirm={() => {
          const id = cancelling;
          setCancelling(null);
          if (id && backend) run(() => backend.cancelOrder(id));
        }}
        onCancel={() => setCancelling(null)}
      >
        {t('cancelOrderBody')}
      </ConfirmDialog>
      {/* Nothing to show (a replay carries its own heading): no empty line above the chart. */}
      {(title || subtitle || headerAside || (summary && showSummary)) && (
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight">
            {title}
            {summary && showSummary && (
              // Only the P&L is coloured; the balances are neutral context.
              <span className="tabular ml-2 text-[20px] font-medium text-text-muted">
                {t('headerSummary', {
                  initial: formatPrice(summary.initialBalance, currency),
                  equity: formatPrice(summary.equity, currency),
                })}{' '}
                <span className={directionClass(summary.totalPnl)} title={t('headerPnlTitle')}>
                  {t('headerPnl', {
                    pnl: signedMoney(summary.totalPnl, currency),
                    percent: signedPercent(summary.totalPnlPercent),
                  })}
                </span>
                )
              </span>
            )}
          </h1>
          {subtitle && <div className="mt-0.5 text-[13px] text-text-muted">{subtitle}</div>}
        </div>
        {headerAside}
      </header>
      )}

      {aboveControls}
      {controls}

      <div
        className={`relative grid grid-cols-1 items-start ${flushPanes ? 'flat-panes' : 'gap-4'} ${simpleTicket ? 'xl:grid-cols-[var(--lw)_minmax(0,1fr)_var(--rw)]' : 'xl:grid-cols-[minmax(0,1fr)_380px]'}`}
        style={simpleTicket ? ({ '--lw': `${paneWidths.left}px`, '--rw': `${paneWidths.right}px` } as React.CSSProperties) : undefined}
      >
        {simpleTicket && (
          <>
            <PaneHandle
              side="left"
              width={paneWidths.left}
              otherWidth={paneWidths.right}
              label={t('resizeLeft')}
              onResize={(left) => setPaneWidths((now) => ({ ...now, left }))}
              onCommit={(left) => savePaneWidths({ ...paneWidths, left })}
              onReset={() => savePaneWidths({ ...paneWidths, left: 320 })}
            />
            <PaneHandle
              side="right"
              width={paneWidths.right}
              otherWidth={paneWidths.left}
              label={t('resizeRight')}
              onResize={(right) => setPaneWidths((now) => ({ ...now, right }))}
              onCommit={(right) => savePaneWidths({ ...paneWidths, right })}
              onReset={() => savePaneWidths({ ...paneWidths, right: 380 })}
            />
          </>
        )}
        {/* A replay: statistics, open positions and closed positions at the chart's left, in that order. Below a wide screen they follow the rest. */}
        {simpleTicket && (
          <aside
            aria-label={t('historyPanes')}
            className={`order-3 ${flushPanes ? 'space-y-0 divide-y divide-border-subtle xl:border-r border-border-subtle' : 'space-y-4'} xl:order-none xl:sticky xl:top-[82px] xl:max-h-[calc(100dvh-98px)] xl:overflow-y-auto xl:overscroll-contain ${flushPanes ? '' : 'xl:pr-1 xl:[scrollbar-gutter:stable]'} xl:[scrollbar-width:thin]`}
          >
            {leftTop}
            {account && summary && openCard}
            {account && summary && pendingCard}
            {closedCard}
          </aside>
        )}
        <div className="order-1 min-w-0 xl:order-none">
          {sideTop && <div className="mb-3 xl:hidden">{sideTop}</div>}
          <ChartPanel
            candles={chart.candles}
            interval={chart.interval}
            candlesInterval={chart.loadedInterval}
            seriesKey={chart.loadedSymbolId}
            indexSource={indexSource}
            onIntervalChange={chart.setInterval}
            intervals={chartIntervals}
            initialSettings={chartSettings}
            signedIn
            store={chartStore}
            symbolName={symbolMap.get(selectedId)?.name}
            liveMarket={liveMarket}
            timeFormatter={timeFormatter}
            loading={chart.loading}
            priceLines={chartLines}
            onCreateAlert={onCreateAlert}
            positionAlerts={positionAlerts}
            priceAlertLabel={simpleTicket}
            onLineRemove={(line) => {
              const alertId = alertOfLine(line);
              if (alertId) onRemoveAlert?.(alertId);
              else if (line.id === 'draft-tp') setDraftRemove((previous) => ({ seq: (previous?.seq ?? 0) + 1 }));
              else if (simpleTicket && line.ownerId && line.id === `${line.ownerId}:tp`) void removeTakeProfit(line.ownerId);
            }}
            onLineAction={(line, key) => {
              const owner = line.ownerId;
              if (!owner || readOnly) return;
              if (key === 'close' && openPositions.some((p) => p.id === owner)) {
                setCloseRequest((previous) => ({ id: owner, seq: (previous?.seq ?? 0) + 1 }));
              } else if (key === 'cancel' && pendingOrders.some((o) => o.id === owner)) {
                setCancelling(owner);
              }
            }}
            selectedOwnerId={selectedOwner}
            onSelectOwner={(ownerId) =>
              // An alert line is not something the trade panel selects.
              setSelectedOwner(ownerId === DRAFT_OWNER || ownerId?.startsWith('alert:') ? null : ownerId)
            }
            onPriceClick={(price) =>
              setChartPick((previous) => ({ price, seq: (previous?.seq ?? 0) + 1 }))
            }
            onLineDrag={(line, price, spawned) => {
              const alertId = alertOfLine(line);
              if (alertId) {
                onMoveAlert?.(alertId, price);
                return;
              }
              if (line.ownerId === DRAFT_OWNER) {
                setDraftMove((previous) => ({ id: line.id, price, seq: (previous?.seq ?? 0) + 1 }));
                return;
              }
              if (readOnly) return;
              void dropLine(line, price, spawned);
            }}
            height={520}
            trades={account ? (drafting ? [] : chartTrades) : undefined}
            titleOverrides={simpleTicket ? undefined : entryTitles}
            tagLabels={simpleTicket ? positionTags : undefined}
            priceTag={drafting ? null : floatingTag}
            selectedTradeId={selectedTradeId}
            onTradeClick={(tradeId) => toggleTrade(tradeId, selectedId)}
            entries={account && !drafting ? chartEntries : undefined}
            pendingIdeas={account && !drafting ? pendingIdeas : undefined}
            overlay={
              missingStopLoss && !drafting && !readOnly && (
                <div
                  role="status"
                  className="rounded-inner border border-down/40 bg-down-soft px-3 py-1.5 text-[12px] text-down shadow-sm"
                >
                  <span className="font-semibold">{t('noStopLoss')}</span>{' '}
                  {t('onThis', { what: missingStopLoss })}{' '}
                  {missingStopLoss === 'position' ? t('dragToAdd') : t('shiftDragToAdd')}
                </div>
              )
            }
            header={chartHeader}
            showLayoutReset={showLayoutReset}
            fullscreenBar={controls ?? sideTop}
            tradesCheckbox={simpleTicket}
            toolbarsOpen={chartToolbars?.open}
            toolbarLayout={chartToolbars?.layout}
            pinnedTimeframes={chartToolbars?.pinned}
          />
          {!simpleTicket && equityPanel}
        </div>

        {/* On wide screens the panel sits beside the chart as its own scroll area,
            pinned under the sticky top bar (65px) and capped at the window's
            height, so working through it never scrolls the chart away. */}
        <aside
          aria-label={t('trade')}
          className={`order-2 ${flushPanes ? 'space-y-0 divide-y divide-border-subtle xl:border-l border-border-subtle' : 'space-y-4'} xl:order-none xl:sticky xl:top-[82px] xl:max-h-[calc(100dvh-98px)] xl:overflow-y-auto xl:overscroll-contain ${flushPanes ? '' : 'xl:pr-1 xl:[scrollbar-gutter:stable]'} xl:[scrollbar-width:thin]`}
        >
          {sideTop && <div className="hidden xl:block">{sideTop}</div>}
          {account && summary && backend ? (
            <>
              {!readOnly && simpleTicket && (
                <ReplayOrderCard
                  onSubmitOrder={backend.placeOrder}
                  symbolId={selectedId}
                  symbol={selectedSymbol}
                  marketPrice={marketPrice}
                  priceScale={priceScale}
                  dayReference={dayReference}
                  availableCash={summary.availableCash}
                  equity={summary.equity}
                  initialTradeSettings={tradeSettings}
                  onPreview={setDraftLines}
                  atr={latestAtr}
                  draftMove={draftMove}
                  draftRemove={draftRemove}
                  costs={costs}
                  onPickError={(text) => setToast({ tone: 'error', text })}
                  onAskingIdea={onAskingIdea}
                  onPlaced={(message) => {
                    setToast({ tone: 'ok', text: message });
                    backend.refresh();
                  }}
                />
              )}
              {!readOnly && !simpleTicket && (
                <OrderCard
                  onSubmitOrder={backend.placeOrder}
                  symbolId={selectedId}
                  symbol={selectedSymbol}
                  marketPrice={marketPrice}
                  availableCash={summary.availableCash}
                  equity={summary.equity}
                  initialTradeSettings={tradeSettings}
                  onPreview={setDraftLines}
                  chartPick={chartPick}
                  atr={latestAtr}
                  draftMove={draftMove}
                  onPickError={(text) => setToast({ tone: 'error', text })}
                  onPlaced={(message) => {
                    setToast({ tone: 'ok', text: message });
                    backend.refresh();
                  }}
                />
              )}
              {simpleTicket ? assetsCard : openCard}
              {/* A replay: the equity curve under the assets, then what a review adds. */}
              {simpleTicket && equityPanel}
              {belowAssets}
              {!simpleTicket && pendingCard}
              {!simpleTicket && closedCard}
              {!simpleTicket && assetsCard}
            </>
          ) : (
            noAccount
          )}
        </aside>
      </div>

      {toast && (
        <div
          key={`${toast.tone}:${toast.text}`}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          className={`toast-in fixed bottom-8 left-1/2 z-[60] flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2.5 rounded-inner px-5 py-3 text-[14px] font-semibold shadow-2xl ring-4 sm:max-w-lg ${
            toast.tone === 'ok'
              ? 'bg-up text-[#06140f] ring-up/25'
              : 'bg-down text-white ring-down/25'
          }`}
        >
          <span aria-hidden className="text-[18px] leading-none">
            {toast.tone === 'ok' ? '✓' : '⚠'}
          </span>
          {toast.text}
        </div>
      )}
    </div>
    </SingleSymbolProvider>
    </CurrencyProvider>
  );
}
