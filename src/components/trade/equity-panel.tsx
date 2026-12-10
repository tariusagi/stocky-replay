'use client';

import { useTranslations } from 'next-intl';
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  BaselineSeries,
  type IChartApi,
  type ISeriesApi,
  type LineData,
  type UTCTimestamp,
  createChart,
} from 'lightweight-charts';
import type { SymbolRef } from '@stocky/core';
import { VIETNAM_LOCALIZATION, chartTimeOptions, vietnamTickMark } from '@/lib/chart-time';
import { readThemeColors } from '../price-chart';
import { directionClass, displayTicker, formatPrice } from '@/lib/format';
import { type Currency, useCurrency } from '@/lib/currency';
import { equityByYear } from '@/lib/equity-years';

/** What `/api/paper/equity` returns. */
export interface EquityData {
  interval: string;
  initialBalance: number;
  times: number[];
  total: number[];
  bySymbol: Record<string, number[]>;
  realizedBySymbol: Record<string, number>;
}

interface EquityPanelProps {
  symbols: ReadonlyMap<string, SymbolRef>;
  /** Live equity, to keep the newest point moving with prices. */
  liveEquity: number | null;
  /** Live floating P&L per symbol across its open positions. */
  liveFloating: ReadonlyMap<string, number>;
  /**
   * Changes whenever the account's positions do (opened, closed, resized),
   * which is when the history has to be rebuilt.
   */
  historyKey: string;
  /** Where the history comes from; by default the paper session `accountId`'s. */
  load?: () => Promise<EquityData>;
  accountId?: string;
  /** Labels times instead of dates, e.g. in a replay with hidden dates. */
  timeFormatter?: (timeMs: number) => string;
  /** Rebuild on a timer (live); off when `historyKey` covers every change. */
  refetch?: boolean;
  /** Shown above the year table in the full view, e.g. a replay's statistics. */
  statistics?: ReactNode;
}

function loadPaperEquity(accountId: string): Promise<EquityData> {
  return fetch(`/api/paper/equity?account=${encodeURIComponent(accountId)}`, { cache: 'no-store' }).then((response) =>
    response.ok ? (response.json() as Promise<EquityData>) : Promise.reject(new Error('Equity unavailable')),
  );
}

/** Rebuild the curve at least this often, so new bars keep appearing. */
const REFETCH_MS = 60_000;
const HEIGHT = 200;

