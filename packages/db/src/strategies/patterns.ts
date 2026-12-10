import { DEFAULT_PATTERN_SETTINGS, PATTERN_DIRECTIONS, type PatternKind } from '../patterns/types';
import type { Condition } from './types';

/**
 * Chart patterns as sets of rules, to start a filter or a strategy from: the
 * user gets the rules to read and adjust, not a black box. The seven formations
 * the chart draws are one rule each, a pattern that is forming, read by the
 * chart's own detector (`patterns/rules.ts`), so a rule set started from one is
 * the formation the chart shows. The two that have no formation behind them —
 * the symmetrical triangle and the higher-low pullback — stay sets of swing rules.
 */
export const CHART_PATTERN_IDS = [
  'ascendingTriangle',
  'descendingTriangle',
  'symmetricalTriangle',
  'rectangle',
  'doubleBottom',
  'doubleTop',
  'headShoulders',
  'inverseHeadShoulders',
  'higherLowPullback',
] as const;

export type ChartPatternId = (typeof CHART_PATTERN_IDS)[number];

/** Bars either side that make a swing, and how recently a pattern's swings must have formed. */
const STRENGTH = 3;
const RECENT = 60;

const recent = (swing: 'high' | 'low'): Condition => ({ kind: 'swingRecent', swing, bars: RECENT, strength: STRENGTH });
const compare = (swing: 'high' | 'low', how: 'higher' | 'lower' | 'similar', tolerancePct = 1.5): Condition => ({
  kind: 'swingCompare',
  swing,
  compare: how,
  tolerancePct,
  strength: STRENGTH,
});
const vsSwing = (swing: 'high' | 'low', side: 'below' | 'above', minPct: number, maxPct: number): Condition => ({
  kind: 'priceVsSwing',
  swing,
  which: 'last',
  side,
  minPct,
  maxPct,
  strength: STRENGTH,
});
/** A formation the chart draws, as a rule: recognised and still waiting for its break, on the detector's own settings. */
const forming = (pattern: PatternKind): Condition => ({
  kind: 'chartPattern',
  pattern,
  direction: PATTERN_DIRECTIONS[pattern][0]!,
  stage: 'forming',
  settings: { ...DEFAULT_PATTERN_SETTINGS },
});

/** A pattern's rules, fresh copies to change. */
export function chartPatternRules(id: ChartPatternId): Condition[] {
  switch (id) {
    case 'ascendingTriangle':
    case 'descendingTriangle':
    case 'rectangle':
    case 'doubleBottom':
    case 'doubleTop':
    case 'headShoulders':
    case 'inverseHeadShoulders':
      return [forming(id)];
    case 'symmetricalTriangle':
      // Lower highs and higher lows, the swings narrowing.
      return [compare('high', 'lower'), compare('low', 'higher'), { kind: 'swingRange', op: 'below', pct: 100, strength: STRENGTH }, recent('low'), recent('high')];
    case 'higherLowPullback':
      // Higher highs and lows, the price pulled back from the last high and still over the last low.
      return [{ kind: 'swingTrend', trend: 'up', swings: 2, strength: STRENGTH }, vsSwing('high', 'below', 2, 10), vsSwing('low', 'above', 0, 100), recent('high')];
  }
}
