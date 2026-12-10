'use client';

import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { parseReplayState, vietnamDate } from '@stocky/db/pure';
import { type ComponentProps } from 'react';
import { ReplayView } from '@/components/replay/replay-view';
import type { ReplaySetupInitial } from '@/components/replay/replay-setup-dialog';
import { DEFAULT_CHART_SETTINGS, sanitizeChartSettings } from '@/lib/chart-settings';
import { cloneName } from '@/lib/replay-clone';
import { sanitizeDrawings } from '@/lib/drawings';
import { displayTicker, priceCurrency } from '@/lib/format';
import { HIDDEN_SYMBOL_LABEL } from '@/lib/hidden-symbol';
import { type IndicatorSetting, defaultParams } from '@/lib/indicators';
import { type ReplaySymbolOption, intervalsFrom, replayHistoryBars } from '@/lib/replay';
import { replaySymbolOptions } from '@/lib/replay-symbol-options';
import { sanitizeComment } from '@/lib/review-comment';
import { sanitizeTradeSettings } from '@/lib/trade-settings';
import { ReloadContext } from '@/lib/use-router';
import { loadChartToolbars } from '@/local/chart-toolbars';
import { loadIndex, loadTradingDays } from '@/local/pack';
import { replayRepository } from '@/local/repository';
import { readSetting } from '@/local/settings';

type ViewProps = ComponentProps<typeof ReplayView>;

const HISTORY_BARS = 500;
const AHEAD_BARS = 300;

/**
 * What a new session's chart starts with, besides the volume every chart has: EMA 20 (1px, green), EMA 50 (2px, blue) and EMA 200 (3px,
 * orange) on the price, the strong bar, and the RSI and VN-Index panes.
 */
const NEW_SESSION_INDICATORS: IndicatorSetting[] = [
  { kind: 'ema', params: { ...defaultParams('ema'), period: 20 }, style: { color: '#22c55e', width: 1 } },
  { kind: 'ema', params: { ...defaultParams('ema'), period: 50 }, style: { color: '#3b82f6', width: 2 } },
  { kind: 'ema', params: { ...defaultParams('ema'), period: 200 }, style: { color: '#f97316', width: 3 } },
  { kind: 'strongBar', params: defaultParams('strongBar') },
  { kind: 'rsi', params: defaultParams('rsi') },
  { kind: 'vnindex', params: {} },
];