function signedMoney(value: number, currency: Currency): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${formatPrice(Math.abs(value), currency)}`;
}

/**
 * The account's equity over time under the chart, with a tab for the total
 * and one per symbol traded. The Total tab plots equity against the initial
 * balance; a symbol tab plots that symbol's contribution (realized plus
 * floating P&L) against zero. Above the baseline is drawn green, below red.
 */
export function EquityPanel({
  symbols,
  liveEquity,
  liveFloating,
  historyKey,
  load,
  accountId = '',
  timeFormatter,
  refetch = true,
  statistics,
}: EquityPanelProps) {
  const currency = useCurrency();
  const t = useTranslations('EquityPanel');
  const loadData = load ?? (() => loadPaperEquity(accountId));
  const loadRef = useRef(loadData);
  loadRef.current = loadData;
  const [data, setData] = useState<EquityData | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<'total' | string>('total');
  const [maximized, setMaximized] = useState(false);

  // ---- load the history; again when positions change, and once a minute ----
  useEffect(() => {
    let cancelled = false;
    const load = () =>
      loadRef
        .current()
        .then((next) => {
          if (cancelled) return;
          setData(next);
          setFailed(false);
        })
        .catch(() => {
          if (!cancelled) setFailed(true);
        });
    void load();
    const timer = refetch
      ? setInterval(() => {
          if (document.visibilityState === 'visible') void load();
        }, REFETCH_MS)
      : undefined;
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [historyKey, refetch]);

  const symbolIds = useMemo(() => {
    if (!data) return [];
    const name = (id: string) => symbols.get(id)?.baseAsset ?? displayTicker(id);
    return Object.keys(data.bySymbol).sort((a, b) => name(a).localeCompare(name(b)));
  }, [data, symbols]);

  // A symbol whose history vanished (it should not, but be safe) falls back to Total.
  const activeTab = tab === 'total' || symbolIds.includes(tab) ? tab : 'total';

  // ---- the plotted points, with the newest one kept live ----
  const points = useMemo(() => {
    if (!data || data.times.length === 0) return null;
    const values = activeTab === 'total' ? [...data.total] : [...(data.bySymbol[activeTab] ?? [])];
    const live =
      activeTab === 'total'
        ? liveEquity
        : (data.realizedBySymbol[activeTab] ?? 0) + (liveFloating.get(activeTab) ?? 0);
    if (live !== null && values.length > 0) values[values.length - 1] = live;
    return data.times.map(
      (time, i): LineData => ({ time: Math.floor(time / 1000) as UTCTimestamp, value: values[i]! }),
    );
  }, [data, activeTab, liveEquity, liveFloating]);

  const baseline = activeTab === 'total' ? (data?.initialBalance ?? 0) : 0;

  // ---- the total curve by year, for the full view ----
  const years = useMemo(() => {
    if (!data || data.times.length === 0) return [];
    const total = [...data.total];
    if (liveEquity !== null && total.length > 0) total[total.length - 1] = liveEquity;
    return equityByYear(data.times, total, data.initialBalance, timeFormatter !== undefined);
  }, [data, liveEquity, timeFormatter]);

  const current = points?.[points.length - 1]?.value ?? null;
  const change = current === null ? null : current - baseline;

  const tabs = (
    <div className="flex flex-wrap gap-1" role="tablist" aria-label={t('by')}>
      {['total', ...symbolIds].map((id) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={activeTab === id}
          onClick={() => setTab(id)}
          className={`rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors ${
            activeTab === id
              ? 'bg-primary-soft text-primary'
              : 'text-text-muted hover:bg-surface-raised hover:text-text'
          }`}
        >
          {id === 'total' ? t('total') : (symbols.get(id)?.baseAsset ?? displayTicker(id))}
        </button>
      ))}
    </div>
  );

  return (
    <section className="mt-4 rounded-card border border-border-subtle bg-surface">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="text-[15px] font-semibold">{t('title')}</h2>
          {current !== null && (
            <span className="tabular text-[13px]">
              {activeTab === 'total' && <span className="font-medium">{formatPrice(current, currency)} </span>}
              <span className={directionClass(change ?? 0)}>
                {signedMoney(change ?? 0, currency)}
                {activeTab === 'total' && baseline > 0 && change !== null && (
                  <> ({change >= 0 ? '+' : '−'}{Math.abs((change / baseline) * 100).toFixed(1)}%)</>
                )}
              </span>
            </span>
          )}
        </div>
        {tabs}
      </div>
      <div className="relative px-1 py-2">
        {!data && (
          <p className="absolute inset-0 z-10 flex items-center justify-center text-[13px] text-text-muted">
            {failed ? t('unavailable') : t('loading')}
          </p>
        )}
        <EquityLineChart
          points={points}
          baseline={baseline}
          fitKey={activeTab}
          timeFormatter={timeFormatter}
          className="w-full"
          style={{ height: HEIGHT }}
        />
        {data && (
          <button
            type="button"
            onClick={() => setMaximized(true)}
            title={t('maximize')}
            aria-label={t('maximize')}
            className="absolute bottom-2 right-2 z-10 flex h-6 w-6 items-center justify-center rounded-md border border-border-subtle bg-surface text-text-muted transition-colors hover:border-border-strong hover:text-text"
          >
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.5 2.5 9 7M2.5 13.5 7 9" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
      </div>
      {activeTab !== 'total' && (
        <p className="px-4 pb-3 text-[11px] text-text-subtle">
          {t('marketNote')}
        </p>
      )}
      <EquityFullView
        open={maximized}
        onClose={() => setMaximized(false)}
        title={t('title')}
        tabs={tabs}
        points={points}
        baseline={baseline}
        fitKey={activeTab}
        timeFormatter={timeFormatter}
        years={years}
        relative={timeFormatter !== undefined}
        statistics={statistics}
      />
    </section>
  );
}

interface EquityLineChartProps {
  points: LineData[] | null;
  baseline: number;
  /** Fits the whole history whenever this changes (a new tab shown). */
  fitKey: string;
  timeFormatter?: (timeMs: number) => string;
  className?: string;
  style?: CSSProperties;
}

/** The equity line against its baseline: green above, red below. */
function EquityLineChart({ points, baseline, fitKey, timeFormatter, className, style }: EquityLineChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Baseline'> | null>(null);

  // ---- create the chart once ----
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const colors = readThemeColors();
    const chart = createChart(container, {
      autoSize: true,
      localization: VIETNAM_LOCALIZATION,
      layout: {
        background: { color: 'transparent' },
        textColor: colors.text,
        fontSize: 11,
        attributionLogo: false,
      },
      grid: { vertLines: { color: colors.grid }, horzLines: { color: colors.grid } },
      rightPriceScale: { borderColor: colors.border },
      timeScale: { borderColor: colors.border, timeVisible: true, secondsVisible: false, tickMarkFormatter: vietnamTickMark },
    });
    seriesRef.current = chart.addSeries(BaselineSeries, {
      topLineColor: colors.up,
      topFillColor1: `${colors.up}40`,
      topFillColor2: `${colors.up}08`,
      bottomLineColor: colors.down,
      bottomFillColor1: `${colors.down}08`,
      bottomFillColor2: `${colors.down}40`,
      lineWidth: 2,
    });
    chartRef.current = chart;
    return () => {
      seriesRef.current = null;
      chartRef.current = null;
      chart.remove();
    };
  }, []);

  useEffect(() => {
    chartRef.current?.applyOptions(chartTimeOptions(timeFormatter));
  }, [timeFormatter]);

  // ---- feed it ----
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const series = seriesRef.current;
    if (!series || !points) return;
    series.applyOptions({ baseValue: { type: 'price', price: baseline } });
    series.setData(points);
    // Fit the whole history when a tab is first shown; after that, leave the
    // user's own zoom alone as the live point moves.
    if (shown.current !== fitKey) {
      shown.current = fitKey;
      chartRef.current?.timeScale().fitContent();
    }
  }, [points, baseline, fitKey]);

  return <div ref={containerRef} className={className} style={style} />;
}

interface EquityFullViewProps extends Omit<EquityLineChartProps, 'className' | 'style'> {
  open: boolean;
  onClose: () => void;
  title: string;
  tabs: ReactNode;
  years: ReturnType<typeof equityByYear>;
  relative: boolean;
  statistics?: ReactNode;
}

/** The equity chart filling the window, with P&L, P&L % and drawdown % per year, and the statistics above them when given. */
function EquityFullView({ open, onClose, title, tabs, years, relative, statistics, ...chart }: EquityFullViewProps) {
  const t = useTranslations('EquityPanel');
  const currency = useCurrency();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      onClose={() => {
        if (open) onClose();
      }}
      aria-label={title}
      className="m-auto h-[calc(100vh-32px)] max-h-none w-[calc(100vw-32px)] max-w-none rounded-card border border-border-subtle bg-surface p-0 text-text shadow-2xl backdrop:bg-black/60"
    >
      {open && (
        <div className="flex h-full flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-4 py-3">
            <h2 className="text-[15px] font-semibold">{title}</h2>
            <div className="flex flex-wrap items-center gap-3">
              {tabs}
              <button
                type="button"
                onClick={onClose}
                aria-label={t('close')}
                title={t('close')}
                className="flex h-7 w-7 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-raised hover:text-text"
              >
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" strokeLinecap="round" />
                </svg>
              </button>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <div className="min-h-[240px] min-w-0 flex-1 px-1 py-2">
              <EquityLineChart {...chart} className="h-full w-full" />
            </div>
            <div className="max-h-[40vh] overflow-auto border-t border-border-subtle lg:max-h-none lg:w-[380px] lg:border-l lg:border-t-0">
              {statistics && <div className="border-b border-border-subtle px-4 py-3">{statistics}</div>}
              <table className="tabular w-full text-[12px]">
                <caption className="px-4 pb-1 pt-3 text-left text-[12px] font-medium text-text-muted">{t('byYear')}</caption>
                <thead className="sticky top-0 bg-surface text-text-muted">
                  <tr className="border-b border-border-subtle">
                    <th className="px-4 py-2 text-left font-medium">{t('year')}</th>
                    <th className="px-2 py-2 text-right font-medium">{t('pnl')}</th>
                    <th className="px-2 py-2 text-right font-medium">{t('pnlPercent')}</th>
                    <th className="px-4 py-2 text-right font-medium">{t('drawdown')}</th>
                  </tr>
                </thead>
                <tbody>
                  {years.map((year) => (
                    <tr key={year.year} className="border-b border-border-subtle last:border-0">
                      <td className="px-4 py-1.5">{relative ? t('yearN', { n: year.year }) : year.year}</td>
                      <td className={`px-2 py-1.5 text-right ${directionClass(year.pnl)}`}>{signedMoney(year.pnl, currency)}</td>
                      <td className={`px-2 py-1.5 text-right ${directionClass(year.pnl)}`}>
                        {year.pnlPercent > 0 ? '+' : year.pnlPercent < 0 ? '−' : ''}
                        {Math.abs(year.pnlPercent).toFixed(1)}%
                      </td>
                      <td className={`px-4 py-1.5 text-right ${year.drawdownPercent > 0 ? 'text-down' : ''}`}>
                        {year.drawdownPercent > 0 ? '−' : ''}
                        {year.drawdownPercent.toFixed(1)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
