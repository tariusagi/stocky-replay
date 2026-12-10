import { type PatternBar, type PatternPoint, type PatternSettings, detectRsiDivergences } from '@stocky/db/pure';

/**
 * RSI divergences as the chart draws them: one pattern each, a single arrow from the earlier swing to the later one, in the
 * pattern shape the price pane already knows how to paint (see `PatternRole` in the price chart). The detection itself is
 * `detectRsiDivergences`; this is only the step from its marks to lines on a chart.
 */
export interface DivergencePattern {
  kind: 'rsiDivergence';
  /** The two swings the arrow joins. */
  touches: 2;
  fromTime: number;
  toTime: number;
  lines: Array<{ from: PatternPoint; to: PatternPoint; role: 'divergenceBullish' | 'divergenceBearish' }>;
}

/** Every divergence on these bars: green for a bullish one (between two lows), red for a bearish one (between two highs). */
export function divergencePatterns(bars: readonly PatternBar[], settings: Pick<PatternSettings, 'minSwingBars' | 'lookbackBars'>): DivergencePattern[] {
  return detectRsiDivergences(bars, settings).map((mark) => ({
    kind: 'rsiDivergence',
    touches: 2,
    fromTime: mark.from.time,
    toTime: mark.to.time,
    lines: [{ from: mark.from, to: mark.to, role: mark.type === 'bullish' ? 'divergenceBullish' : 'divergenceBearish' }],
  }));
}
