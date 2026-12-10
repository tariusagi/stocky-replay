'use client';

import { formatNotice } from '@/lib/notice';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from '@/lib/use-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Candle, type Interval, intervalToMs } from '@stocky/core';
import type { EquityLot, ReplayState, ReplayWindow } from '@stocky/db';
import { mergeWindow } from '@/lib/replay-window';
import { convertDrawings, realLevels, realOrderInput, realPrice, shownCandles, shownPrice, shownScale, shownState } from '@/lib/replay-price-scale';
import {
  type EngineResult,
  type ReplayEvent,
  advanceBar,
  barIsAmbiguous,
  marketOrderWaitsInside,
  cancelAllOrders,
  cancelOrder,
  closeAllPositions,
  closePosition,
  equityOf,
  modifyOrder,
  money,
  parseReplayState,
  placeOrder,
  setOrderIdea,
  setPositionIdea,
  serializeReplayState,
  settlementTime,
  addAlert,
  exitKind,
  moveAlert,
  removeAlert,
  formatElapsed,
  toNumber,
  tradeStats,
  tradingCalendar,
  updateProtection,
  vietnamDate,
} from '@stocky/db/pure';
import type { Money } from '@stocky/db/pure';
import type { Currency } from '@/lib/currency';
import type { SymbolRef } from '@stocky/core';
import { EditableSessionDescription, EditableSessionName } from './session-heading';
import type { ActionResult } from '@/lib/action-helpers';
import type { ChartSettings } from '@/lib/chart-settings';
import type { Drawing } from '@/lib/drawings';
import { directionClass, formatPrice } from '@/lib/format';
import { alertLines as toAlertLines } from '@/lib/alert-lines';
import type { PositionAlertApi } from '@/lib/position-alerts';
import type { TradingCosts } from '@stocky/db/pure';
import { type ReplayFillMode, type ReplaySymbolOption, formatReplayTime, intervalsFrom, replayHistoryBars } from '@/lib/replay';
import type { TradeSettings } from '@/lib/trade-settings';
import type { ToolbarLayout } from '@/lib/chart-toolbars';
import type { ChartStore } from '../chart-panel';
import { HIDDEN_SYMBOL_LABEL } from '@/lib/hidden-symbol';
import { HiddenSymbolProvider } from '@/lib/hidden-symbol-context';
import { ConfirmDialog } from '../confirm-dialog';
import type { EquityData } from '../trade/equity-panel';
import { type Toast, type TradeBackend, TradeWorkspace } from '../trade/trade-workspace';
import { ReplayEventDialog, type ReplayHit } from './replay-event-dialog';
import { closedTradeLines, triggeredStopLine } from '@/lib/replay-hit-lines';
import type { ChartPriceLine } from '../price-chart';
import { type ReplaySetupInitial, ReplaySetupDialog } from './replay-setup-dialog';
import { createReplaySession, finishReplaySession, resetReplaySession } from '@/app/trade/replay/actions';
import { ReplayStatsTable } from './trade-stats';
import { ReviewCommentCard } from './review-comment-card';
import type { ReviewComment } from '@/lib/review-comment';

/** Where the statistics panel's open or closed state is remembered, per browser. */
const STATS_OPEN_KEY = 'stocky:replay-stats-open';

export interface ReplaySessionProps {
  id: string;
  name: string;
  description: string;
  symbolId: string;
  initialBalance: string;
  startTime: number;
  cursorTime: number;
  initialInterval: Interval;
  hideDates: boolean;
  /** Reset is not offered. */
  disableReset: boolean;
  fillMode: ReplayFillMode;
  /** Its fee and sales tax, in %. */
  costs: TradingCosts;
  locked: boolean;
  /** The finest bars it plays on: 1m for crypto, 1h or 1d for Vietnamese stocks. */
  baseInterval: Interval;
}

interface ReplayViewProps {
  session: ReplaySessionProps;
  /** What a Clone opens the New session dialog with: this session's settings, as the sessions list copies them. */
  cloneInitial: ReplaySetupInitial;
  /** The symbols the Clone dialog offers. */
  cloneSymbols: ReplaySymbolOption[];
  /** The chart's toolbars as the account keeps them (open, layout, pinned timeframes); absent when it never set them. */
  chartToolbars?: { open?: boolean; layout?: ToolbarLayout; pinned?: Interval[] };
  /** The symbol was drawn at random and is hidden (N/A) until the session is finished. */
  hideSymbol?: boolean;
  symbol: SymbolRef | undefined;
  /** The symbol as the reset dialog lists it, with its archive range. */
  symbolOption: ReplaySymbolOption;
  /** The stored trading state, unparsed. */
  initialState: unknown;
  chartSettings: ChartSettings;
  drawings: Drawing[];
  /** The review's comment, when one was written. */
  reviewComment: ReviewComment | null;
  tradeSettings: TradeSettings;
  initialHistory: Candle[];
  initialAhead: ReplayWindow[];
  /** Dollars for crypto, dong for Vietnamese stocks. */
  currency: Currency;
  /** The trading days the session spans, which Vietnamese settlement (T+2) counts. */
  tradingDays: string[];
}

