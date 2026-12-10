import { type IndicatorResult, type Series, assertPeriod, nulls } from './types';

/** Simple moving average. */
export function sma(values: Series, period: number): IndicatorResult {
  assertPeriod(period, 'sma');
  const out = nulls(values.length);
  if (values.length < period) return out;

  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i]!;
    if (i >= period) sum -= values[i - period]!;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/**
 * Exponential moving average, seeded with the SMA of the first `period` values.
 * Seeding this way (rather than starting from the first value) is what TradingView
 * and most reference implementations do; starting unseeded produces visibly
 * different values for the first few hundred bars.
 */
export function ema(values: Series, period: number): IndicatorResult {
  assertPeriod(period, 'ema');
  const out = nulls(values.length);
  if (values.length < period) return out;

  const k = 2 / (period + 1);
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i]!;
  let prev = seed / period;
  out[period - 1] = prev;

  for (let i = period; i < values.length; i++) {
    prev = values[i]! * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Weighted moving average, weights 1..period with the newest bar heaviest. */
export function wma(values: Series, period: number): IndicatorResult {
  assertPeriod(period, 'wma');
  const out = nulls(values.length);
  if (values.length < period) return out;

  const denominator = (period * (period + 1)) / 2;
  for (let i = period - 1; i < values.length; i++) {
    let weighted = 0;
    for (let j = 0; j < period; j++) {
      weighted += values[i - period + 1 + j]! * (j + 1);
    }
    out[i] = weighted / denominator;
  }
  return out;
}

/**
 * Wilder's smoothing (a.k.a. RMA / SMMA) — the averaging used inside RSI and ATR.
 * Equivalent to an EMA with alpha = 1/period rather than 2/(period+1).
 */
export function wilderSmooth(values: Series, period: number): IndicatorResult {
  assertPeriod(period, 'wilderSmooth');
  const out = nulls(values.length);
  if (values.length < period) return out;

  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i]!;
  let prev = seed / period;
  out[period - 1] = prev;

  for (let i = period; i < values.length; i++) {
    prev = (prev * (period - 1) + values[i]!) / period;
    out[i] = prev;
  }
  return out;
}
