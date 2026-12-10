import { type IndicatorResult, type OHLCV, type Series, assertPeriod, nulls } from './types';
import { sma, wilderSmooth } from './moving-averages';

export interface BollingerResult {
  upper: IndicatorResult;
  middle: IndicatorResult;
  lower: IndicatorResult;
}

/**
 * Bollinger Bands. Uses the POPULATION standard deviation (divide by n), which is
 * what Bollinger specified and what TradingView computes — the sample stddev
 * (n-1) yields visibly wider bands and is a frequent source of mismatch.
 */
export function bollingerBands(
  values: Series,
  period = 20,
  stdDevMultiplier = 2,
): BollingerResult {
  assertPeriod(period, 'bollingerBands');
  const middle = sma(values, period);
  const upper = nulls(values.length);
  const lower = nulls(values.length);

  for (let i = period - 1; i < values.length; i++) {
    const mean = middle[i];
    if (mean === null || mean === undefined) continue;
    let varianceSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = values[j]! - mean;
      varianceSum += diff * diff;
    }
    const sd = Math.sqrt(varianceSum / period);
    upper[i] = mean + stdDevMultiplier * sd;
    lower[i] = mean - stdDevMultiplier * sd;
  }

  return { upper, middle, lower };
}

export interface DonchianResult {
  /** The highest high of the last `period` bars, this bar included. */
  upper: IndicatorResult;
  /** The midpoint of the two. */
  middle: IndicatorResult;
  /** The lowest low of the last `period` bars, this bar included. */
  lower: IndicatorResult;
}

/**
 * Donchian Channel: the highest high and the lowest low of the last `period` bars, with their midpoint between. The window
 * includes the bar itself, as on every charting platform, so a bar that makes a new high sits ON the upper band; the Turtles'
 * breakout reads the band of the bars before it, which is the same series one bar later. Null until `period` bars are in.
 */
export function donchianChannel(candles: readonly OHLCV[], period = 20): DonchianResult {
  assertPeriod(period, 'donchianChannel');
  const upper = nulls(candles.length);
  const middle = nulls(candles.length);
  const lower = nulls(candles.length);
  for (let i = period - 1; i < candles.length; i++) {
    let high = -Infinity;
    let low = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      const bar = candles[j]!;
      if (bar.high > high) high = bar.high;
      if (bar.low < low) low = bar.low;
    }
    upper[i] = high;
    lower[i] = low;
    middle[i] = (high + low) / 2;
  }
  return { upper, middle, lower };
}

/** True Range per bar. The first bar has no previous close, so it is high - low. */
export function trueRange(candles: readonly OHLCV[]): IndicatorResult {
  const out = nulls(candles.length);
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]!;
    if (i === 0) {
      out[i] = c.high - c.low;
      continue;
    }
    const prevClose = candles[i - 1]!.close;
    out[i] = Math.max(
      c.high - c.low,
      Math.abs(c.high - prevClose),
      Math.abs(c.low - prevClose),
    );
  }
  return out;
}

/** Average True Range, smoothed the way Wilder defined it. */
export function atr(candles: readonly OHLCV[], period = 14): IndicatorResult {
  assertPeriod(period, 'atr');
  const tr = trueRange(candles).map((v) => v ?? 0);
  return wilderSmooth(tr, period);
}

/**
 * Average Daily Range: the simple average, over `period` bars, of each bar's high-low range. With `percent`, each bar's range is
 * taken as a per cent of its low, the way TradingView's ADR% does: 100 * (average of high / low - 1). A bar with no positive low
 * counts as no range in the per cent form. Null until `period` bars are in. (On a daily chart it is the average daily range.)
 */
export function adr(candles: readonly OHLCV[], period = 20, percent = false): IndicatorResult {
  assertPeriod(period, 'adr');
  const ranges = candles.map((c) => (percent ? (c.low > 0 ? c.high / c.low : 1) : c.high - c.low));
  const mean = sma(ranges, period);
  return percent ? mean.map((v) => (v === null || v === undefined ? null : 100 * (v - 1))) : mean;
}
