import { type Candle, type Interval, alignToInterval } from '@stocky/core';
import { ema, sma } from '@stocky/indicators';
import type { VnAverageType } from './indicators';

const DAY_MS = 86_400_000;

/** The interval VN-Index's bars are shown on for a chart of `interval`: weekly and monthly as they are, anything else as daily. */
export function indexIntervalFor(interval: Interval): '1d' | '1w' | '1M' {
  return interval === '1w' || interval === '1M' ? interval : '1d';
}

/** How long one of those bars lasts, at most. */
export function indexSpanMs(interval: '1d' | '1w' | '1M'): number {
  return interval === '1d' ? DAY_MS : interval === '1w' ? 7 * DAY_MS : 31 * DAY_MS;
}

/** Daily bars merged into weekly or monthly ones, aligned as the chart aligns its own. Daily bars come back as they are. */
export function aggregateIndexBars(daily: readonly Candle[], interval: '1d' | '1w' | '1M'): Candle[] {
  if (interval === '1d') return [...daily];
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

/**
 * The bars that are over by `cutoff` (a replay's clock): a bar still in progress is left out, so nothing of what comes after the
 * clock shows. Oldest first, as given.
 */
export function indexBarsUntil(bars: readonly Candle[], interval: '1d' | '1w' | '1M', cutoff: number): Candle[] {
  const span = indexSpanMs(interval);
  let lo = 0;
  let hi = bars.length;
  // The first bar whose span runs past the cutoff: binary search, since the bars are in time order.
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const end = interval === '1M' ? alignToInterval(bars[mid]!.time + span, '1M') : bars[mid]!.time + span;
    if (end <= cutoff) lo = mid + 1;
    else hi = mid;
  }
  return bars.slice(0, lo);
}

/**
 * What the VNINDEX pane draws on each of the chart's bars: the index's bar there (null where it has none), and its three averages,
 * 20, 50 and 200 bars, in that order.
 */
export interface IndexPaneData {
  bars: (Candle | null)[];
  averages: (number | null)[][];
}

/**
 * Lays the index's bars along the chart's own: each index bar goes to the first chart bar at or after its time, within one index
 * bar's span, so a daily chart gets one for one and an intraday chart gets each day's bar on its first bar of the day. The averages are
 * of the index's own closes, whole, so a chart that starts later still has them; each average's `period` and kind (SMA or EMA) are given in `specs`.
 */
export function indexPaneData(
  candles: readonly Candle[],
  indexBars: readonly Candle[],
  interval: '1d' | '1w' | '1M',
  specs: readonly { period: number; type: VnAverageType }[],
): IndexPaneData {
  const bars: (Candle | null)[] = candles.map(() => null);
  const span = indexSpanMs(interval);
  const closes = indexBars.map((bar) => bar.close);
  const series = specs.map(({ period, type }) => (type === 'sma' ? sma : ema)(closes, period));
  const averages = series.map(() => candles.map((): number | null => null));
  let at = 0;
  for (let i = 0; i < indexBars.length; i++) {
    const bar = indexBars[i]!;
    while (at < candles.length && candles[at]!.time < bar.time) at++;
    if (at >= candles.length) break;
    if (candles[at]!.time >= bar.time + span) continue;
    if (bars[at] !== null) continue;
    bars[at] = bar;
    series.forEach((values, k) => {
      averages[k]![at] = values[i] ?? null;
    });
  }
  return { bars, averages };
}
