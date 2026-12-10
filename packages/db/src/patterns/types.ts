import type { ChartPatternId } from '../strategies/patterns';

/**
 * Chart formations found on a symbol's bars, for a chart to draw.
 *
 * The detector reads the same seven formations, with the same geometry and tolerances, as the author's MetaTrader 5
 * pattern bot (UziPatternBot) and its validated Python model: fractal swings reduced to a strictly alternating
 * high/low sequence, and a formation whenever the last few swings fit one of the shapes. It no longer shares code with
 * the strategy library's swing rules (`strategies/swings.ts`), which keep their own tolerances.
 *
 * Everything is pure: bars in, lines out. Nothing is stored, and nothing here knows about a user.
 */

/** The formations this module can find, in the order a menu lists them. */
export const PATTERN_KINDS = [
  'rectangle',
  'ascendingTriangle',
  'descendingTriangle',
  'headShoulders',
  'inverseHeadShoulders',
  'doubleBottom',
  'doubleTop',
] as const satisfies readonly ChartPatternId[];

export type PatternKind = (typeof PATTERN_KINDS)[number];

/**
 * The four whose level is a neckline between swings: a double top or bottom, a head and shoulders or its inverse. The
 * other three (the rectangle and the two triangles) have flat sides instead. All seven are read from the same swings.
 */
export const SHAPED_PATTERNS = ['headShoulders', 'inverseHeadShoulders', 'doubleBottom', 'doubleTop'] as const satisfies readonly PatternKind[];

export function isShapedPattern(kind: PatternKind): boolean {
  return (SHAPED_PATTERNS as readonly string[]).includes(kind);
}

/**
 * What a reader can tune about a pattern, one set per pattern on a chart.
 *
 * The detector follows the author's MetaTrader 5 pattern bot (UziPatternBot) and its validated Python model, so these are
 * that bot's inputs under their Stocky names, with the bot's own defaults:
 *
 *  - the swing definition (`minSwingBars`): a fractal, strictly higher (lower) than this many bars each side;
 *  - the shape tolerances, each a percentage of the pattern's own height (`flatTolerancePct`, `shoulderTolerancePct`,
 *    `doubleTolerancePct`);
 *  - an optional noise filter on the height (`minHeightPct`, off at 0);
 *  - the break model: a formation breaks when the price reaches its level plus or minus `entryOffsetPct` of its height,
 *    within `expiryBars` bars of the formation being recognised;
 *  - the window (`lookbackBars`): how many of the most recent bars are scanned.
 *
 * Settings the earlier detector had — touches a level needs, the tallest box, the same-level threshold in percent of
 * price — describe a different detector and are gone; a saved pattern that still carries them keeps working (they are
 * dropped on the way in, see `sanitizePatternSettings`).
 */
export interface PatternSettings {
  /** Bars each side a swing point must strictly top (or bottom) before it counts as one. The bot's `InpSwingDepth`. */
  minSwingBars: number;
  /** How far apart the two points of a "flat" side may be, in % of the pattern's height. `InpFlatLineTolPct`. */
  flatTolerancePct: number;
  /** How far apart a head and shoulders' two shoulders may be, in % of its height. `InpShoulderSymTolPct`. */
  shoulderTolerancePct: number;
  /** How far apart a double top's (or bottom's) two peaks may be, in % of its height. `InpDoubleTopBotTolPct`. */
  doubleTolerancePct: number;
  /**
   * The smallest pattern worth reading, as its height in % of the price of its swings (their average). 0 is off, which is
   * what the bot's Python model does for a stock: the bot's own `InpMinPatternHeightPts` is a count of points and has no
   * meaning across a market of different prices, so this is the same noise filter on a scale that does.
   */
  minHeightPct: number;
  /** The break price sits this far past the level, in % of the pattern's height. `InpEntryOffsetPct`. */
  entryOffsetPct: number;
  /** How many bars after a pattern is recognised the price may still reach the break price. `InpPendingExpiryBars`. */
  expiryBars: number;
  /** How many bars back from the right edge the scan looks. (The bot scans 500; the chart's default is 200.) */
  lookbackBars: number;
}

/** The bot's defaults, and the issue's 200 bars back. */
export const DEFAULT_PATTERN_SETTINGS: PatternSettings = {
  minSwingBars: 5,
  flatTolerancePct: 10,
  shoulderTolerancePct: 15,
  doubleTolerancePct: 10,
  minHeightPct: 0,
  entryOffsetPct: 10,
  expiryBars: 20,
  lookbackBars: 200,
};

/** What each setting may be: a whole number or not, the most it is kept to, and whether 0 is a value (an off switch) or nonsense. */
export const PATTERN_SETTING_LIMITS: Record<keyof PatternSettings, { whole: boolean; max: number; zero: boolean }> = {
  minSwingBars: { whole: true, max: 50, zero: false },
  flatTolerancePct: { whole: false, max: 1000, zero: false },
  shoulderTolerancePct: { whole: false, max: 1000, zero: false },
  doubleTolerancePct: { whole: false, max: 1000, zero: false },
  minHeightPct: { whole: false, max: 1000, zero: true },
  entryOffsetPct: { whole: false, max: 1000, zero: true },
  expiryBars: { whole: true, max: 1000, zero: false },
  lookbackBars: { whole: true, max: 5000, zero: false },
};