/** Everything the replay screen is given, read from the browser's storage and the pack (null when the session is not there). */
async function load(id: string): Promise<ViewProps | null> {
  const session = await replayRepository.get('local', id);
  if (!session) return null;
  const [index, ranges, sessions, days] = await Promise.all([
    loadIndex(),
    replayRepository.archiveRanges(),
    replayRepository.list(),
    loadTradingDays(),
  ]);
  const range = ranges.find((r) => r.symbolId === session.symbolId);
  if (!range) return null;
  const symbol = index.symbols.find((s) => s.id === session.symbolId);

  const refs = index.symbols.map((s) => ({ id: s.id, baseAsset: s.baseAsset, quoteAsset: s.quoteAsset }));
  const cloneSymbols: ReplaySymbolOption[] = replaySymbolOptions(ranges, refs);
  const cloneInitial: ReplaySetupInitial = {
    name: cloneName(session.name, sessions.map((other) => other.name)),
    description: session.description,
    symbolId: session.hideSymbol ? null : session.symbolId,
    randomSymbol: session.hideSymbol,
    disableReset: session.disableReset,
    setup: {
      initialBalance: session.initialBalance.replace(/\.0+$/, ''),
      interval: session.initialInterval,
      startTime: session.randomStart ? null : session.startTime,
      hideDates: session.hideDates,
      fillMode: session.fillMode,
      costs: session.costs,
      obscurePrice: parseReplayState(session.state, session.initialBalance).priceScale !== undefined,
    },
  };

  // The session's own chart, kept with it and apart from the reader's other charts.
  const saved = sanitizeChartSettings(session.chart) ?? { ...DEFAULT_CHART_SETTINGS, indicators: NEW_SESSION_INDICATORS, interval: session.initialInterval };
  // Never finer than the bars the session plays on.
  const chartSettings = intervalsFrom(session.baseInterval).includes(saved.interval) ? saved : { ...saved, interval: session.initialInterval };
  const locked = session.lockedAt !== null;
  const base = session.baseInterval;

  const [history, ahead] = await Promise.all([
    replayRepository.history(session.symbolId, chartSettings.interval, session.cursorTime, replayHistoryBars(HISTORY_BARS, session.cursorTime, session.startTime, chartSettings.interval), base),
    locked ? [] : replayRepository.ahead(session.symbolId, chartSettings.interval, session.cursorTime, AHEAD_BARS, base),
  ]);

  const currency = priceCurrency(session.symbolId) === 'VND' ? 'VND' : 'USD';
  const tradingDays =
    currency === 'VND'
      ? days.filter((day) => day >= vietnamDate(session.startTime - 30 * 86_400_000) && day <= vietnamDate(range.lastTime + 30 * 86_400_000))
      : [];

  // A symbol drawn at random stays hidden until the session is finished: N/A, with no company name.
  const hidden = session.hideSymbol && !locked;
  const label = hidden
    ? HIDDEN_SYMBOL_LABEL
    : symbol?.baseAsset && symbol.quoteAsset
      ? `${symbol.baseAsset}/${symbol.quoteAsset}`
      : displayTicker(session.symbolId);
  const ref = symbol
    ? {
        id: symbol.id,
        market: symbol.market,
        ticker: symbol.ticker,
        name: symbol.name,
        currency: symbol.currency,
        baseAsset: symbol.baseAsset,
        quoteAsset: symbol.quoteAsset,
        logoUrl: null,
        tickSize: symbol.tickSize,
        active: true,
      }
    : undefined;

  return {
    session: {
      id: session.id,
      name: session.name,
      description: session.description,
      symbolId: session.symbolId,
      initialBalance: session.initialBalance,
      startTime: session.startTime,
      cursorTime: session.cursorTime,
      initialInterval: session.initialInterval,
      baseInterval: session.baseInterval,
      hideDates: session.hideDates,
      disableReset: session.disableReset,
      fillMode: session.fillMode,
      costs: session.costs,
      locked,
    },
    hideSymbol: hidden,
    cloneInitial,
    cloneSymbols,
    chartToolbars: loadChartToolbars(),
    // Hidden: no ticker, no company name; the venue's tick size stays, for the price's decimals.
    symbol: ref && hidden ? { ...ref, ticker: HIDDEN_SYMBOL_LABEL, name: '', baseAsset: HIDDEN_SYMBOL_LABEL, quoteAsset: null, logoUrl: null } : ref,
    symbolOption: { id: session.symbolId, label, firstTime: range.firstTime, lastTime: range.lastTime, bases: range.bases },
    currency,
    tradingDays,
    initialState: session.state,
    chartSettings,
    drawings: sanitizeDrawings(session.drawings),
    reviewComment: sanitizeComment(session.reviewComment),
    tradeSettings: sanitizeTradeSettings(readSetting<unknown>('tradeSettings')),
    initialHistory: history,
    initialAhead: ahead,
  } as ViewProps;
}

/** One replay session: what the server rendered for this page, read from the browser's storage. */
export function SessionPage() {
  const t = useTranslations('ReplayErrors');
  const id = useSearchParams().get('id');
  const [props, setProps] = useState<ViewProps | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((n) => n + 1), []);

  useEffect(() => {
    if (!id) {
      setProps(null);
      return;
    }
    let live = true;
    load(id).then(
      (loaded) => live && setProps(loaded),
      (failed: unknown) => live && setError(failed instanceof Error ? failed.message : String(failed)),
    );
    return () => {
      live = false;
    };
  }, [id, version]);

  if (error) return <p className="text-sm text-down">{error}</p>;
  if (props === undefined) return <p className="text-sm text-text-dim">…</p>;
  if (props === null) return <p className="text-sm text-text-dim">{t('notFound')}</p>;
  return (
    <ReloadContext.Provider value={reload}>
      {/* A reset or a finish starts the screen afresh from what was saved. */}
      <ReplayView key={`${props.session.startTime}:${props.session.locked}:${version}`} {...props} />
    </ReloadContext.Provider>
  );
}
