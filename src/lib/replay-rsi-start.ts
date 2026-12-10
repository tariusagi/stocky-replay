import { rsi } from '@stocky/indicators';

/**
 * A replay may start where RSI is above or below a level. "RSI at the start" is RSI(14) of the last bar that has closed when the clock
 * starts, on the session's timeframe: so a start `s` qualifies when the bar that opened one step before it, the newest the chart shows,
 * has RSI past the level. The level is strict: below 30 is under 30, not 30.
 */
export interface RsiStart {
  op: 'above' | 'below';
  value: number;
}

export const RSI_START_PERIOD = 14;
/** The level the dialog offers to begin with. */
export const DEFAULT_RSI_START: RsiStart = { op: 'below', value: 30 };
/** Bars read before the first start looked at, so RSI has settled by it (Wilder's average forgets its start in a few dozen bars). */
export const RSI_START_WARMUP_BARS = 150;
/** The most bars looked through for one start: a longer range is read in a window of this many. */
export const RSI_START_MAX_BARS = 150_000;

/** A start rule from anywhere untrusted; null when it is not one (and so none is asked for). */
export function sanitizeRsiStart(value: unknown): RsiStart | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  const op = raw.op === 'above' || raw.op === 'below' ? raw.op : null;
  const level = Number(raw.value);
  if (!op || raw.value === null || raw.value === '' || !Number.isFinite(level) || level <= 0 || level >= 100) return null;
  return { op, value: level };
}

/**
 * The starts in `range` (on a bar boundary, every `step` ms) that meet the rule, earliest first, from bars oldest first. The bars should
 * begin `RSI_START_WARMUP_BARS` before the range, or the first RSI values are not settled.
 */
export function rsiStarts(
  bars: ReadonlyArray<{ time: number; close: number }>,
  step: number,
  range: { min: number; max: number },
  rule: RsiStart,
): number[] {
  const series = rsi(
    bars.map((bar) => bar.close),
    RSI_START_PERIOD,
  );
  const starts: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    const value = series[i];
    if (value == null) continue;
    const start = bars[i]!.time + step;
    if (start < range.min || start > range.max) continue;
    if (rule.op === 'below' ? value < rule.value : value > rule.value) starts.push(start);
  }
  return starts;
}
