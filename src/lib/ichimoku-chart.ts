import { type OHLCV, ichimoku } from '@stocky/indicators';

/**
 * What the chart needs to draw Ichimoku: the five lines on one time axis, and the cloud between the two spans as filled shapes.
 *
 * The spans are drawn ahead of the last bar, so the axis has to be given times that no bar has yet. They are worked out from
 * the bars' own rhythm (`futureBarTimes`), so a daily chart skips the days its market is shut and an intraday one steps by its
 * own bar length; where the market holds a holiday the guess lands on the holiday, and a real bar that arrives later simply
 * brings the next recalculation with it.
 */

/** One run of the cloud between the spans: points where both exist, all on the same side (span A over B, or under it). */
export interface CloudSegment {
  /** Span A above span B: the cloud is bullish, drawn in the up colour. */
  bullish: boolean;
  /** Epoch seconds, as the chart's time axis counts. */
  points: Array<{ time: number; a: number; b: number }>;
}

export interface IchimokuDrawing {
  /** Epoch seconds of every plotted position: the bars', then the future ones the spans run into. */
  times: number[];
  /** Index-aligned with the bars (the first `bars` entries of `times`). */
  tenkan: Array<number | null>;
  kijun: Array<number | null>;
  chikou: Array<number | null>;
  /** One value per entry of `times`: the spans as plotted, the last `displacement` of them beyond the last bar. */
  senkouA: Array<number | null>;
  senkouB: Array<number | null>;
  cloud: CloudSegment[];
}

const HOUR_MS = 3_600_000;

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)]!;
};

/**
 * The times of the `count` bars after the last one, in epoch ms: the typical bar length (the median of the recent gaps) added
 * again and again. A daily or longer bar only lands on weekdays its market has traded on — the UTC weekdays seen among the
 * recent bars — so a stock chart's cloud does not run through Saturdays while a coin's, which trades every day, does.
 */
export function futureBarTimes(times: readonly number[], count: number): number[] {
  if (times.length < 2 || count <= 0) return [];
  const recent = times.slice(-61);
  const gaps: number[] = [];
  for (let i = 1; i < recent.length; i++) {
    const gap = recent[i]! - recent[i - 1]!;
    if (gap > 0) gaps.push(gap);
  }
  const step = median(gaps);
  if (step <= 0) return [];
  const days = new Set(recent.map((time) => new Date(time).getUTCDay()));
  const restricted = step >= 20 * HOUR_MS && days.size < 7;
  const out: number[] = [];
  let at = times[times.length - 1]!;
  while (out.length < count) {
    at += step;
    // Bounded: a restricted set always has a day in it, so this ends within a week of steps.
    for (let guard = 0; restricted && !days.has(new Date(at).getUTCDay()) && guard < 14; guard++) at += step;
    out.push(at);
  }
  return out;
}

/**
 * The cloud as filled shapes: runs of positions where both spans exist, cut wherever span A crosses span B so each run lies on
 * one side, with the crossing itself (found by interpolation) shared by the two runs either side of it.
 */
export function cloudSegments(times: readonly number[], a: ReadonlyArray<number | null>, b: ReadonlyArray<number | null>): CloudSegment[] {
  const segments: CloudSegment[] = [];
  let current: CloudSegment | null = null;
  let previous: { time: number; a: number; b: number } | null = null;
  for (let i = 0; i < times.length; i++) {
    const high = a[i];
    const low = b[i];
    if (high == null || low == null) {
      current = null;
      previous = null;
      continue;
    }
    const point = { time: times[i]!, a: high, b: low };
    const bullish = high >= low;
    if (current && previous && current.bullish !== bullish) {
      // They crossed between the last position and this one: the crossing closes the old run and opens the new.
      const before = previous.a - previous.b;
      const after = point.a - point.b;
      const share = before / (before - after);
      const time = previous.time + share * (point.time - previous.time);
      const value = previous.a + share * (point.a - previous.a);
      const crossing = { time, a: value, b: value };
      current.points.push(crossing);
      current = { bullish, points: [crossing] };
      segments.push(current);
    } else if (!current) {
      current = { bullish, points: [] };
      segments.push(current);
    }
    current.points.push(point);
    previous = point;
  }
  // A run of one point has no area.
  return segments.filter((segment) => segment.points.length >= 2);
}

/** Ichimoku worked out for a chart's bars: the lines and the cloud, on one time axis that runs `displacement` bars past the last bar. */
export function ichimokuDrawing(bars: readonly OHLCV[], params: Record<string, number>): IchimokuDrawing {
  const tenkanPeriod = params.tenkan ?? 9;
  const kijunPeriod = params.kijun ?? 26;
  const senkouPeriod = params.senkou ?? 52;
  const displacement = params.displacement ?? 26;
  const result = ichimoku(bars, tenkanPeriod, kijunPeriod, senkouPeriod, displacement);
  const barTimes = bars.map((bar) => bar.time);
  const ahead = futureBarTimes(barTimes, displacement);
  // Without a rhythm to follow (fewer than two bars) there is nothing to extend the axis with: the spans are cut to the bars.
  const times = [...barTimes, ...ahead].map((ms) => Math.floor(ms / 1000));
  const senkouA = result.senkouA.slice(0, times.length);
  const senkouB = result.senkouB.slice(0, times.length);
  return {
    times,
    tenkan: result.tenkan,
    kijun: result.kijun,
    chikou: result.chikou,
    senkouA,
    senkouB,
    cloud: cloudSegments(times, senkouA, senkouB),
  };
}
