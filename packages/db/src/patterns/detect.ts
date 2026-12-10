import {
  type DetectedPattern,
  type PatternBar,
  type PatternDirection,
  type PatternKind,
  type PatternLine,
  type PatternSettings,
  type PatternStage,
  PATTERN_DIRECTIONS,
  patternAllows,
} from './types';

/**
 * Finding chart formations on a symbol's bars, and handing back the lines that draw them.
 *
 * This is the detector of the author's MetaTrader 5 pattern bot (UziPatternBot) and of its validated Python model
 * (`backtest_best_settings.py`), carried over rule for rule so that Stocky draws, and a filter or a strategy fires on,
 * exactly the formations the bot sees:
 *
 *  1. Swings. A bar is a swing high when its high is STRICTLY greater than the highs of `minSwingBars` bars each side
 *     (a swing low likewise with lows; one bar can be both). The swings are taken oldest to newest — a high before a low
 *     when one bar is both — and reduced to a strictly alternating high/low sequence by keeping, among consecutive
 *     swings of the same type, the most extreme (the earlier one on a tie).
 *  2. Reveal timing. A swing is only known once its `minSwingBars` confirming bars exist, so the sequence is built in
 *     time order, a swing joining it that many bars after its own bar. A formation is recognised on the bar its LAST
 *     swing joins the sequence (or replaces the one before it), and only the last few swings are looked at then.
 *  3. Shapes, on the last k swings of the sequence: head and shoulders and its inverse (5), ascending and descending
 *     triangles (4), the rectangle (4, both ways of starting), the double top and the double bottom (3). Each has the
 *     bot's geometry, tolerances and arithmetic (see the functions below). A formation is counted once, by its last
 *     swing's bar.
 *  4. The break. The bot trades a recognised formation with a pending stop order at the formation's level plus (below:
 *     minus) `entryOffsetPct` of its height, valid for `expiryBars` bars, and skips it when the price is already past
 *     that entry on the bar it is recognised. The "break" of a formation here is that order's fill: the first bar
 *     within the expiry on which the price reaches the entry. See `lifeOf`.
 *
 * What is NOT carried over, because it is trading and not pattern recognition: the bot's SMA(100) trend filter, its
 * one-position-per-direction gate, its intraday end-of-day sweep, the stops, the sizing and the exits (the counter-pattern
 * exit is why the bot also recognises double tops and bottoms; here they are formations like the rest).
 *
 * Only the last `lookbackBars` bars are read. Within that window the result is the bot's own, to the last formation.
 */

/** A swing point of a formation: the bar it sits on, in the bars the reading was given, and its price. */
export interface PatternSwing {
  index: number;
  price: number;
  isHigh: boolean;
}

/**
 * A swing in the alternating sequence. It stands for a run of same-type swings (the most extreme of them); `before` and
 * `runEnd` say where that run sits among the swings, which is what lets a reading made on a window be told from one made
 * on all the history (see `formationInWindow`).
 */
interface SequenceSwing extends PatternSwing {
  /** Bar of the last swing of the run before this one's, of the other type; -1 when this run is the first there is. */
  before: number;
  /** Bar of the last swing of this run so far (the run is closed once the next swing, of the other type, arrives). */
  runEnd: number;
}

/**
 * A formation as the shapes find it, before any question of whether the price has broken it: its swings, its height and
 * the level a break through is judged against, one level a direction.
 */
export interface Formation {
  kind: PatternKind;
  /** The last k swings, oldest first. */
  swings: readonly PatternSwing[];
  /** The bar of the last swing: how a formation is told from another, and counted once. */
  keyIndex: number;
  /** The bar the formation is recognised on: its last swing's bar plus `minSwingBars`. */
  revealIndex: number;
  /** The bar of the last swing before the first swing's run, of the other type, or -1: see `formationInWindow`. */
  anchor: number;
  height: number;
  /**
   * The level to break through in each direction: a head and shoulders' (or a double's) neckline, a triangle's flat side,
   * and a rectangle's resistance (up) and support (down). The EA's `level`.
   */
  levels: Partial<Record<PatternDirection, number>>;
}

// ---------------------------------------------------------------- shapes

