import { type IndicatorResult, type OHLCV, type Series, assertPeriod, nulls } from './types';
import { ema, sma } from './moving-averages';

/**
 * Relative Strength Index using Wilder's smoothing (the standard). A flat series
 * has no losses, so RSI is pinned to 100 rather than dividing by zero.
 */
export function rsi(values: Series, period = 14): IndicatorResult {
  assertPeriod(period, 'rsi');
  const out = nulls(values.length);
  if (values.length <= period) return out;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const delta = values[i]! - values[i - 1]!;
    if (delta >= 0) gainSum += delta;
    else lossSum -= delta;
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < values.length; i++) {
    const delta = values[i]! - values[i - 1]!;
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? -delta : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export interface MacdResult {
  macd: IndicatorResult;
  signal: IndicatorResult;
  histogram: IndicatorResult;
}

/**
 * MACD. The signal line is an EMA of the MACD line, which only exists from the
 * slow period onward — so the signal EMA is computed over the *defined* portion
 * and then re-aligned, rather than over an array padded with nulls.
 */
export function macd(
  values: Series,
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): MacdResult {
  assertPeriod(fastPeriod, 'macd.fast');
  assertPeriod(slowPeriod, 'macd.slow');
  assertPeriod(signalPeriod, 'macd.signal');
  if (fastPeriod >= slowPeriod) {
    throw new RangeError(`macd: fastPeriod (${fastPeriod}) must be < slowPeriod (${slowPeriod})`);
  }

  const fast = ema(values, fastPeriod);
  const slow = ema(values, slowPeriod);

  const macdLine = nulls(values.length);
  const defined: number[] = [];
  let firstDefined = -1;
  for (let i = 0; i < values.length; i++) {
    const f = fast[i];
    const s = slow[i];
    if (f === null || f === undefined || s === null || s === undefined) continue;
    const value = f - s;
    macdLine[i] = value;
    if (firstDefined === -1) firstDefined = i;
    defined.push(value);
  }

  const signalLine = nulls(values.length);
  const histogram = nulls(values.length);
  if (firstDefined === -1) return { macd: macdLine, signal: signalLine, histogram };

  const signalDefined = ema(defined, signalPeriod);
  for (let j = 0; j < signalDefined.length; j++) {
    const value = signalDefined[j];
    if (value === null || value === undefined) continue;
    const i = firstDefined + j;
    signalLine[i] = value;
    histogram[i] = macdLine[i]! - value;
  }

  return { macd: macdLine, signal: signalLine, histogram };
}

export interface StochasticResult {
  k: IndicatorResult;
  d: IndicatorResult;
}

/**
 * Stochastic oscillator. `smoothK` of 1 gives the fast stochastic; the common
 * "slow" preset is (14, 3, 3). A period where high equals low has no range, so
 * %K is reported as 50 (neutral) instead of dividing by zero.
 */
export function stochastic(
  candles: readonly OHLCV[],
  period = 14,
  smoothK = 3,
  smoothD = 3,
): StochasticResult {
  assertPeriod(period, 'stochastic.period');
  assertPeriod(smoothK, 'stochastic.smoothK');
  assertPeriod(smoothD, 'stochastic.smoothD');

  const rawK = nulls(candles.length);
  for (let i = period - 1; i < candles.length; i++) {
    let highest = -Infinity;
    let lowest = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      const c = candles[j]!;
      if (c.high > highest) highest = c.high;
      if (c.low < lowest) lowest = c.low;
    }
    const range = highest - lowest;
    rawK[i] = range === 0 ? 50 : ((candles[i]!.close - lowest) / range) * 100;
  }

  const k = smoothK === 1 ? rawK : smoothAligned(rawK, smoothK);
  const d = smoothAligned(k, smoothD);
  return { k, d };
}

/** SMA over the defined region of an aligned result, preserving alignment. */
function smoothAligned(input: IndicatorResult, period: number): IndicatorResult {
  const out = nulls(input.length);
  const defined: number[] = [];
  let firstDefined = -1;
  for (let i = 0; i < input.length; i++) {
    const v = input[i];
    if (v === null || v === undefined) continue;
    if (firstDefined === -1) firstDefined = i;
    defined.push(v);
  }
  if (firstDefined === -1) return out;

  const smoothed = sma(defined, period);
  for (let j = 0; j < smoothed.length; j++) {
    const v = smoothed[j];
    if (v !== null && v !== undefined) out[firstDefined + j] = v;
  }
  return out;
}

export interface AdxResult {
  /** The Average Directional Index, 0 to 100: how strong the trend is, whichever way it goes. */
  adx: IndicatorResult;
  /** +DI: the share of the true range that was upward movement, in per cent. */
  plusDi: IndicatorResult;
  /** -DI: the share of the true range that was downward movement, in per cent. */
  minusDi: IndicatorResult;
}

/**
 * Average Directional Index, as Wilder defined it. The directional movements and the true range are smoothed by Wilder's sums over
 * `period` bars; +DI and -DI are the movements as a per cent of the range (first at bar `period`), DX is their gap over their sum, and
 * the ADX is DX averaged over `period` bars, then Wilder-smoothed (first at bar `2 * period - 1`). A range of zero reads as 0.
 */
export function adx(candles: readonly OHLCV[], period = 14): AdxResult {
  assertPeriod(period, 'adx');
  const n = candles.length;
  const plusDi = nulls(n);
  const minusDi = nulls(n);
  const out = nulls(n);
  if (n <= period) return { adx: out, plusDi, minusDi };

  const tr = (i: number): number => {
    const c = candles[i]!;
    const prev = candles[i - 1]!.close;
    return Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev));
  };
  const plusDm = (i: number): number => {
    const up = candles[i]!.high - candles[i - 1]!.high;
    const down = candles[i - 1]!.low - candles[i]!.low;
    return up > down && up > 0 ? up : 0;
  };
  const minusDm = (i: number): number => {
    const up = candles[i]!.high - candles[i - 1]!.high;
    const down = candles[i - 1]!.low - candles[i]!.low;
    return down > up && down > 0 ? down : 0;
  };

  let smTr = 0;
  let smPlus = 0;
  let smMinus = 0;
  const dx = nulls(n);
  for (let i = 1; i < n; i++) {
    if (i <= period) {
      smTr += tr(i);
      smPlus += plusDm(i);
      smMinus += minusDm(i);
    } else {
      smTr = smTr - smTr / period + tr(i);
      smPlus = smPlus - smPlus / period + plusDm(i);
      smMinus = smMinus - smMinus / period + minusDm(i);
    }
    if (i < period) continue;
    const plus = smTr === 0 ? 0 : (100 * smPlus) / smTr;
    const minus = smTr === 0 ? 0 : (100 * smMinus) / smTr;
    plusDi[i] = plus;
    minusDi[i] = minus;
    dx[i] = plus + minus === 0 ? 0 : (100 * Math.abs(plus - minus)) / (plus + minus);
  }

  let prev = 0;
  for (let i = period; i < 2 * period && i < n; i++) prev += dx[i]!;
  if (n < 2 * period) return { adx: out, plusDi, minusDi };
  prev /= period;
  out[2 * period - 1] = prev;
  for (let i = 2 * period; i < n; i++) {
    prev = (prev * (period - 1) + dx[i]!) / period;
    out[i] = prev;
  }
  return { adx: out, plusDi, minusDi };
}
