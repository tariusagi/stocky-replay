import { rsi } from '@stocky/indicators';
import { DIVERGENCE_REACH_BARS, RSI_DIVERGENCE_PERIOD } from './divergence';

/** What the rule reads of a bar: the chart's candles and the strategy bars both have these. */
export interface DeepDivergenceBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/**
 * Deep RSI divergence: a bullish RSI divergence after a deep fall, confirmed by two up bars on rising volume.
 *
 *  - Two swing lows in a row, the earlier (P, the second last low) and the last (A). A's low is lower than P's, while RSI(14) at A is
 *    higher than at P: the fall is losing force.
 *  - P's low is at least `dropPct` % under the highest high of the `highWeeks` weeks up to P (5 sessions a week): the fall was deep.
 *  - RSI at P is under `priorRsi`, and at A under `lastRsi`: both lows are oversold.
 *  - P is a swing low as the chart reads one: its low strictly under the lows of `swingBars` bars on each side. A is strictly under the
 *    lows of the `swingBars` bars before it; after it, B and C stand for the bars that would confirm it.
 *  - B, the bar after A, is an up bar (closes above its open) closing above A's close, on at least `volumeRatio` times A's volume.
 *  - C, the bar after B, is an up bar too (above its open and above B's close), on a volume higher than B's: the divergence is confirmed.
 *
 * The rule holds when C is among the last `within` sessions. Nothing reads past the last bar given, so the answer is the one the chart
 * gave on that day.
 */
export interface DeepDivergenceSettings {
  /** How far P's low is under the high, in %, at least. */
  dropPct: number;
  /** The weeks the high is read over, up to P. */
  highWeeks: number;
  /** RSI at P under this. */
  priorRsi: number;
  /** RSI at A under this. */
  lastRsi: number;
  /** The swing size: bars each side of a swing low. */
  swingBars: number;
  /** B's volume against A's, at least. */
  volumeRatio: number;
  /** C among the last this many sessions. */
  within: number;
}

export const DEEP_DIVERGENCE_DEFAULTS: DeepDivergenceSettings = {
  dropPct: 30,
  highWeeks: 52,
  priorRsi: 25,
  lastRsi: 30,
  swingBars: 5,
  volumeRatio: 1.5,
  within: 5,
};

/** Sessions in a week, for the high's window. */
const SESSIONS_PER_WEEK = 5;

/** Bars the rule needs: the window, the reach back to P, P's high window and swing bars, and RSI's warm-up. */
export function deepDivergenceBarsNeeded(settings: Pick<DeepDivergenceSettings, 'highWeeks' | 'swingBars' | 'within'>): number {
  return settings.within + DIVERGENCE_REACH_BARS + settings.highWeeks * SESSIONS_PER_WEEK + 2 * settings.swingBars + RSI_DIVERGENCE_PERIOD + 2;
}

/** One deep divergence found: the bars of P, A, B and C (indexes into the bars given) and RSI at P and A. */
export interface DeepDivergence {
  prior: number;
  last: number;
  b: number;
  c: number;
  priorRsi: number;
  lastRsi: number;
  high: number;
}

/** Whether bar `i`'s low is strictly under the lows of the `k` bars before it (and, when `after`, the `k` after it, all of which must exist). */
function lowBeyond(bars: readonly DeepDivergenceBar[], i: number, k: number, after: boolean): boolean {
  if (i - k < 0) return false;
  if (after && i + k > bars.length - 1) return false;
  const here = bars[i]!.low;
  const end = after ? i + k : i - 1;
  for (let j = i - k; j <= end; j++) {
    if (j !== i && bars[j]!.low <= here) return false;
  }
  return true;
}

/** The deep divergence whose C is the given bar; null when there is none. */
function deepDivergenceAt(
  bars: readonly DeepDivergenceBar[],
  series: ReadonlyArray<number | null>,
  c: number,
  s: DeepDivergenceSettings,
): DeepDivergence | null {
  const b = c - 1;
  const a = c - 2;
  if (a < 0) return null;
  const A = bars[a]!;
  const B = bars[b]!;
  const C = bars[c]!;
  // B: an up bar closing above A, on at least `volumeRatio` times A's volume.
  if (!(B.close > B.open && B.close > A.close && A.volume > 0 && B.volume >= s.volumeRatio * A.volume)) return null;
  // C: an up bar closing above B, on more volume than B.
  if (!(C.close > C.open && C.close > B.close && C.volume > B.volume)) return null;
  // A: a low under the swing bars before it, and under B's and C's.
  const k = Math.max(1, Math.floor(s.swingBars));
  if (!lowBeyond(bars, a, k, false) || !(B.low > A.low && C.low > A.low)) return null;
  const rsiA = series[a];
  if (rsiA == null || !(rsiA < s.lastRsi)) return null;
  // P: the swing low just before A (its confirming bars may reach A).
  let p = -1;
  for (let i = a - 1; i >= Math.max(0, a - DIVERGENCE_REACH_BARS); i--) {
    if (lowBeyond(bars, i, k, true)) {
      p = i;
      break;
    }
  }
  if (p < 0) return null;
  const P = bars[p]!;
  const rsiP = series[p];
  if (rsiP == null || !(rsiP < s.priorRsi)) return null;
  // The divergence: a lower low on a higher RSI.
  if (!(A.low < P.low && rsiA > rsiP)) return null;
  // The fall: P's low at least `dropPct` % under the high of the weeks up to P.
  let high = -Infinity;
  for (let i = Math.max(0, p - s.highWeeks * SESSIONS_PER_WEEK + 1); i <= p; i++) high = Math.max(high, bars[i]!.high);
  if (!(high > 0) || (high - P.low) / high * 100 < s.dropPct) return null;
  return { prior: p, last: a, b, c, priorRsi: rsiP, lastRsi: rsiA, high };
}

/** The latest deep divergence whose C is among the last `within` bars; null when there is none. */
export function findDeepDivergence(bars: readonly DeepDivergenceBar[], settings: DeepDivergenceSettings): DeepDivergence | null {
  const n = bars.length;
  if (n < RSI_DIVERGENCE_PERIOD + 3) return null;
  const series = rsi(
    bars.map((bar) => bar.close),
    RSI_DIVERGENCE_PERIOD,
  );
  const within = Math.max(1, Math.floor(settings.within));
  for (let c = n - 1; c >= Math.max(2, n - within); c--) {
    const found = deepDivergenceAt(bars, series, c, settings);
    if (found) return found;
  }
  return null;
}

/** Whether a deep divergence is confirmed (its C bar) within the last `within` sessions. */
export function deepDivergenceWithin(bars: readonly DeepDivergenceBar[], settings: DeepDivergenceSettings): boolean {
  return findDeepDivergence(bars, settings) !== null;
}