/** The tail of the sequence: `tail(seq, 1)` is the newest swing. */
const at = (seq: readonly SequenceSwing[], back: number): SequenceSwing => seq[seq.length - back]!;

const plain = (swings: readonly SequenceSwing[]): PatternSwing[] => swings.map(({ index, price, isHigh }) => ({ index, price, isHigh }));

function make(
  kind: PatternKind,
  swings: readonly SequenceSwing[],
  height: number,
  levels: Partial<Record<PatternDirection, number>>,
  settings: PatternSettings,
): Formation | null {
  // The optional noise filter, on a scale that means the same across prices: the height as a percentage of the swings' own
  // average price. Off at 0, and then nothing here can change what the bot finds.
  if (settings.minHeightPct > 0) {
    const mean = swings.reduce((sum, swing) => sum + swing.price, 0) / swings.length;
    if (!(mean > 0) || (height / mean) * 100 < settings.minHeightPct) return null;
  }
  const last = swings[swings.length - 1]!;
  return {
    kind,
    swings: plain(swings),
    keyIndex: last.index,
    revealIndex: last.index + settings.minSwingBars,
    anchor: swings[0]!.before,
    height,
    levels,
  };
}

/** Head and shoulders (tops: LS, N1, Head, N2, RS) or, inverse, the same upside down: `ShapeHS`. */
function headShoulders(seq: readonly SequenceSwing[], inverse: boolean, settings: PatternSettings): Formation | null {
  if (seq.length < 5) return null;
  const [i1, i2, i3, i4, i5] = [at(seq, 5), at(seq, 4), at(seq, 3), at(seq, 2), at(seq, 1)] as const;
  const shape = inverse
    ? !i1.isHigh && i2.isHigh && !i3.isHigh && i4.isHigh && !i5.isHigh
    : i1.isHigh && !i2.isHigh && i3.isHigh && !i4.isHigh && i5.isHigh;
  if (!shape) return null;
  const ls = i1.price;
  const n1 = i2.price;
  const head = i3.price;
  const n2 = i4.price;
  const rs = i5.price;
  if (inverse ? !(head < ls && head < rs) : !(head > ls && head > rs)) return null;
  const level = (n1 + n2) / 2.0;
  const height = inverse ? level - head : head - level;
  if (height <= 0) return null;
  if (Math.abs(n1 - n2) > (settings.flatTolerancePct / 100.0) * height) return null;
  if (Math.abs(ls - rs) > (settings.shoulderTolerancePct / 100.0) * height) return null;
  return make(inverse ? 'inverseHeadShoulders' : 'headShoulders', [i1, i2, i3, i4, i5], height, (inverse ? { up: level } : { down: level }), settings);
}

/** Ascending (flat top, rising lows) or descending (flat bottom, falling highs) triangle: `ShapeTriangle`. */
function triangle(seq: readonly SequenceSwing[], ascending: boolean, settings: PatternSettings): Formation | null {
  if (seq.length < 4) return null;
  const [i1, i2, i3, i4] = [at(seq, 4), at(seq, 3), at(seq, 2), at(seq, 1)] as const;
  const shape = ascending ? i1.isHigh && !i2.isHigh && i3.isHigh && !i4.isHigh : !i1.isHigh && i2.isHigh && !i3.isHigh && i4.isHigh;
  if (!shape) return null;
  const [p1, p2, p3, p4] = [i1.price, i2.price, i3.price, i4.price];
  let level: number;
  let height: number;
  if (ascending) {
    if (!(p4 > p2)) return null;
    const avgRes = (p1 + p3) / 2.0;
    const baseline = Math.min(p2, p4);
    const tol = (settings.flatTolerancePct / 100.0) * Math.abs(avgRes - baseline);
    if (Math.abs(p1 - p3) > tol) return null;
    level = avgRes;
    height = avgRes - baseline;
  } else {
    if (!(p4 < p2)) return null;
    const avgSup = (p1 + p3) / 2.0;
    const topline = Math.max(p2, p4);
    const tol = (settings.flatTolerancePct / 100.0) * Math.abs(topline - avgSup);
    if (Math.abs(p1 - p3) > tol) return null;
    level = avgSup;
    height = topline - avgSup;
  }
  if (height <= 0) return null;
  return make(ascending ? 'ascendingTriangle' : 'descendingTriangle', [i1, i2, i3, i4], height, (ascending ? { up: level } : { down: level }), settings);
}

