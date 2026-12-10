import { type Candle, type Interval, alignToInterval, intervalToMs } from '@stocky/core';

/** Where the site is served from (a GitHub Pages project site lives under its repository's name); empty in development. */
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

export function dataUrl(path: string): string {
  return `${BASE_PATH}/data/${path}`;
}

/** One symbol of the pack, as `data/index.json` lists it. */
export interface PackSymbol {
  id: string;
  market: string;
  ticker: string;
  name: string;
  currency: string;
  baseAsset: string | null;
  quoteAsset: string | null;
  tickSize: number | null;
  /** Open time (ms) of the first and last daily bar. */
  first: number;
  last: number;
  bars: number;
}

export interface PackIndex {
  version: number;
  generatedAt: string;
  symbols: PackSymbol[];
}

/** A symbol's daily bars on disk: columns, with the times as a first day and the days between. */
export interface PackBars {
  /** Day number (ms / 86 400 000) of the first bar. */
  t0: number;
  /** Days between one bar and the previous; the first is 0. */
  dt: number[];
  o: number[];
  h: number[];
  l: number[];
  c: number[];
  v: number[];
}

const DAY_MS = 86_400_000;

/** Daily bars from the columns of a pack file, oldest first. */
export function decodeBars(pack: PackBars): Candle[] {
  const out: Candle[] = new Array(pack.o.length);
  let day = pack.t0;
  for (let i = 0; i < pack.o.length; i += 1) {
    day += pack.dt[i] ?? 0;
    out[i] = { time: day * DAY_MS, open: pack.o[i]!, high: pack.h[i]!, low: pack.l[i]!, close: pack.c[i]!, volume: pack.v[i]! };
  }
  return out;
}

/** The inverse of {@link decodeBars}, for the pack builder. */
export function encodeBars(bars: readonly Candle[]): PackBars {
  const first = bars[0] ? Math.round(bars[0].time / DAY_MS) : 0;
  const dt: number[] = [];
  let previous = first;
  for (const bar of bars) {
    const day = Math.round(bar.time / DAY_MS);
    dt.push(day - previous);
    previous = day;
  }
  return {
    t0: first,
    dt,
    o: bars.map((b) => b.open),
    h: bars.map((b) => b.high),
    l: bars.map((b) => b.low),
    c: bars.map((b) => b.close),
    v: bars.map((b) => b.volume),
  };
}

/** Daily bars merged into the bars of a coarser interval (weekly), aligned as the chart aligns its own. */
export function aggregateDaily(daily: readonly Candle[], interval: Interval): Candle[] {
  if (interval === '1d') return daily as Candle[];
  const out: Candle[] = [];
  for (const bar of daily) {
    const time = alignToInterval(bar.time, interval);
    const last = out[out.length - 1];
    if (last && last.time === time) {
      last.high = Math.max(last.high, bar.high);
      last.low = Math.min(last.low, bar.low);
      last.close = bar.close;
      last.volume += bar.volume;
    } else {
      out.push({ ...bar, time });
    }
  }
  return out;
}

export function stepOf(interval: Interval): number {
  return intervalToMs(interval);
}

let indexPromise: Promise<PackIndex> | null = null;

/** The pack's table of contents; fetched once. */
export function loadIndex(): Promise<PackIndex> {
  if (!indexPromise) {
    indexPromise = fetch(dataUrl('index.json')).then(async (response) => {
      if (!response.ok) throw new Error(`The data pack is missing (${response.status}).`);
      return (await response.json()) as PackIndex;
    });
    indexPromise.catch(() => {
      indexPromise = null;
    });
  }
  return indexPromise;
}

/** A pack file's name for a symbol id: `HOSE:ACB` becomes `HOSE_ACB`. */
export function fileNameOf(symbolId: string): string {
  return symbolId.replace(/[^A-Za-z0-9._-]/g, '_');
}

const dailyCache = new Map<string, Promise<Candle[]>>();
const aggregateCache = new Map<string, Candle[]>();

/** A symbol's daily bars; each file is fetched once. */
export function loadDaily(symbolId: string): Promise<Candle[]> {
  let found = dailyCache.get(symbolId);
  if (!found) {
    found = fetch(dataUrl(`bars/${fileNameOf(symbolId)}.json`)).then(async (response) => {
      if (!response.ok) throw new Error(`No bars for ${symbolId} (${response.status}).`);
      return decodeBars((await response.json()) as PackBars);
    });
    found.catch(() => dailyCache.delete(symbolId));
    dailyCache.set(symbolId, found);
  }
  return found;
}

/** A symbol's bars on `interval` (daily or weekly), built from its daily ones. */
export async function loadSeries(symbolId: string, interval: Interval): Promise<Candle[]> {
  const daily = await loadDaily(symbolId);
  if (interval === '1d') return daily;
  const key = `${symbolId}|${interval}`;
  let series = aggregateCache.get(key);
  if (!series) {
    series = aggregateDaily(daily, interval);
    aggregateCache.set(key, series);
  }
  return series;
}

/** VN-Index's daily bars, which the chart's VNINDEX pane and the relative-strength lines draw against. */
let vnindexPromise: Promise<Candle[]> | null = null;
export function loadVnIndex(): Promise<Candle[]> {
  if (!vnindexPromise) {
    vnindexPromise = fetch(dataUrl('vnindex.json')).then(async (response) => {
      if (!response.ok) return [];
      return decodeBars((await response.json()) as PackBars);
    });
    vnindexPromise.catch(() => {
      vnindexPromise = null;
    });
  }
  return vnindexPromise;
}

let calendarPromise: Promise<string[]> | null = null;
/** The Vietnamese market's trading days (YYYY-MM-DD), which T+2 settlement counts. */
export function loadTradingDays(): Promise<string[]> {
  if (!calendarPromise) {
    calendarPromise = fetch(dataUrl('trading-days.json')).then(async (response) => (response.ok ? ((await response.json()) as string[]) : []));
    calendarPromise.catch(() => {
      calendarPromise = null;
    });
  }
  return calendarPromise;
}
