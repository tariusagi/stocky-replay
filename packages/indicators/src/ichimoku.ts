import { type IndicatorResult, type OHLCV, assertPeriod, nulls } from './types';

/** The classic settings: Tenkan 9, Kijun 26, Senkou Span B 52, the spans plotted 26 bars ahead and the Chikou 26 bars back. */
export const ICHIMOKU_DEFAULTS = { tenkan: 9, kijun: 26, senkouB: 52, displacement: 26 } as const;

export interface IchimokuResult {
  /** Conversion line: the midpoint of the highest high and lowest low of the last `tenkan` bars. Index-aligned, length n. */
  tenkan: IndicatorResult;
  /** Base line: the same over the last `kijun` bars. Index-aligned, length n. */
  kijun: IndicatorResult;
  /**
   * Leading span A, as it is PLOTTED: the midpoint of the tenkan and kijun, drawn `displacement` bars ahead. Index `p` holds the
   * value worked out at bar `p - displacement`, so the array is `displacement` entries longer than the bars: the last
   * `displacement` entries lie beyond the last bar, in the future.
   */
  senkouA: IndicatorResult;
  /** Leading span B, as it is plotted: the midpoint over the last `senkouB` bars, drawn `displacement` bars ahead. Length n + displacement. */
  senkouB: IndicatorResult;
  /** Lagging span: the close, drawn `displacement` bars back, so index `i` holds the close of bar `i + displacement`. Length n; the last `displacement` are null. */
  chikou: IndicatorResult;
}

/** Midpoint of the highest high and the lowest low over the last `period` bars, null until there are that many. */
function midpoint(candles: readonly OHLCV[], period: number): IndicatorResult {
  const out = nulls(candles.length);
  for (let i = period - 1; i < candles.length; i++) {
    let high = -Infinity;
    let low = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      const bar = candles[j]!;
      if (bar.high > high) high = bar.high;
      if (bar.low < low) low = bar.low;
    }
    out[i] = (high + low) / 2;
  }
  return out;
}

/**
 * Ichimoku Kinko Hyo, with the five lines and the cloud between the two spans (the cloud is the area between `senkouA` and
 * `senkouB`).
 *
 * Every line but the spans keeps the package's rule of an output the length of its input and aligned with it. The spans are
 * the exception the indicator is made of: they are drawn `displacement` bars into the future, so they come back that much
 * longer, and the caller gives the extra entries times beyond the last bar.
 */
export function ichimoku(
  candles: readonly OHLCV[],
  tenkanPeriod: number = ICHIMOKU_DEFAULTS.tenkan,
  kijunPeriod: number = ICHIMOKU_DEFAULTS.kijun,
  senkouBPeriod: number = ICHIMOKU_DEFAULTS.senkouB,
  displacement: number = ICHIMOKU_DEFAULTS.displacement,
): IchimokuResult {
  assertPeriod(tenkanPeriod, 'ichimoku (tenkan)');
  assertPeriod(kijunPeriod, 'ichimoku (kijun)');
  assertPeriod(senkouBPeriod, 'ichimoku (senkou B)');
  assertPeriod(displacement, 'ichimoku (displacement)');
  const n = candles.length;
  const tenkan = midpoint(candles, tenkanPeriod);
  const kijun = midpoint(candles, kijunPeriod);
  const spanB = midpoint(candles, senkouBPeriod);

  const senkouA = nulls(n + displacement);
  const senkouBPlotted = nulls(n + displacement);
  for (let i = 0; i < n; i++) {
    const a = tenkan[i];
    const k = kijun[i];
    if (a != null && k != null) senkouA[i + displacement] = (a + k) / 2;
    const b = spanB[i];
    if (b != null) senkouBPlotted[i + displacement] = b;
  }

  const chikou = nulls(n);
  for (let i = 0; i + displacement < n; i++) chikou[i] = candles[i + displacement]!.close;

  return { tenkan, kijun, senkouA, senkouB: senkouBPlotted, chikou };
}