/**
 * The rectangle: both sides flat. Of its two ways of starting only the one that matches the tail of the sequence can
 * fit, so there is one formation, and it breaks either way: up through the resistance, down through the support.
 * `ShapeRectangle`.
 */
function rectangle(seq: readonly SequenceSwing[], settings: PatternSettings): Formation | null {
  if (seq.length < 4) return null;
  const [i1, i2, i3, i4] = [at(seq, 4), at(seq, 3), at(seq, 2), at(seq, 1)] as const;
  const startWithHigh = i1.isHigh;
  const shape = startWithHigh ? i1.isHigh && !i2.isHigh && i3.isHigh && !i4.isHigh : !i1.isHigh && i2.isHigh && !i3.isHigh && i4.isHigh;
  if (!shape) return null;
  const [resistanceA, resistanceB, supportA, supportB] = startWithHigh
    ? [i1.price, i3.price, i2.price, i4.price]
    : [i2.price, i4.price, i1.price, i3.price];
  const resistance = (resistanceA + resistanceB) / 2.0;
  const support = (supportA + supportB) / 2.0;
  const height = resistance - support;
  if (height <= 0) return null;
  const tol = (settings.flatTolerancePct / 100.0) * height;
  if (Math.abs(resistanceA - resistanceB) > tol) return null;
  if (Math.abs(supportA - supportB) > tol) return null;
  return make('rectangle', [i1, i2, i3, i4], height, { up: resistance, down: support }, settings);
}

/** Double top (High, Low, High; level the trough) or double bottom (Low, High, Low; level the peak): `ShapeDouble*`. */
function double(seq: readonly SequenceSwing[], top: boolean, settings: PatternSettings): Formation | null {
  if (seq.length < 3) return null;
  const [i1, i2, i3] = [at(seq, 3), at(seq, 2), at(seq, 1)] as const;
  const shape = top ? i1.isHigh && !i2.isHigh && i3.isHigh : !i1.isHigh && i2.isHigh && !i3.isHigh;
  if (!shape) return null;
  const [a, between, b] = [i1.price, i2.price, i3.price];
  const height = top ? (a + b) / 2.0 - between : between - (a + b) / 2.0;
  if (height <= 0) return null;
  if (Math.abs(a - b) > (settings.doubleTolerancePct / 100.0) * height) return null;
  return make(top ? 'doubleTop' : 'doubleBottom', [i1, i2, i3], height, (top ? { down: between } : { up: between }), settings);
}

/** The shapes of a kind, tried on the tail of the sequence. */
function shapeOf(seq: readonly SequenceSwing[], kind: PatternKind, settings: PatternSettings): Formation | null {
  switch (kind) {
    case 'headShoulders':
      return headShoulders(seq, false, settings);
    case 'inverseHeadShoulders':
      return headShoulders(seq, true, settings);
    case 'ascendingTriangle':
      return triangle(seq, true, settings);
    case 'descendingTriangle':
      return triangle(seq, false, settings);
    case 'rectangle':
      return rectangle(seq, settings);
    case 'doubleTop':
      return double(seq, true, settings);
    case 'doubleBottom':
      return double(seq, false, settings);
  }
}

// ---------------------------------------------------------------- scan

/**
 * Every formation of these kinds in the bars, in the order they are recognised, found in one pass over the bars in time
 * order: the alternating sequence is kept up as each swing is revealed, and the shapes are tried on its tail whenever
 * something was revealed, exactly as the bot's model does bar by bar. The cost is the bars times the swing depth.
 *
 * The bars are read from their first to their last as given; windowing is the caller's, with `formationInWindow`.
 */