/**
 * Settings made safe, field by field: a value that is not a number in range falls back to its default, a count of bars
 * is whole, and a value past the top of its range is held there. Keys the detector does not have — the retired settings
 * of earlier versions among them — are dropped, and keys that are missing take their defaults, so a pattern saved by an
 * older version parses into the current shape.
 */
export function sanitizePatternSettings(value: unknown, defaults: PatternSettings = DEFAULT_PATTERN_SETTINGS): PatternSettings {
  const raw = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const out = { ...defaults };
  for (const key of Object.keys(PATTERN_SETTING_LIMITS) as Array<keyof PatternSettings>) {
    const limit = PATTERN_SETTING_LIMITS[key];
    // Only a number or a numeric string counts: null, an empty string and the like are "not given", not zero.
    const given = raw[key];
    if (given === undefined || given === null || (typeof given === 'string' && given.trim() === '') || typeof given === 'boolean') continue;
    const candidate = Number(given);
    if (!Number.isFinite(candidate)) continue;
    const rounded = limit.whole ? Math.round(candidate) : candidate;
    if (rounded < 0 || (rounded === 0 && !limit.zero)) continue;
    out[key] = Math.min(rounded, limit.max);
  }
  return out;
}

/** What the detector reads of a bar. The chart's candles satisfy this as they are. */
export interface PatternBar {
  time: number;
  high: number;
  low: number;
  close: number;
  open?: number;
}

/** A point on the chart: where and at what price. */
export interface PatternPoint {
  time: number;
  price: number;
}

/** One line of a pattern: what a chart draws. */
export interface PatternLine {
  from: PatternPoint;
  to: PatternPoint;
  /**
   * `swing`: one leg of the zigzag joining the formation's own swing points. `level`: a flat side the price coils
   * between (a rectangle's resistance and support, a triangle's flat side). `neckline`: the line a shape breaks through.
   * `slope` is no longer produced (the swing legs draw a triangle's sloped side) but a chart still draws one.
   */
  role: 'swing' | 'level' | 'slope' | 'neckline';
}

/** A formation found on the bars, as the lines that draw it. */
export interface DetectedPattern {
  kind: PatternKind;
  /** How many swings touched the boundary that made it. */
  touches: number;
  /** The stretch it spans, so a caller can read it as recent or old. */
  fromTime: number;
  toTime: number;
  lines: PatternLine[];
}

/**
 * How far along a formation is, as the bot's model reads it. A formation is recognised on the bar its last swing is
 * confirmed (`minSwingBars` bars after it); from then on the price may reach its break price (the level plus or minus
 * `entryOffsetPct` of the height, in the direction asked for) for `expiryBars` bars:
 *
 *  - `forming`: recognised, the break price not yet reached, and there is still time for it to be.
 *  - `confirmed`: the price reached the break price within the time allowed. The bar it did so on is the break, and
 *    it is the one bar a filter rule or a strategy condition fires on.
 *  - `expired`: the time ran out without the break price being reached, or the price was already past it when the
 *    formation was recognised (the bot places no order then). Nothing fires for it, ever.
 *
 * A rectangle has two directions and so two answers; its stage is `confirmed` when either broke, else `forming` while
 * either can still, else `expired` (`StagedPattern.breaks` has the bar of each direction).
 */
export type PatternStage = 'forming' | 'confirmed' | 'expired';

/**
 * Which way the price leaves a formation, which is what a rule fires on: `up` through the boundary above it, `down`
 * through the boundary below. A rectangle has both; an ascending triangle only above (its flat side is the top) and a
 * descending one only below; a head and shoulders only below (its neckline sits under the price) and an inverse one only
 * above. A double bottom's own confirmation IS the close up through its neckline and a double top's the close down
 * through it, so the two are rules like the rest rather than a separate "it was confirmed".
 */
export type PatternDirection = 'up' | 'down';

/** The two directions as a list, in the order a menu offers them, for the validators that pick one. */
export const PATTERN_DIRECTION_VALUES = ['up', 'down'] as const satisfies readonly PatternDirection[];

/**
 * The directions each kind can be ruled on, in the order a menu lists them. The pairs are the whole vocabulary of the
 * filter and strategy rules — the eight named rules of the issue.
 */
export const PATTERN_DIRECTIONS: Record<PatternKind, readonly PatternDirection[]> = {
  rectangle: ['up', 'down'],
  ascendingTriangle: ['up'],
  descendingTriangle: ['down'],
  headShoulders: ['down'],
  inverseHeadShoulders: ['up'],
  doubleBottom: ['up'],
  doubleTop: ['down'],
};

export function isPatternDirection(value: unknown): value is PatternDirection {
  return value === 'up' || value === 'down';
}

/** Whether this kind can be ruled on in this direction: the pairs `PATTERN_DIRECTIONS` allows, and nothing else. */
export function patternAllows(kind: PatternKind, direction: PatternDirection): boolean {
  return PATTERN_DIRECTIONS[kind].includes(direction);
}