/** Bars fetched ahead at a time, and the low-water mark that fetches more. */
const AHEAD_BATCH = 300;
const AHEAD_LOW = 60;
const HISTORY_BARS = 500;
/** Bars per second a replay starts at, and the range of the speed slider. */
const DEFAULT_SPEED = 5;
const MIN_SPEED = 1;
const MAX_SPEED = 10;

/** While playing, progress is saved this often. */
const PLAY_SAVE_MS = 2_000;

const NUMBER = new Intl.NumberFormat('en-US');

/**
 * A bar replay session: the trading workspace on archived history, with the
 * replay's own controls above it. The clock only moves forward, a bar at a
 * time; the chart only ever holds bars up to it. Trading runs through the
 * replay engine in the browser and is saved to the session as it happens.
 */
export function ReplayView({
  session,
  cloneInitial,
  cloneSymbols,
  hideSymbol = false,
  chartToolbars,
  symbol,
  symbolOption,
  initialState,
  chartSettings,
  drawings,
  reviewComment,
  tradeSettings,
  initialHistory,
  initialAhead,
  currency,
  tradingDays,
}: ReplayViewProps) {
  const t = useTranslations('Replay');
  const alertTitle = t('alertLine');
  const trading = useTranslations('Trading');
  // While an order is being set up, Play and step wait for it: a press says so, and its Confirm flashes. Pause still works.
  const [ordering, setOrdering] = useState(false);
  const [orderNoticeOpen, setOrderNoticeOpen] = useState(false);
  function orderFirst(): void {
    setOrderNoticeOpen(true);
  }
  const fields = useTranslations('Fields');
  const locale = useLocale();
  const router = useRouter();
  const { id, symbolId, startTime, locked, fillMode, costs } = session;
  const hidden = session.hideDates && !locked;
  const base = hideSymbol ? HIDDEN_SYMBOL_LABEL : (symbol?.baseAsset ?? symbolOption.label.split('/')[0] ?? symbolId);

  const [state, setState] = useState<ReplayState>(() =>
    parseReplayState(initialState, session.initialBalance),
  );
  const stateRef = useRef(state);
  // The prices the screen shows: the session's own scale while it hides them, 1 once it is finished (a review shows the real ones).
  // Trading and money are always in the real prices; only what is drawn, typed or dragged goes through this scale.
  const scale = shownScale(state.priceScale, locked);
  const shown = useMemo(() => shownState(state, scale), [state, scale]);
  const [cursor, setCursor] = useState(session.cursorTime);
  const cursorRef = useRef(session.cursorTime);
  const [interval, setIntervalState] = useState<Interval>(chartSettings.interval);
  const intervalRef = useRef(chartSettings.interval);
  const [loadedInterval, setLoadedInterval] = useState<Interval>(chartSettings.interval);
  const [candles, setCandles] = useState<Candle[]>(initialHistory);
  const candlesRef = useRef(initialHistory);
  const [loading, setLoading] = useState(false);
  const ahead = useRef<ReplayWindow[]>(initialAhead);
  const [ended, setEnded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(DEFAULT_SPEED);
  const [notice, setNotice] = useState<(Toast & { seq: number }) | null>(null);
  // What the replay has just reached (a fill, a stop, a target): told in a pop-up, the lines shown solid, the replay waiting.
  const [hits, setHits] = useState<ReplayHit[] | null>(null);
  const [hitLines, setHitLines] = useState<ChartPriceLine[]>([]);
  const hitsOpen = useRef(false);
  // The order ticket's idea pop-up is open: the replay waits.
  const ideaOpen = useRef(false);
  const [resetting, setResetting] = useState(false);
  const [cloning, setCloning] = useState(false);
  const sessionsT = useTranslations('ReplaySessions');
  const [finishing, setFinishing] = useState(false);
  const formatTimeRef = useRef<(time: number) => string>((time) => formatReplayTime(time));

  const notify = useCallback((tone: Toast['tone'], text: string) => {
    setNotice((previous) => ({ tone, text, seq: (previous?.seq ?? 0) + 1 }));
  }, []);

  const shownCandlesList = useMemo(() => shownCandles(candles, scale), [candles, scale]);
  const lastClose = candles.at(-1)?.close;
  const shownLast = lastClose === undefined ? undefined : shownPrice(lastClose, scale);

  // ---- saving ----
  //
  // Everything goes through one serial queue, so saves land in order and a
  // step never interleaves with a timeframe switch.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(task, task);
    queue.current = run.catch(() => undefined);
    return run;
  }, []);

  // Set once a Reset or Finish is under way: this screen's state is about to
  // be replaced, and saving it (e.g. as it unmounts) would undo that.
  const retired = useRef(false);
  const save = useCallback(
    (extra: { chart?: ChartSettings; drawings?: Drawing[] } = {}, keepalive = false) => {
      if (locked || retired.current) return Promise.resolve();
      const current = stateRef.current;
      const at = candlesRef.current.at(-1)?.close;
      const body = JSON.stringify({
        cursorTime: cursorRef.current,
        state: serializeReplayState(current),
        equity: at === undefined ? current.cash : equityOf(current, money(at)),
        realizedPnl: current.realizedPnl,
        ...extra,
      });
      return fetch(`/api/replay/${id}/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        keepalive: keepalive && body.length < 60_000,
      })
        .then((response) => {
          if (!response.ok) console.warn('[replay] not saved:', response.status);
        })
        .catch((error: unknown) => console.warn('[replay] not saved:', error));
    },
    [id, locked],
  );

  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saveSoon = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void save(), 250);
  }, [save]);

  // Leaving the page (closing the tab, navigating away) saves what is there.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') void save({}, true);
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      void save();
    };
  }, [save]);

  const commit = useCallback((next: ReplayState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  // ---- bars ----

  const fetchBars = useCallback(
    async (iv: Interval, at: number, history: number, aheadCount: number) => {
      const response = await fetch(
        `/api/replay/${id}/bars?interval=${iv}&cursor=${at}&history=${history}&ahead=${aheadCount}`,
        { cache: 'no-store' },
      );
      if (!response.ok) throw new Error(`Bars ${response.status}`);
      return (await response.json()) as { history: Candle[]; ahead: ReplayWindow[] };
    },
    [id],
  );

  const refilling = useRef<Promise<void> | null>(null);
  const refill = useCallback(() => {
    if (refilling.current) return refilling.current;
    const iv = intervalRef.current;
    const from = ahead.current.at(-1)?.end ?? cursorRef.current;
    refilling.current = fetchBars(iv, from, 0, AHEAD_BATCH)
      .then((data) => {
        // A timeframe switch meanwhile replaced the queue; these are stale.
        if (intervalRef.current !== iv) return;
        const last = ahead.current.at(-1)?.end ?? cursorRef.current;
        ahead.current.push(...data.ahead.filter((w) => w.time >= last || w.end > last));
      })
      .catch((error: unknown) => console.warn('[replay] bars:', error))
      .finally(() => {
        refilling.current = null;
      });
    return refilling.current;
  }, [fetchBars]);

  const calendar = useMemo(() => tradingCalendar(tradingDays), [tradingDays]);

  /**
   * The day's reference price, for the price band: the last trading day's
   * close, from the chart's own bars. None on a weekly or monthly chart, or for crypto.
   */
  const reference = useCallback((): Money | null => {
    if (currency !== 'VND' || intervalRef.current === '1w' || intervalRef.current === '1M') return null;
    const today = vietnamDate(cursorRef.current);
    const previous = [...candlesRef.current].reverse().find((c) => vietnamDate(c.time) < today);
    return previous ? money(previous.close) : null;
  }, [currency]);

  const market = useCallback(
    () => ({
      sessionId: id,
      symbolId,
      label: base,
      price: money(candlesRef.current.at(-1)?.close ?? 0),
      time: cursorRef.current,
      currency,
      calendar,
      reference: reference(),
      formatTime: formatTimeRef.current,
      costs,
      marketAtNextOpen: true,
    }),
    [id, symbolId, base, currency, calendar, reference, costs],
  );

  const dayReferenceMoney = reference();
  const dayReferenceNow = dayReferenceMoney === null ? null : Number(dayReferenceMoney);

  // A session on bars finer than a day: a market order waits for the first bar of the next day (see `ReplayMarket.dayKey`). The day is the
  // market's own: Vietnam's (UTC+7) for dong, UTC for the rest.
  const dayKey = useMemo(() => {
    if (intervalToMs(session.baseInterval) >= 86_400_000) return undefined;
    const offset = currency === 'VND' ? 7 * 3_600_000 : 0;
    return (time: number) => Math.floor((time + offset) / 86_400_000);
  }, [session.baseInterval, currency]);

  /** Plays the next bar: settles it, draws it, moves the clock. False at the end. */
  const stepOnce = useCallback(async (): Promise<boolean> => {
    let window = ahead.current.shift();
    if (!window) {
      await refill();
      window = ahead.current.shift();
    }
    if (!window) {
      setEnded(true);
      setPlaying(false);
      notify('ok', t('endOfArchive'));
      return false;
    }

    const from = cursorRef.current;
    const piece = { time: from, open: window.open, high: window.high, low: window.low, close: window.close };
    let next = stateRef.current;
    const events: ReplayEvent[] = [];
    const ctx = { sessionId: id, label: base, currency, calendar, costs, dayKey };
    // A bar that passes over the day a market order waits out is played by its finer bars too, to find the next day's first one.
    if ((fillMode === 'MINUTE' && barIsAmbiguous(next, piece)) || marketOrderWaitsInside(next, piece, dayKey)) {
      // Which level came first is in the minutes: play them one by one.
      const response = await fetch(`/api/replay/${id}/minutes?from=${from}&to=${window.end}`, { cache: 'no-store' });
      const minutes = response.ok ? ((await response.json()) as { minutes: Candle[] }).minutes : [];
      for (const minute of minutes.length > 0 ? minutes : [piece]) {
        const result = advanceBar(next, { ...minute, time: Math.max(minute.time, from) }, ctx);
        next = result.state;
        events.push(...result.events);
      }
    } else {
      const result = advanceBar(next, piece, ctx);
      next = result.state;
      events.push(...result.events);
    }

    const drawn = mergeWindow(candlesRef.current, window);
    candlesRef.current = drawn;
    setCandles(drawn);
    cursorRef.current = window.end;
    setCursor(window.end);
    if (next !== stateRef.current) {
      commit(next);
      saveSoon();
    }
    if (events.length > 0) {
      hitsOpen.current = true;
      setPlaying(false);
      setHits(
        events.map((event, index) => ({
          key: `${event.kind}:${event.positionId ?? event.orderId ?? index}:${index}`,
          heading: event.kind === 'close' ? (event.reason === 'TAKE_PROFIT' || event.reason === 'LIQUIDATION' ? event.reason : 'STOP_LOSS') : event.kind,
          message: formatNotice(trading, fields, event.notice),
          tone: event.kind === 'reject' || (event.pnl ?? 0) < 0 ? 'error' : 'ok',
        })),
      );
      // The levels that were hit stay on the chart, solid, until the notice is dismissed.
      const shownNext = shownState(next, scale);
      setHitLines(
        events.flatMap((event) => {
          if (event.kind === 'alert') {
            return event.price === undefined ? [] : [{ id: `hit:alert:${event.alertId}`, price: shownPrice(event.price, scale), title: alertTitle, tone: 'alert' as const, style: 'solid' as const }];
          }
          if (event.kind === 'close') {
            const closed = shownNext.closed.find((position) => position.id === event.positionId);
            return closed ? closedTradeLines(closed) : [];
          }
          const order = event.kind === 'trigger' ? shownNext.orders.find((o) => o.id === event.orderId) : undefined;
          return order ? triggeredStopLine(order) : [];
        }),
      );
    }
    if (ahead.current.length < AHEAD_LOW) void refill();
    return true;
  }, [refill, id, base, fillMode, commit, saveSoon, notify, currency, calendar, costs, alertTitle, scale, dayKey]);

  // ---- price alerts: orange lines the reader sets from the chart's menu and drags; the replay stops when a bar touches one ----
  const replayAlertLines = useMemo(
    () => toAlertLines(shown.alerts.map((alert) => ({ id: alert.id, price: Number(alert.price) })), alertTitle, t('alertRemove'), 'alert'),
    [shown.alerts, alertTitle, t],
  );
  // A price drawn or typed on the screen is in the shown prices: the alert is kept in the real ones.
  const createAlert = useCallback(
    (price: number) => {
      const added = addAlert(stateRef.current, realPrice(price, scale));
      if (!added) return;
      commit(added.state);
      saveSoon();
    },
    [commit, saveSoon, scale],
  );
  // The long and short positions drawn on the chart keep an alert each at their stop loss, entry and target, as these same alerts.
  const positionAlerts = useMemo<PositionAlertApi | undefined>(
    () =>
      locked
        ? undefined
        : {
            create: (price) => {
              const added = addAlert(stateRef.current, realPrice(price, scale));
              if (!added) return null;
              commit(added.state);
              saveSoon();
              return added.id;
            },
            move: (alertId, price) => {
              const next = moveAlert(stateRef.current, alertId, realPrice(price, scale));
              if (!next) return;
              commit(next);
              saveSoon();
            },
            remove: (alertId) => {
              commit(removeAlert(stateRef.current, alertId));
              saveSoon();
            },
          },
    [locked, commit, saveSoon, scale],
  );
  const moveAlertTo = useCallback(
    (alertId: string, price: number) => {
      const next = moveAlert(stateRef.current, alertId, realPrice(price, scale));
      if (!next) return;
      commit(next);
      saveSoon();
    },
    [commit, saveSoon, scale],
  );
  const removeAlertById = useCallback(
    (alertId: string) => {
      commit(removeAlert(stateRef.current, alertId));
      saveSoon();
    },
    [commit, saveSoon],
  );

  const stepping = useRef(false);
  const step = useCallback(() => {
    if (locked || stepping.current || hitsOpen.current || ideaOpen.current) return;
    stepping.current = true;
    void enqueue(stepOnce).finally(() => {
      stepping.current = false;
    });
  }, [locked, enqueue, stepOnce]);

  // ---- playing ----

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(step, 1000 / speed);
    return () => clearInterval(timer);
  }, [playing, speed, step]);

  // Saved every couple of seconds while playing, and as soon as it stops.
  useEffect(() => {
    if (!playing) {
      void save();
      return;
    }
    const timer = setInterval(() => void save(), PLAY_SAVE_MS);
    return () => clearInterval(timer);
  }, [playing, save]);

  // → steps one bar, unless typing somewhere.
  useEffect(() => {
    if (locked) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowRight' || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      event.preventDefault();
      if (ordering) {
        setOrderNoticeOpen(true);
        return;
      }
      // While playing, the key stops the replay (and steps once from there).
      if (playing) setPlaying(false);
      step();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [locked, ordering, playing, step]);

  // Space and Enter play or pause, ↑ and ↓ change the speed, unless typing somewhere.
  useEffect(() => {
    if (locked) return;
    const typing = (event: KeyboardEvent): boolean => {
      const target = event.target as HTMLElement | null;
      return !!target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || typing(event)) return;
      if (event.key === 'Enter') {
        // Enter belongs to a focused button or link, and to a dialog (it confirms there).
        const target = event.target as HTMLElement | null;
        if (target?.closest('button, a, [role="dialog"], [role="menu"], [role="listbox"]')) return;
        event.preventDefault();
        if (event.repeat || ended) return;
        if (ordering && !playing) orderFirst();
        else setPlaying((p) => !p);
      } else if (event.key === ' ') {
        // A focused button would click on key release too.
        event.preventDefault();
        if (event.repeat || ended) return;
        if (ordering && !playing) orderFirst();
        else setPlaying((p) => !p);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        const delta = event.key === 'ArrowUp' ? 1 : -1;
        setSpeed((v) => Math.min(MAX_SPEED, Math.max(MIN_SPEED, v + delta)));
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === ' ' && !typing(event)) event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  });

  // ---- timeframe ----

  const changeInterval = useCallback(
    (next: Interval) => {
      if (next === intervalRef.current) return;
      intervalRef.current = next;
      setIntervalState(next);
      setLoading(true);
      void enqueue(async () => {
        try {
          const data = await fetchBars(next, cursorRef.current, replayHistoryBars(HISTORY_BARS, cursorRef.current, startTime, next), AHEAD_BATCH);
          if (intervalRef.current !== next) return;
          ahead.current = data.ahead;
          candlesRef.current = data.history;
          setCandles(data.history);
          setLoadedInterval(next);
          setEnded(false);
        } catch (error) {
          console.warn('[replay] bars:', error);
          notify('error', t('timeframeFailed'));
        } finally {
          setLoading(false);
        }
      });
    },
    [enqueue, fetchBars, notify],
  );

  // ---- trading ----

  const apply = useCallback(
    (result: EngineResult): ActionResult => {
      if (!result.ok) return { ok: false, error: formatNotice(trading, fields, result.notice) };
      commit(result.state);
      saveSoon();
      const message = formatNotice(trading, fields, result.notice);
      // Values moved onto the exchange's rules: say which, and to what.
      const moved = (result.adjustments ?? []).map((a) =>
        a.field === 'quantity'
          ? `${fields(a.field)} ${Number(a.from).toLocaleString('en-US')} → ${Number(a.to).toLocaleString('en-US')}`
          : `${fields(a.field)} ${formatPrice(shownPrice(Number(a.from), scale), currency)} → ${formatPrice(shownPrice(Number(a.to), scale), currency)}`,
      );
      return {
        ok: true,
        message: moved.length > 0 ? `${message} ${trading('adjusted', { changes: moved.join(', ') })}` : message,
      };
    },
    [commit, saveSoon, trading, fields, currency, scale],
  );

  const backend = useMemo<TradeBackend>(
    () => ({
      placeOrder: async (input) => apply(placeOrder(stateRef.current, market(), realOrderInput(input, scale))),
      cancelOrder: async (orderId) => apply(cancelOrder(stateRef.current, orderId)),
      cancelAllOrders: async () => apply(cancelAllOrders(stateRef.current)),
      closePosition: async (positionId, quantity) =>
        apply(closePosition(stateRef.current, market(), positionId, quantity)),
      closeAllPositions: async () => apply(closeAllPositions(stateRef.current, market())),
      updateProtection: async (positionId, levels) =>
        apply(updateProtection(stateRef.current, market(), positionId, realLevels(levels, scale))),
      modifyOrder: async (orderId, changes) => apply(modifyOrder(stateRef.current, market(), orderId, realLevels(changes, scale))),
      updateIdea: async (positionId, idea) => {
        const next = locked ? null : setPositionIdea(stateRef.current, positionId, idea);
        if (!next) return { ok: false, error: t('ideaPositionGone') };
        commit(next);
        saveSoon();
        return { ok: true, message: t('ideaSaved') };
      },
      updateOrderIdea: async (orderId, idea) => {
        const next = locked ? null : setOrderIdea(stateRef.current, orderId, idea);
        if (!next) return { ok: false, error: t('ideaOrderGone') };
        commit(next);
        saveSoon();
        return { ok: true, message: t('ideaSaved') };
      },
      refresh: () => {},
    }),
    [apply, market, commit, saveSoon, t, locked, scale],
  );

  // The drawings a review opens with: the session's own, which it cannot change.
  const frozenIds = useMemo(() => new Set(drawings.map((drawing) => drawing.id)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const chartStore = useMemo<ChartStore>(
    () => ({
      // One market per session: the same drawings whatever the key. Stored in the real prices, drawn in the shown ones.
      drawingsFor: () => convertDrawings(drawings, scale, 'shown'),
      saveSettings: (settings) => void save({ chart: settings }),
      saveDrawings: (list) => {
        if (!locked) return void save({ drawings: convertDrawings(list, scale, 'real') });
        // A review keeps its own drawings as they were: only what was added since is sent, with which ones are the originals.
        const added = list.filter((drawing) => !frozenIds.has(drawing.id));
        void fetch(`/api/replay/${id}/save`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ drawings: added, frozenIds: [...frozenIds] }),
        }).catch((error: unknown) => console.warn('[replay] drawings not saved:', error));
      },
      // Kept in the session's own row, so they are there again on the next visit.
      keeps: true,
      // A finished session is a review: the drawings it had stay as they were, and only new ones can be added.
      frozenIds: locked ? frozenIds : undefined,
    }),
    // The session's drawings are read once, when the chart first loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [save, locked, frozenIds, scale],
  );

  // ---- hidden dates: bar numbers counted from the start ----

  const barNumber = useCallback(
    (time: number, iv: Interval) => Math.round((time - startTime) / intervalToMs(iv)),
    [startTime],
  );
  const timeFormatter = useMemo(
    () => (hidden ? (time: number) => `Bar ${NUMBER.format(barNumber(time, loadedInterval))}` : undefined),
    [hidden, barNumber, loadedInterval],
  );
  const formatTime = useCallback(
    (time: number) => (hidden ? `Bar ${NUMBER.format(barNumber(time, loadedInterval))}` : formatReplayTime(time)),
    [hidden, barNumber, loadedInterval],
  );
  formatTimeRef.current = formatTime;

  // Positions whose shares are still settling on the replay clock (Vietnamese T+2).
  const sellableAt = useMemo(() => {
    const due: Record<string, number> = {};
    for (const position of state.positions) {
      const at = settlementTime(calendar, position.symbolId, new Date(position.openedAt).getTime());
      if (at > cursor) due[position.id] = at;
    }
    return due;
  }, [state.positions, calendar, cursor]);

  // ---- equity curve, rebuilt as trades change and every so often as it plays ----

  const lots = useMemo<EquityLot[]>(
    () =>
      [...state.positions, ...state.closed].map((p) => ({
        symbolId: p.symbolId,
        side: p.side,
        quantity: toNumber(p.quantity),
        entryPrice: toNumber(p.entryPrice),
        openedAt: new Date(p.openedAt).getTime(),
        closedAt: p.closedAt ? new Date(p.closedAt).getTime() : null,
        realizedPnl: p.realizedPnl === null ? null : toNumber(p.realizedPnl),
      })),
    [state.positions, state.closed],
  );
  const exposureLots = useMemo(
    () =>
      [...state.positions, ...state.closed].map((p) => ({
        symbolId: p.symbolId,
        quantity: toNumber(p.quantity),
        entryPrice: toNumber(p.entryPrice),
        margin: toNumber(p.margin),
        openedAt: new Date(p.openedAt).getTime(),
        closedAt: p.closedAt ? new Date(p.closedAt).getTime() : null,
        realizedPnl: p.realizedPnl === null ? null : toNumber(p.realizedPnl),
      })),
    [state.positions, state.closed],
  );
  const lotsRef = useRef(lots);
  lotsRef.current = lots;
  const equity = useMemo(
    () => ({
      load: (): Promise<EquityData> =>
        fetch(`/api/replay/${id}/equity`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ cursor: cursorRef.current, lots: lotsRef.current }),
        }).then((response) =>
          response.ok ? (response.json() as Promise<EquityData>) : Promise.reject(new Error('Equity unavailable')),
        ),
      historyKey: `${lots.map((l) => `${l.openedAt}:${l.quantity}:${l.closedAt}`).join('|')}#${Math.floor(
        (cursor - startTime) / (intervalToMs(loadedInterval) * 25),
      )}`,
    }),
    [id, lots, cursor, startTime, loadedInterval],
  );

  const prices = useMemo(() => new Map(shownLast === undefined ? [] : [[symbolId, money(shownLast)]]), [shownLast, symbolId]);
  const symbolMap = useMemo(() => new Map(symbol ? [[symbolId, symbol]] : []), [symbol, symbolId]);

  const clock = hidden
    ? formatElapsed(cursor - startTime)
    : formatReplayTime(cursor);

  // ---- statistics over the closed trades, collapsible ----

  // The deepest fall of equity with the open positions marked at the market, which the closed trades alone do not show. Worked out on the
  // server, again whenever the equity curve's own key moves.
  const [floating, setFloating] = useState<{ maxDrawdown: number; maxDrawdownPercent: number } | null>(null);
  const floatingKey = equity.historyKey;
  useEffect(() => {
    let current = true;
    fetch(`/api/replay/${id}/drawdown`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ cursor: cursorRef.current, lots: lotsRef.current }),
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (current && data) setFloating(data as { maxDrawdown: number; maxDrawdownPercent: number });
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [id, floatingKey]);

  const stats = useMemo(
    () =>
      tradeStats(
        state.closed.map((p) => ({
          realizedPnl: toNumber(p.realizedPnl ?? '0'),
          openedAt: new Date(p.openedAt).getTime(),
          closedAt: new Date(p.closedAt ?? p.openedAt).getTime(),
          exitReason: exitKind(p),
          orderType: p.orderType,
          partial: p.partial,
          positionKey: `${p.symbolId}:${p.orderId ?? ''}:${new Date(p.openedAt).getTime()}:${p.entryPrice}`,
        })),
        Number(session.initialBalance),
      ),
    [state.closed, session.initialBalance],
  );
  const [statsOpen, setStatsOpen] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem(STATS_OPEN_KEY) === '0') setStatsOpen(false);
    } catch {
      // Storage blocked: start open.
    }
  }, []);
  const toggleStats = () =>
    setStatsOpen((open) => {
      try {
        localStorage.setItem(STATS_OPEN_KEY, open ? '0' : '1');
      } catch {
        // Storage blocked: the choice lasts until the page is left.
      }
      return !open;
    });

  const statsPanel = (
    <section className="rounded-card border border-border-subtle bg-surface">
      <button
        type="button"
        onClick={toggleStats}
        aria-expanded={statsOpen}
        className="flex w-full items-center gap-3 px-4 py-2.5 text-left"
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          aria-hidden="true"
          className={`shrink-0 text-text-muted transition-transform ${statsOpen ? 'rotate-90' : ''}`}
        >
          <path d="M9 6l6 6-6 6" />
        </svg>
        <span className="text-[14px] font-semibold">{t('statistics')}</span>
        {!statsOpen && stats.trades > 0 && (
          <span className="tabular truncate text-[12px] text-text-muted">
            {t('statsSummary', {
              trades: stats.trades,
              winRate: ((stats.winRate ?? 0) * 100).toFixed(1),
              profitFactor:
                stats.profitFactor === null
                  ? '—'
                  : Number.isFinite(stats.profitFactor)
                    ? stats.profitFactor.toFixed(2)
                    : '∞',
            })}
          </span>
        )}
      </button>
      {statsOpen && (
        <div className="border-t border-border-subtle px-4 py-3">
          <ReplayStatsTable stats={stats} floating={floating} lots={exposureLots} initialBalance={Number(session.initialBalance)} elapsedMs={cursor - startTime} />
        </div>
      )}
    </section>
  );

  const controls = (
    <div className="flex flex-wrap items-center justify-center gap-3 rounded-card border border-border-subtle bg-surface px-4 py-3">
      {locked ? (
        <span className="flex items-center gap-2 text-[13px] text-text-muted">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 018 0v4" />
          </svg>
          {t('finishedNote', {
            start: formatReplayTime(startTime, locale),
            end: formatReplayTime(cursor, locale),
          })}
        </span>
      ) : (
        <>
          <button
            type="button"
            onClick={() => (ordering && !playing ? orderFirst() : setPlaying((p) => !p))}
            disabled={ended}
            aria-label={playing ? t('pause') : t('play')}
            title={playing ? t('pause') : t('play')}
            className={`flex h-9 w-10 items-center justify-center rounded-inner bg-primary text-primary-fg hover:bg-primary-hover disabled:opacity-50 ${ordering && !playing ? 'opacity-50' : ''}`}
          >
            {playing ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M7 4l13 8-13 8z" />
              </svg>
            )}
          </button>
          <button
            type="button"
            onClick={ordering ? orderFirst : step}
            disabled={ended || (playing && !ordering)}
            aria-label={t('nextBar')}
            title={t('nextBarHint')}
            className={`flex h-9 w-10 items-center justify-center rounded-inner border border-border-subtle text-text-muted hover:border-border-strong hover:text-text disabled:opacity-50 ${ordering ? 'opacity-50' : ''}`}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M5 4l11 8-11 8z" />
              <rect x="17" y="4" width="3" height="16" rx="1" />
            </svg>
          </button>
          <label className="flex items-center gap-2 text-[12px] text-text-muted">
            {t('speed')}
            <input
              type="range"
              min={MIN_SPEED}
              max={MAX_SPEED}
              step={1}
              value={speed}
              onChange={(event) => setSpeed(Number(event.target.value))}
              className="w-28 accent-[var(--primary)]"
              aria-label={t('speedLabel')}
            />
            <span className="tabular w-16 font-medium text-text">
              {t('speedValue', { speed })}
            </span>
          </label>
          <span className="tabular text-[13px] text-text-muted">
            {hidden ? t('replayed') : t('replayTime')}{' '}
            <span className="font-semibold text-text">{clock}</span>
            {ended && <span className="ml-2 text-text-subtle">{t('archiveEnd')}</span>}
          </span>
          <span className="ml-auto flex gap-2">
            {!session.disableReset && (
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setResetting(true);
                }}
                className="rounded-inner border border-border-subtle px-3 py-2 text-[13px] text-text-muted hover:border-border-strong hover:text-text"
              >
                {t('reset')}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPlaying(false);
                setFinishing(true);
              }}
              className="rounded-inner border border-border-subtle px-3 py-2 text-[13px] text-text-muted hover:border-border-strong hover:text-text"
            >
              {t('finish')}
            </button>
          </span>
        </>
      )}
    </div>
  );

  // The session's own pane at the top of the chart's left side: name (with Exit beside it), settings, capital and description.
  const sessionPane = (
    <section className="rounded-card border border-border-subtle bg-surface px-4 py-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <EditableSessionName id={id} name={session.name} editable={!locked} className="text-[18px] font-semibold tracking-tight" />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setCloning(true);
            }}
            className="rounded-md border border-border-subtle px-3 py-1 text-[12px] font-medium text-text-muted hover:border-border-strong hover:text-text"
          >
            {sessionsT('clone')}
          </button>
          <Link
            href="/"
            className="rounded-md border border-primary/40 px-3 py-1 text-[12px] font-medium text-primary hover:bg-primary-soft"
          >
            {t('exit')}
          </Link>
        </div>
      </div>
      <p className="mt-0.5 text-[12px] text-text-muted">
        {t('subtitle', {
          symbol: symbolOption.label,
          hidden: String(hidden),
          start: formatReplayTime(startTime, locale),
          minute: String(fillMode === 'MINUTE'),
        })}
      </p>
      <p className="tabular mt-0.5 text-[12px] text-text-muted">
        {t('initialCapital', { amount: formatPrice(Number(session.initialBalance), currency) })}
      </p>
      <EditableSessionDescription id={id} description={session.description} editable={!locked} />
    </section>
  );

  return (
    <HiddenSymbolProvider value={hideSymbol}>
      <TradeWorkspace
        title={null}
        subtitle={null}
        showLayoutReset={false}
        showSummary={false}
        flushPanes
        onDraftingChange={setOrdering}
        sideTop={controls}
        leftTop={<div className="space-y-0 divide-y divide-border-subtle">{sessionPane}{statsPanel}</div>}
        costs={costs}
        dayReference={dayReferenceNow}
        onCreateAlert={locked ? undefined : createAlert}
        positionAlerts={positionAlerts}
        alertLines={replayAlertLines}
        onMoveAlert={locked ? undefined : moveAlertTo}
        onRemoveAlert={locked ? undefined : removeAlertById}
        indexSource={{ url: `/api/replay/${id}/index`, cutoff: cursor, scale }}
        hidePendingOrders={locked}
        exportClosed={locked}
        belowAssets={
          locked ? (
            <ReviewCommentCard
              comment={reviewComment}
              onSave={(comment) =>
                fetch(`/api/replay/${id}/save`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ comment }),
                }).then((response) => response.ok, () => false)
              }
            />
          ) : undefined
        }
        onAskingIdea={(open) => {
          ideaOpen.current = open;
          if (open) setPlaying(false);
        }}
        chartToolbars={chartToolbars}
        chartHeader={null}
        selectedId={symbolId}
        onSelectSymbol={() => {}}
        symbolMap={symbolMap}
        chart={{
          candles: shownCandlesList,
          interval,
          loadedInterval,
          loadedSymbolId: symbolId,
          setInterval: changeInterval,
          loading,
        }}
        chartSettings={chartSettings}
        chartStore={chartStore}
        timeFormatter={timeFormatter}
        liveMarket={false}
        formatTime={formatTime}
        tradeSettings={tradeSettings}
        account={{ initialBalance: session.initialBalance, cash: state.cash, realizedPnl: state.realizedPnl }}
        openPositions={shown.positions}
        closedPositions={shown.closed}
        orders={shown.orders}
        prices={prices}
        marketPrice={shownLast}
        priceScale={scale}
        backend={backend}
        readOnly={locked}
        equity={equity}
        notice={notice}
        currency={currency}
        sellableAt={sellableAt}
        clock={cursor}
        chartIntervals={intervalsFrom(session.baseInterval)}
        simpleTicket
        stopFloors={shown.stopFloors}
        ghostLines={hitLines}
        equityStatistics={
          <>
            <p className="truncate text-[15px] font-semibold tracking-tight">{session.name}</p>
            <p className="tabular mb-2 text-[12px] text-text-muted">{t('initialCapital', { amount: formatPrice(Number(session.initialBalance), currency) })}</p>
            <ReplayStatsTable stats={stats} floating={floating} lots={exposureLots} initialBalance={Number(session.initialBalance)} elapsedMs={cursor - startTime} />
          </>
        }
      />

      <ReplayEventDialog
        hits={hits}
        onClose={() => {
          hitsOpen.current = false;
          setHits(null);
          setHitLines([]);
        }}
      />

      {cloning && (
        <ReplaySetupDialog
          open
          mode="create"
          symbols={cloneSymbols}
          initial={cloneInitial}
          onClose={() => setCloning(false)}
          onSubmit={async (values) => {
            // The session's progress is saved as the page is left (on unmount), so the copy is made from what is there.
            const result = await createReplaySession(values);
            if (!result.ok) return result.error;
            setCloning(false);
            router.push(`/session/?id=${result.id}`);
            return null;
          }}
        />
      )}

      {resetting && (
        <ReplaySetupDialog
          open
          mode="reset"
          symbols={[symbolOption]}
          symbolId={symbolId}
          initialInterval={session.initialInterval}
          initialBalance={session.initialBalance.replace(/\.0+$/, '')}
          redrawSymbol={hideSymbol}
          onClose={() => setResetting(false)}
          onSubmit={async ({ setup, excludeSymbols, excludeReplayed, exchanges, minAverageVolume }) => {
            clearTimeout(saveTimer.current);
            retired.current = true;
            const result = await resetReplaySession(id, setup, { excludeSymbols, excludeReplayed, exchanges, minAverageVolume });
            if (!result.ok) {
              retired.current = false;
              return result.error;
            }
            setResetting(false);
            // A new symbol was drawn: the page is loaded again from the start, so nothing of the old one is left in it.
            if (hideSymbol) window.location.reload();
            else router.refresh();
            return null;
          }}
        />
      )}

      <ConfirmDialog
        open={finishing}
        title={t('finishTitle')}
        confirmLabel={t('finishConfirm')}
        tone="primary"
        onCancel={() => setFinishing(false)}
        onConfirm={() => {
          setFinishing(false);
          clearTimeout(saveTimer.current);
          void enqueue(() => save()).then(async () => {
            retired.current = true;
            const result = await finishReplaySession(id);
            if (!result.ok) {
              retired.current = false;
              notify('error', result.error);
              return;
            }
            router.refresh();
          });
        }}
      >
        {t('finishBody')}
      </ConfirmDialog>
      <ConfirmDialog
        open={orderNoticeOpen}
        title={t('orderFirstTitle')}
        confirmLabel={t('orderFirstOk')}
        tone="primary"
        hideCancel
        onConfirm={() => setOrderNoticeOpen(false)}
        onCancel={() => setOrderNoticeOpen(false)}
      >
        {t('orderFirst')}
      </ConfirmDialog>
    </HiddenSymbolProvider>
  );
}