export function scanFormations(bars: readonly PatternBar[], kinds: readonly PatternKind[], settings: PatternSettings): Formation[] {
  const depth = settings.minSwingBars;
  const count = bars.length;
  const found: Formation[] = [];
  if (count < depth * 2 + 1) return found;
  const seq: SequenceSwing[] = [];
  const seen = new Set<string>();

  /** Joins the sequence as the bot does: a swing of the type the sequence ends on replaces it only when more extreme. */
  const reveal = (index: number, price: number, isHigh: boolean): void => {
    const tail = seq[seq.length - 1];
    if (tail && tail.isHigh === isHigh) {
      tail.runEnd = index;
      if (isHigh ? price > tail.price : price < tail.price) seq[seq.length - 1] = { index, price, isHigh, before: tail.before, runEnd: index };
      return;
    }
    seq.push({ index, price, isHigh, before: tail ? tail.runEnd : -1, runEnd: index });
  };

  // The bar `now` reveals the swing at `now - depth`, whose confirming bars are the `depth` after it.
  for (let now = depth * 2; now < count; now++) {
    const index = now - depth;
    const bar = bars[index]!;
    let high = true;
    let low = true;
    for (let k = 1; k <= depth && (high || low); k++) {
      const before = bars[index - k]!;
      const after = bars[index + k]!;
      if (before.high >= bar.high || after.high >= bar.high) high = false;
      if (before.low <= bar.low || after.low <= bar.low) low = false;
    }
    if (!high && !low) continue;
    if (high) reveal(index, bar.high, true);
    if (low) reveal(index, bar.low, false);
    for (const kind of kinds) {
      const formation = shapeOf(seq, kind, settings);
      if (!formation) continue;
      const key = `${kind}:${formation.keyIndex}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(formation);
    }
  }
  return found;
}

/**
 * Whether a formation is part of the reading of a window that begins at `start`.
 *
 * A window cannot tell swings in its first `minSwingBars` bars (they have no bars before them), and a run of same-type
 * swings that reaches back into them would stand for a different, less extreme swing in the window than in the history.
 * So a formation belongs to the window only when the swing before its first swing's run was itself seen inside it: then
 * the run is whole, and the reading is the same on the window alone as on all the history before it — which is what lets
 * a series of breaks be read in one pass and still be what each bar's own window would say. It costs a formation whose
 * first swing is the first one the window has.
 */
export function formationInWindow(formation: Formation, start: number, settings: PatternSettings): boolean {
  return formation.anchor >= start + settings.minSwingBars;
}

// ---------------------------------------------------------------- the break

/** The price a break of a formation in this direction is judged against: its level, offset by `entryOffsetPct` of its height. */
export function formationEntry(formation: Formation, direction: PatternDirection, settings: PatternSettings): number | null {
  const level = formation.levels[direction];
  if (level === undefined) return null;
  const offset = (settings.entryOffsetPct / 100.0) * formation.height;
  return direction === 'up' ? level + offset : level - offset;
}

/** What became of one formation in one direction, judged on the bars up to `last`. */
export interface FormationLife {
  /** The break price. */
  entry: number;
  /**
   * Whether the bot would have placed its order: the break price is still ahead of the close of the bar the formation was
   * recognised on. When it is not, the price had already gone through, and nothing fires for the formation.
   */
  armed: boolean;
  /** The first bar within the expiry on which the price reached the break price, or null. */
  breakIndex: number | null;
}

/**
 * The bot's order, followed on the bars: placed on the bar the formation is recognised on when the break price is ahead
 * of that bar's close, filled on the first of the next `expiryBars` bars whose high (low, going down) reaches it. A
 * bar is the break at most once, since the order fills once; nothing before the order is placed or after it expires can
 * be a break, which is what keeps a break from firing long after the structure ended.
 */
export function lifeOf(
  formation: Formation,
  direction: PatternDirection,
  bars: readonly PatternBar[],
  settings: PatternSettings,
  last: number = bars.length - 1,
): FormationLife | null {
  const entry = formationEntry(formation, direction, settings);
  if (entry === null || formation.revealIndex > last) return null;
  const close = bars[formation.revealIndex]!.close;
  const armed = direction === 'up' ? entry > close : entry < close;
  let breakIndex: number | null = null;
  if (armed) {
    const end = Math.min(last, formation.revealIndex + settings.expiryBars);
    for (let at = formation.revealIndex + 1; at <= end; at++) {
      if (direction === 'up' ? bars[at]!.high >= entry : bars[at]!.low <= entry) {
        breakIndex = at;
        break;
      }
    }
  }
  return { entry, armed, breakIndex };
}

/** The bars one reading needs: the window it scans. Everything the shapes need — the swings, their confirming bars — is inside it. */
export function patternBarsNeeded(settings: PatternSettings): number {
  return settings.lookbackBars;
}

/**
 * The bars at which the price broke out of — or fell out of — a formation of this kind and direction, as a boolean a bar:
 * a rule fires the day the price reaches the formation's break price, and a strategy enters there.
 *
 * Each bar is judged as a chart of that moment would be drawn — the last `lookbackBars` bars up to it and no later one —
 * so nothing here sees the future, and the whole series is one pass over the bars: a formation is only a break at the
 * bar its order fills on, and it is counted there if it lies inside the window that bar looks back over.
 */
export function patternBreakSeries(
  bars: readonly PatternBar[],
  kind: PatternKind,
  direction: PatternDirection,
  settings: PatternSettings,
): boolean[] {
  const out = new Array<boolean>(bars.length).fill(false);
  if (!patternAllows(kind, direction)) return out;
  for (const formation of scanFormations(bars, [kind], settings)) {
    const life = lifeOf(formation, direction, bars, settings);
    if (!life || life.breakIndex === null) continue;
    const start = Math.max(0, life.breakIndex + 1 - patternBarsNeeded(settings));
    if (formationInWindow(formation, start, settings)) out[life.breakIndex] = true;
  }
  return out;
}

/**
 * Whether the LAST of these bars is the one the price broke out of — or fell out of — a formation of this kind and
 * direction: the one mechanism behind the chart, the filter rule and the strategy condition of the same name. Only the
 * last `patternBarsNeeded` bars are read, whoever asks.
 */
export function patternBreakOnLast(bars: readonly PatternBar[], kind: PatternKind, direction: PatternDirection, settings: PatternSettings): boolean {
  if (!patternAllows(kind, direction) || bars.length === 0) return false;
  const needed = patternBarsNeeded(settings);
  const window = bars.length > needed ? bars.slice(bars.length - needed) : bars;
  return patternBreakSeries(window, kind, direction, settings)[window.length - 1] === true;
}

/** Whether this bar is the one the price broke out of (or fell out of) such a formation on. */
export function patternBreakAt(
  bars: readonly PatternBar[],
  kind: PatternKind,
  direction: PatternDirection,
  settings: PatternSettings,
  at: number,
): boolean {
  if (at < 0 || at >= bars.length) return false;
  return patternBreakOnLast(bars.slice(Math.max(0, at + 1 - patternBarsNeeded(settings)), at + 1), kind, direction, settings);
}

// ---------------------------------------------------------------- staged formations, for the chart

/**
 * A formation as `detectPatternStages` hands it back: the lines a chart draws, and how far along it is at the last bar of
 * the bars it was read on. Every index is into those bars.
 */
export interface StagedPattern extends DetectedPattern {
  stage: PatternStage;
  /**
   * The last bar the formation was still waiting for its break: for a confirmed one the bar before the first break (the
   * break is `endIndex + 1`), for a forming one the last bar, and for an expired one the bar its order expired on (or the
   * last bar, if that is not reached yet).
   */
  endIndex: number;
  /** The bar of the last swing, which identifies the formation. */
  keyIndex: number;
  /** The bar the formation is recognised on (the last swing's bar plus `minSwingBars`). */
  recognisedIndex: number;
  /** The break bar in each direction the formation can break in, for the directions that did. */
  breaks: Partial<Record<PatternDirection, number>>;
  /** The break price in each direction. */
  entries: Partial<Record<PatternDirection, number>>;
  /** The level in each direction (neckline, flat side, resistance, support). */
  levels: Partial<Record<PatternDirection, number>>;
  height: number;
  swings: PatternSwing[];
}

/**
 * Every formation of one kind in the last `lookbackBars` bars, oldest first, each with its stage at the last bar and the
 * lines that draw it: the zigzag through its own swings, and its level lines extended to the break — or, while there is
 * none, to the bar its order expires on, or the last bar if that is nearer.
 */
export function detectPatternStages(bars: readonly PatternBar[], kind: PatternKind, settings: PatternSettings): StagedPattern[] {
  const depth = settings.minSwingBars;
  if (bars.length < depth * 2 + 1) return [];
  const offset = Math.max(0, bars.length - patternBarsNeeded(settings));
  const window = offset === 0 ? bars : bars.slice(offset);
  const last = window.length - 1;
  const out: StagedPattern[] = [];

  for (const formation of scanFormations(window, [kind], settings)) {
    if (!formationInWindow(formation, 0, settings)) continue;
    const lives = PATTERN_DIRECTIONS[kind].flatMap((direction) => {
      const life = lifeOf(formation, direction, window, settings, last);
      return life ? [{ direction, life }] : [];
    });
    const breaks: Partial<Record<PatternDirection, number>> = {};
    const entries: Partial<Record<PatternDirection, number>> = {};
    for (const { direction, life } of lives) {
      entries[direction] = life.entry;
      if (life.breakIndex !== null) breaks[direction] = life.breakIndex + offset;
    }
    const firstBreak = lives.reduce<number | null>((best, { life }) => (life.breakIndex !== null && (best === null || life.breakIndex < best) ? life.breakIndex : best), null);
    const expiry = formation.revealIndex + settings.expiryBars;
    const stillWaiting = lives.some(({ life }) => life.armed && life.breakIndex === null && last < expiry);
    const stage: PatternStage = firstBreak !== null ? 'confirmed' : stillWaiting ? 'forming' : 'expired';
    const drawEnd = firstBreak !== null ? firstBreak : Math.min(last, expiry);
    const endIndex = firstBreak !== null ? firstBreak - 1 : drawEnd;

    const time = (index: number): number => window[index]!.time;
    const first = formation.swings[0]!;
    const lines: PatternLine[] = [];
    for (let k = 1; k < formation.swings.length; k++) {
      const a = formation.swings[k - 1]!;
      const b = formation.swings[k]!;
      lines.push({ from: { time: time(a.index), price: a.price }, to: { time: time(b.index), price: b.price }, role: 'swing' });
    }
    // The level lines are horizontal, drawn from the first swing to where the formation stopped waiting. A rectangle draws
    // both sides; a double or a head and shoulders draws the neckline; a triangle its flat side.
    const flat = kind === 'rectangle' || kind === 'ascendingTriangle' || kind === 'descendingTriangle';
    for (const direction of PATTERN_DIRECTIONS[kind]) {
      const level = formation.levels[direction];
      if (level === undefined) continue;
      lines.push({ from: { time: time(first.index), price: level }, to: { time: time(drawEnd), price: level }, role: flat ? 'level' : 'neckline' });
    }
    out.push({
      kind,
      touches: formation.swings.length,
      fromTime: time(first.index),
      toTime: time(drawEnd),
      lines,
      stage,
      endIndex: endIndex + offset,
      keyIndex: formation.keyIndex + offset,
      recognisedIndex: formation.revealIndex + offset,
      breaks,
      entries,
      levels: { ...formation.levels },
      height: formation.height,
      swings: formation.swings.map((swing) => ({ ...swing, index: swing.index + offset })),
    });
  }
  return out;
}

/** The newest formation of one kind in the window, whatever its stage, or nothing. */
export function detectPatternStage(bars: readonly PatternBar[], kind: PatternKind, settings: PatternSettings): StagedPattern | null {
  return detectPatternStages(bars, kind, settings).at(-1) ?? null;
}

/**
 * The formations of one kind a chart draws: every one in the window, oldest first, as the bot's "draw all patterns" does.
 * The same reading as `detectPatternStages`, which is the whole of this: the chart, a real-time filter and a strategy
 * condition all read the formations here, so a rectangle drawn on a chart and a rectangle a rule fires on are one finding.
 */
export function detectPatterns(bars: readonly PatternBar[], kind: PatternKind, settings: PatternSettings): StagedPattern[] {
  return detectPatternStages(bars, kind, settings);
}

/** The break price of a staged formation in a direction, or null when it has none in that direction. */
export function patternEntryPrice(found: StagedPattern, direction: PatternDirection): number | null {
  return found.entries[direction] ?? null;
}
