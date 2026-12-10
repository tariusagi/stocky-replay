import { rsi } from '@stocky/indicators';
import type { PatternBar, PatternPoint, PatternSettings } from './types';

/**
 * RSI divergences on a chart: where the price made a new extreme that RSI did not confirm.
 *
 * A bullish divergence is two swing lows in a row where the price's low is lower the second time but RSI, read at those
 * same bars, is higher: the fall is losing force. A bearish one is the mirror: two swing highs in a row, the price's
 * high higher the second time and RSI lower. Each is handed back as the pair of points it joins, for a chart to draw an
 * arrow between.
 *
 * Swings are the fractals the chart-pattern detector uses (see `detect.ts`): a bar whose low is strictly under the lows of
 * `minSwingBars` bars on each side (a swing high likewise), so a swing is only known `minSwingBars` bars after its own
 * bar and the newest bars never draw one before it is confirmed. A divergence is drawn between *consecutive* swings of one
 * kind, which keeps the two points on one clean leg of the move and makes every arrow a thing a reader can check by eye.
 *
 * Pure: bars in, marks out. This is a drawing of the chart, not a rule: filters and strategies have their own RSI
 * divergence (`findRsiDivergence`), which asks for an oversold or overbought start and reads only the latest swing.
 */

/** RSI is Wilder's, over 14 bars, as the chart's own RSI indicator is. */
export const RSI_DIVERGENCE_PERIOD = 14;

/**
 * The swing size a divergence is read with when none is given: 3 bars each side, fewer than the formations' 5, so it reads the shorter
 * swings a divergence is made of. The chart's pattern, and the filter rule of the same reading, both start from it.
 */
export const DEFAULT_DIVERGENCE_SWING_BARS = 3;

/** How far before a window a divergence's earlier swing may sit: a filter asks about the last few sessions, and the earlier swing is older. */
export const DIVERGENCE_REACH_BARS = 100;

/** Bars a divergence found within the last `within` sessions needs to be read: the window, the reach before it, the swings' confirming bars and RSI's warm-up. */
export function divergenceBarsNeeded(swingBars: number, within: number): number {
  return within + DIVERGENCE_REACH_BARS + 2 * swingBars + RSI_DIVERGENCE_PERIOD;
}

export type RsiDivergenceType = 'bullish' | 'bearish';

/** One divergence: its direction, the two swings it joins (the earlier first, on the price's low or high) and RSI at each. */
export interface RsiDivergenceMark {
  type: RsiDivergenceType;
  from: PatternPoint;
  to: PatternPoint;
  fromRsi: number;
  toRsi: number;
}

/** Whether bar `i` is a swing low (or high): strictly beyond the `k` bars each side, all of which must exist. */
function isSwing(bars: readonly PatternBar[], i: number, k: number, low: boolean): boolean {
  if (i - k < 0 || i + k > bars.length - 1) return false;
  const here = low ? bars[i]!.low : bars[i]!.high;
  for (let j = i - k; j <= i + k; j++) {
    if (j === i) continue;
    const other = low ? bars[j]!.low : bars[j]!.high;
    if (low ? other <= here : other >= here) return false;
  }
  return true;
}

/**
 * Every RSI divergence among the last `lookbackBars` bars, oldest first. Only `minSwingBars` (the swing size)
 * and `lookbackBars` are read; the rest of the settings belong to the shapes.
 */
export function detectRsiDivergences(
  bars: readonly PatternBar[],
  settings: Pick<PatternSettings, 'minSwingBars' | 'lookbackBars'>,
): RsiDivergenceMark[] {
  const n = bars.length;
  const k = Math.max(1, Math.floor(settings.minSwingBars));
  if (n < RSI_DIVERGENCE_PERIOD + 2 * k + 2) return [];
  const series = rsi(
    bars.map((bar) => bar.close),
    RSI_DIVERGENCE_PERIOD,
  );
  const start = Math.max(0, n - Math.max(1, Math.floor(settings.lookbackBars)));
  const marks: RsiDivergenceMark[] = [];

  for (const type of ['bullish', 'bearish'] as const) {
    const bull = type === 'bullish';
    // The swings of this kind, with RSI known at each (the first bars have none yet).
    const swings: number[] = [];
    for (let i = start; i < n; i++) {
      if (series[i] != null && isSwing(bars, i, k, bull)) swings.push(i);
    }
    for (let s = 1; s < swings.length; s++) {
      const a = swings[s - 1]!;
      const b = swings[s]!;
      const priceA = bull ? bars[a]!.low : bars[a]!.high;
      const priceB = bull ? bars[b]!.low : bars[b]!.high;
      const rsiA = series[a]!;
      const rsiB = series[b]!;
      const diverges = bull ? priceB < priceA && rsiB > rsiA : priceB > priceA && rsiB < rsiA;
      if (!diverges) continue;
      marks.push({ type, from: { time: bars[a]!.time, price: priceA }, to: { time: bars[b]!.time, price: priceB }, fromRsi: rsiA, toRsi: rsiB });
    }
  }
  return marks.sort((x, y) => x.to.time - y.to.time || x.from.time - y.from.time);
}

/**
 * Whether the chart's RSI divergence of `type` ends within the last `within` sessions of these bars: its later swing is one of them. The
 * earlier swing may be older (see `DIVERGENCE_REACH_BARS`). Nothing here reads past the last bar, and a swing counts only once its `swingBars`
 * confirming bars exist, so the answer is the one the chart gave on that day. This is what a filter rule asks (see `price-action.ts`); the
 * reading itself stays here, with the detector.
 */
export function divergenceWithin(bars: readonly PatternBar[], type: RsiDivergenceType, swingBars: number, within: number): boolean {
  if (bars.length === 0) return false;
  const from = bars[Math.max(0, bars.length - within)]!.time;
  const marks = detectRsiDivergences(bars, { minSwingBars: swingBars, lookbackBars: within + DIVERGENCE_REACH_BARS });
  return marks.some((mark) => mark.type === type && mark.to.time >= from);
}
