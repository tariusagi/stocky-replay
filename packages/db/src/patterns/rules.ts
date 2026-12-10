import {
  formationInWindow,
  lifeOf,
  patternBarsNeeded,
  patternBreakSeries,
  scanFormations,
} from './detect';
import {
  DEFAULT_PATTERN_SETTINGS,
  PATTERN_DIRECTIONS,
  type PatternBar,
  type PatternDirection,
  type PatternKind,
  type PatternSettings,
  SHAPED_PATTERNS,
  patternAllows,
  sanitizePatternSettings,
} from './types';

/**
 * Chart patterns as rules: the one place a filter's rule, a strategy's condition and the chart agree on what "a pattern"
 * means in a rule.
 *
 * Both engines hand their bars here and nothing else decides: the formations are the detector's (`scanFormations`), and
 * the two things a rule can ask of one are
 *
 *  - `break`: the bar the price reaches the formation's break price (the bot's order fills) — an event, true on that bar
 *    alone, in the direction the rule names;
 *  - `forming`: the formation is recognised, the break price is not reached yet and its order has not expired — a state,
 *    true on every bar the chart would draw it as `forming`. It ignores the direction: a rectangle is forming while either
 *    way out is still pending.
 *
 * Every bar is judged as a chart of that moment would be drawn: the last `lookbackBars` bars up to it, and no later one.
 */

/** What a rule asks of a formation. */
export const PATTERN_RULE_STAGES = ['forming', 'break'] as const;
export type PatternRuleStage = (typeof PATTERN_RULE_STAGES)[number];

export function isPatternRuleStage(value: unknown): value is PatternRuleStage {
  return value === 'forming' || value === 'break';
}

/**
 * The bars on which a formation of this kind is `forming`, as a boolean a bar, in one pass.
 *
 * A formation is forming from the bar it is recognised on until its first order fills, in whichever direction, or its orders
 * expire, whichever is first: the stage `detectPatternStages` gives it at that bar, which the tests check bar by
 * bar. It counts only while it lies inside the window that bar looks back over.
 */
export function patternFormingSeries(bars: readonly PatternBar[], kind: PatternKind, settings: PatternSettings): boolean[] {
  const out = new Array<boolean>(bars.length).fill(false);
  const last = bars.length - 1;
  const needed = patternBarsNeeded(settings);
  for (const formation of scanFormations(bars, [kind], settings)) {
    const lives = PATTERN_DIRECTIONS[kind].flatMap((direction) => {
      const life = lifeOf(formation, direction, bars, settings, last);
      return life && life.armed ? [life] : [];
    });
    if (lives.length === 0) continue;
    const expiry = formation.revealIndex + settings.expiryBars;
    // A formation is confirmed the bar its first order fills, in whichever direction, so it stops forming there: a
    // rectangle that has broken out upward is no longer forming because its way down is still open.
    const firstBreak = lives.reduce<number | null>((best, life) => (life.breakIndex !== null && (best === null || life.breakIndex < best) ? life.breakIndex : best), null);
    for (let at = formation.revealIndex; at <= last && at < expiry; at++) {
      if (firstBreak !== null && at >= firstBreak) break;
      if (formationInWindow(formation, Math.max(0, at + 1 - needed), settings)) out[at] = true;
    }
  }
  return out;
}

/**
 * A rule's answer on every bar: `break` is the bars the price left a formation in `direction`, `forming` the bars a
 * formation of the kind is still waiting for its break. The detector's own series, whoever asks.
 */
export function patternRuleSeries(
  bars: readonly PatternBar[],
  kind: PatternKind,
  direction: PatternDirection,
  stage: PatternRuleStage,
  settings: PatternSettings,
): boolean[] {
  if (stage === 'forming') return patternFormingSeries(bars, kind, settings);
  return patternBreakSeries(bars, kind, direction, settings);
}

/**
 * Whether the LAST of these bars satisfies the rule: the one reading behind the chart's stages, a real-time filter's rule
 * and a strategy's condition of the same name. Only the last `patternBarsNeeded` bars are read, whoever asks.
 */
export function patternRuleOnLast(
  bars: readonly PatternBar[],
  kind: PatternKind,
  direction: PatternDirection,
  stage: PatternRuleStage,
  settings: PatternSettings,
): boolean {
  if (bars.length === 0 || (stage === 'break' && !patternAllows(kind, direction))) return false;
  const needed = patternBarsNeeded(settings);
  const window = bars.length > needed ? bars.slice(bars.length - needed) : bars;
  return patternRuleSeries(window, kind, direction, stage, settings)[window.length - 1] === true;
}

// ------------------------------------------------------------------ the retired swing rule

/** The four formations the retired `swingPattern` rule knew. They are four of the detector's seven, under the same names. */
const LEGACY_SHAPES: readonly string[] = SHAPED_PATTERNS;

/**
 * A `swingPattern` rule as an older version saved it — a double top or bottom, or a head and shoulders (or its inverse), at
 * the `forming` or `confirmed` stage — read as the rule that replaced it: the same formation, by the detector the chart
 * draws, so a saved filter or strategy keeps its meaning and no second reading of a formation survives.
 *
 *  - `forming` stays forming; `confirmed` becomes the break, the day the price goes through the neckline (and is no longer
 *    true on every bar after it);
 *  - its swing strength becomes the detector's swing bars, and the number of sessions the pattern had to begin within
 *    (`bars`, counted in days: the caller converts weeks and months) becomes the look-back;
 *  - its tolerance, a percentage of price, has no counterpart in a detector whose tolerances are a share of the pattern's
 *    height, so the bot's own tolerances are used.
 *
 * Null when it is not a rule the old version could have saved.
 */
export function legacySwingPattern(
  raw: Record<string, unknown>,
  barsInDays: number,
): { pattern: PatternKind; direction: PatternDirection; stage: PatternRuleStage; settings: PatternSettings } | null {
  const shape = typeof raw.shape === 'string' && LEGACY_SHAPES.includes(raw.shape) ? (raw.shape as PatternKind) : null;
  const stage: PatternRuleStage | null = raw.stage === 'forming' ? 'forming' : raw.stage === 'confirmed' ? 'break' : null;
  if (!shape || !stage) return null;
  const direction = PATTERN_DIRECTIONS[shape][0]!;
  const settings = sanitizePatternSettings({
    minSwingBars: Number.isInteger(Number(raw.strength)) && Number(raw.strength) >= 1 && Number(raw.strength) <= 10 ? Number(raw.strength) : DEFAULT_PATTERN_SETTINGS.minSwingBars,
    lookbackBars: Number.isFinite(barsInDays) && barsInDays >= 10 ? barsInDays : DEFAULT_PATTERN_SETTINGS.lookbackBars,
  });
  return { pattern: shape, direction, stage, settings };
}
