import { type IndicatorResult, type OHLCV, assertPeriod, nulls } from './types';

/**
 * On-Balance Volume. Cumulative, so it is defined from the first bar; an
 * unchanged close contributes nothing.
 */
export function obv(candles: readonly OHLCV[]): IndicatorResult {
  const out = nulls(candles.length);
  if (candles.length === 0) return out;

  let running = 0;
  out[0] = 0;
  for (let i = 1; i < candles.length; i++) {
    const close = candles[i]!.close;
    const prevClose = candles[i - 1]!.close;
    if (close > prevClose) running += candles[i]!.volume;
    else if (close < prevClose) running -= candles[i]!.volume;
    out[i] = running;
  }
  return out;
}

/**
 * Volume-Weighted Average Price, accumulated from the start of the series.
 *
 * VWAP is session-anchored by convention: pass candles for a single session, or
 * supply `isSessionStart` to reset the accumulator at each new session. Crypto
 * trades continuously and is typically anchored to the UTC day.
 */
export function vwap(
  candles: readonly OHLCV[],
  isSessionStart?: (candle: OHLCV, index: number, previous: OHLCV | undefined) => boolean,
): IndicatorResult {
  const out = nulls(candles.length);
  let cumulativePV = 0;
  let cumulativeVolume = 0;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]!;
    if (i > 0 && isSessionStart?.(c, i, candles[i - 1])) {
      cumulativePV = 0;
      cumulativeVolume = 0;
    }
    const typicalPrice = (c.high + c.low + c.close) / 3;
    cumulativePV += typicalPrice * c.volume;
    cumulativeVolume += c.volume;
    out[i] = cumulativeVolume === 0 ? typicalPrice : cumulativePV / cumulativeVolume;
  }
  return out;
}

/**
 * Anchored VWAP: the volume-weighted average of the typical price from bar `anchor` on, never reset. Null for the bars before the
 * anchor. It answers what the average holder since that bar paid, whichever bar the reader picked: a news bar, a swing low, the
 * open of a move. A window with no volume so far falls back to the bar's typical price, as `vwap` does.
 */
export function anchoredVwap(candles: readonly OHLCV[], anchor: number): IndicatorResult {
  const out = nulls(candles.length);
  let cumulativePV = 0;
  let cumulativeVolume = 0;
  for (let i = Math.max(0, anchor); i < candles.length; i++) {
    const c = candles[i]!;
    const typicalPrice = (c.high + c.low + c.close) / 3;
    cumulativePV += typicalPrice * c.volume;
    cumulativeVolume += c.volume;
    out[i] = cumulativeVolume <= 0 ? typicalPrice : cumulativePV / cumulativeVolume;
  }
  return out;
}

/**
 * Rolling VWAP: the volume-weighted average of the typical price over the last `period` bars, a window that slides with every
 * bar instead of starting at a session. It never resets, so it reads the same on an intraday chart and on a daily one, which is
 * what a session-anchored VWAP cannot do. Null until `period` bars are in; a window with no volume at all falls back to the
 * bar's own typical price, as `vwap` does.
 */
export function rollingVwap(candles: readonly OHLCV[], period = 50): IndicatorResult {
  assertPeriod(period, 'rollingVwap');
  const out = nulls(candles.length);
  let sumPV = 0;
  let sumVolume = 0;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i]!;
    const typicalPrice = (c.high + c.low + c.close) / 3;
    sumPV += typicalPrice * c.volume;
    sumVolume += c.volume;
    if (i >= period) {
      // The bar that just left the window.
      const old = candles[i - period]!;
      sumPV -= ((old.high + old.low + old.close) / 3) * old.volume;
      sumVolume -= old.volume;
    }
    if (i >= period - 1) out[i] = sumVolume <= 0 ? typicalPrice : sumPV / sumVolume;
  }
  return out;
}

/**
 * Resets VWAP at each UTC day boundary: the anchor for 24/7 crypto, and just as right for a stock on the Vietnamese exchanges,
 * whose whole session (09:00 to 15:00 Vietnam time, 02:00 to 08:00 UTC) lies inside one UTC day, so each session starts afresh
 * and the overnight gap between two of them is what the boundary falls in.
 */
export function utcDayAnchor(candle: OHLCV, _index: number, previous: OHLCV | undefined): boolean {
  if (!previous) return false;
  const day = Math.floor(candle.time / 86_400_000);
  const prevDay = Math.floor(previous.time / 86_400_000);
  return day !== prevDay;
}
