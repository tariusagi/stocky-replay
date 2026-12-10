import type { Comparison, Condition, StrategyBar } from './types';

/**
 * Swing points and what can be read from them: how the last swings compare,
 * where the price stands against them, chart patterns made of them (double
 * tops and bottoms, head and shoulders), and horizontal levels where swings
 * cluster.
 *
 * A swing high is a bar whose high tops the `strength` bars before it and is
 * not beaten by the `strength` bars after: so a swing is known only `strength`
 * bars after it formed, and a bar still forming never makes one. On a flat
 * top the first bar counts, not each. Everything here reads only the bars up
 * to `i`, so a backtest sees what could have been seen on the day.
 */

export type SwingSide = 'high' | 'low';

export interface Swing {
  /** The bar it formed on. */
  index: number;
  /** Its high (a swing high) or low (a swing low). */
  price: number;
}

/** What the swing rules need of a symbol's data: its bars, and its swing points (worked out once and kept). */
export interface SwingSource {
  readonly bars: readonly StrategyBar[];
  swingPoints(side: SwingSide, strength: number): readonly Swing[];
}

/** Choices of the swing rules' settings that are picked from a list, by setting. */
export const SWING_CHOICES = {
  swing: ['high', 'low'],
  compare: ['higher', 'lower', 'similar'],
  which: ['last', 'previous'],
  side: ['below', 'above'],
  trend: ['up', 'down'],
  levels: ['any', 'resistance', 'support'],
  breaks: ['above', 'below'],
} as const;

/** Every swing high (or low) across the bars that has `strength` bars either side of it. */
export function findSwingPoints(bars: readonly { high: number; low: number }[], side: SwingSide, strength: number): Swing[] {
  const values = bars.map((bar) => (side === 'high' ? bar.high : bar.low));
  const beats = (a: number, b: number) => (side === 'high' ? a > b : a < b);
  const out: Swing[] = [];
  for (let p = strength; p < values.length - strength; p++) {
    const v = values[p]!;
    let ok = true;
    for (let j = p - strength; j < p && ok; j++) if (!beats(v, values[j]!)) ok = false;
    for (let j = p + 1; j <= p + strength && ok; j++) if (beats(values[j]!, v)) ok = false;
    if (ok) out.push({ index: p, price: v });
  }
  return out;
}

/** The last `count` swings known at bar `i`, newest first. */
export function lastSwings(src: SwingSource, side: SwingSide, strength: number, i: number, count: number): Swing[] {
  const points = src.swingPoints(side, strength);
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.index <= i - strength) lo = mid + 1;
    else hi = mid;
  }
  return points.slice(Math.max(0, lo - count), lo).reverse();
}

const change = (now: number, before: number) => (before === 0 ? 0 : (now / before - 1) * 100);

// ------------------------------------------------------------ swing rules

type Kind<K extends Condition['kind']> = Extract<Condition, { kind: K }>;

/** The last swing against the one before it (both highs, or both lows); null when it is not as the rule says. */
export function swingCompare(src: SwingSource, c: Kind<'swingCompare'>, i: number): { last: Swing; previous: Swing; changePct: number } | null {
  const [last, previous] = lastSwings(src, c.swing, c.strength, i, 2);
  if (!last || !previous) return null;
  const changePct = change(last.price, previous.price);
  const held = c.compare === 'higher' ? changePct > c.tolerancePct : c.compare === 'lower' ? changePct < -c.tolerancePct : Math.abs(changePct) <= c.tolerancePct;
  return held ? { last, previous, changePct } : null;
}

/** The last swing, when it formed within the last `bars` sessions. */
export function swingRecent(src: SwingSource, c: Kind<'swingRecent'>, i: number): { last: Swing; age: number } | null {
  const [last] = lastSwings(src, c.swing, c.strength, i, 1);
  return last && i - last.index <= c.bars ? { last, age: i - last.index } : null;
}

/** How far the close is below (or above) the last or the previous swing, when that is between the two limits. */
export function priceVsSwing(src: SwingSource, c: Kind<'priceVsSwing'>, i: number): { swing: Swing; close: number; distancePct: number } | null {
  const swings = lastSwings(src, c.swing, c.strength, i, 2);
  const swing = swings[c.which === 'last' ? 0 : 1];
  const bar = src.bars[i];
  if (!swing || !bar || swing.price <= 0) return null;
  const distancePct = ((c.side === 'below' ? swing.price - bar.close : bar.close - swing.price) / swing.price) * 100;
  return distancePct >= c.minPct && distancePct <= c.maxPct ? { swing, close: bar.close, distancePct } : null;
}

/** The range between the last swing high and low, as a % of the one before (the last two of each). */
export function swingRange(src: SwingSource, c: Kind<'swingRange'>, i: number): { now: number; previous: number; ratioPct: number } | null {
  const highs = lastSwings(src, 'high', c.strength, i, 2);
  const lows = lastSwings(src, 'low', c.strength, i, 2);
  if (highs.length < 2 || lows.length < 2) return null;
  const now = Math.abs(highs[0]!.price - lows[0]!.price);
  const previous = Math.abs(highs[1]!.price - lows[1]!.price);
  if (previous <= 0) return null;
  const ratioPct = (now / previous) * 100;
  return compareTo(ratioPct, c.pct, c.op) ? { now, previous, ratioPct } : null;
}

function compareTo(a: number, b: number, op: Comparison): boolean {
  return op === 'above' ? a > b : a < b;
}

/** The last `swings` highs and lows each higher than the one before (an uptrend's), or each lower (a downtrend's). */
export function swingTrend(src: SwingSource, c: Kind<'swingTrend'>, i: number): { high: Swing; low: Swing } | null {
  const highs = lastSwings(src, 'high', c.strength, i, c.swings);
  const lows = lastSwings(src, 'low', c.strength, i, c.swings);
  if (highs.length < c.swings || lows.length < c.swings) return null;
  // Newest first: each is beyond the next one.
  const rising = (list: Swing[]) => list.every((s, k) => k === list.length - 1 || s.price > list[k + 1]!.price);
  const falling = (list: Swing[]) => list.every((s, k) => k === list.length - 1 || s.price < list[k + 1]!.price);
  const held = c.trend === 'up' ? rising(highs) && rising(lows) : falling(highs) && falling(lows);
  return held ? { high: highs[0]!, low: lows[0]! } : null;
}

// ------------------------------------------------------------------- levels

/** A horizontal level: the average of swings that clustered together, and how many did. */
export interface Level {
  price: number;
  touches: number;
  /** The swings it is made of: where each was, and whether it was a high or a low. */
  swings: Array<{ index: number; side: SwingSide }>;
}

/** A level is cut through when the close crosses it this many times within this many bars. */
export const LEVEL_CHOP_CROSSES = 3;
export const LEVEL_CHOP_BARS = 10;

/**
 * Whether the closes from `from` to `at` have crossed `price`, up and down, in a cluster: at least
 * LEVEL_CHOP_CROSSES crossings within LEVEL_CHOP_BARS bars. Price cutting back and forth through a
 * level means it is not holding anything, so it is no level. Only closes up to `at` are read.
 */
export function isChopped(bars: readonly { close: number }[], price: number, from: number, at: number): boolean {
  const crossings: number[] = [];
  let side = 0;
  for (let i = Math.max(0, from); i <= at && i < bars.length; i++) {
    const now = Math.sign(bars[i]!.close - price);
    if (now === 0) continue;
    if (side !== 0 && now !== side) crossings.push(i);
    side = now;
  }
  for (let k = 0; k + LEVEL_CHOP_CROSSES - 1 < crossings.length; k++) {
    if (crossings[k + LEVEL_CHOP_CROSSES - 1]! - crossings[k]! < LEVEL_CHOP_BARS) return true;
  }
  return false;
}

/**
 * Levels where swing highs and lows cluster, as they stood at bar `at`: the
 * swings known by then, from the last `bars` sessions, grouped when they lie
 * within `tolerancePct` of the lowest of the group; a group of `touches` or
 * more is a level. Ascending by price.
 */
export function findLevels(
  src: SwingSource,
  at: number,
  settings: { strength: number; touches: number; tolerancePct: number; bars: number },
): Level[] {
  const { strength, touches, tolerancePct, bars } = settings;
  const marks: Array<{ price: number; index: number; side: SwingSide }> = [];
  for (const side of ['high', 'low'] as const) {
    for (const swing of lastSwings(src, side, strength, at, 1000)) {
      if (swing.index >= at - bars) marks.push({ price: swing.price, index: swing.index, side });
    }
  }
  marks.sort((a, b) => a.price - b.price);
  const levels: Level[] = [];
  let group: typeof marks = [];
  const close = () => {
    if (group.length >= touches) {
      const price = group.reduce((sum, m) => sum + m.price, 0) / group.length;
      // A level that price has been cutting through, up and down, is not holding anything: it is dropped.
      if (isChopped(src.bars, price, Math.min(...group.map((m) => m.index)), at)) {
        group = [];
        return;
      }
      levels.push({
        price,
        touches: group.length,
        swings: group.map((m) => ({ index: m.index, side: m.side })),
      });
    }
    group = [];
  };
  for (const mark of marks) {
    if (group.length > 0 && mark.price > group[0]!.price * (1 + tolerancePct / 100)) close();
    group.push(mark);
  }
  close();
  return levels;
}

/** A level as it stood over a stretch of bars. */
export interface LevelTrack {
  /** The first bar it was a level on, and its price there and at every bar after, until it stopped being one. */
  start: number;
  prices: number[];
  /** How many swings marked it at each of those bars. */
  touches: number[];
  /** Where it is drawn: one price for the whole of its life, the average of what it was. */
  price: number;
  /** The earliest swing it was ever made of: the line begins there, joined to the swings it comes from. */
  from: number;
  /** Every swing it was made of at any bar of its life. */
  swings: Array<{ index: number; side: SwingSide }>;
}

/** A close through a level, on the bar it happens: what the breakout rule fires on with a window of one. */
export interface LevelBreak {
  index: number;
  direction: 'above' | 'below';
  /** The level, as it stood on the bar before. */
  price: number;
  touches: number;
}

/**
 * Every level the detection finds, followed bar by bar as the breakout and near-level rules see it:
 * at each bar, the levels as they stood by then (the swings known by that bar, from the last `bars`
 * sessions). A level of one bar joins the level of the bar before while it lies within `tolerancePct`
 * of where that level began, so one that firms up or loses a swing is one line and not several, and
 * a level that drifts away from where it began is a new one. And the closes through them, bar by bar.
 * For looking at what the rules saw.
 */
export function levelTracks(
  bars: readonly StrategyBar[],
  settings: { strength: number; touches: number; tolerancePct: number; bars: number },
): { tracks: LevelTrack[]; breaks: LevelBreak[] } {
  const cache = new Map<string, readonly Swing[]>();
  const src: SwingSource = {
    bars,
    swingPoints(side, strength) {
      const key = `${side}${strength}`;
      let points = cache.get(key);
      if (!points) cache.set(key, (points = findSwingPoints(bars, side, strength)));
      return points;
    },
  };
  const tracks: LevelTrack[] = [];
  const breaks: LevelBreak[] = [];
  let open: Array<{ track: LevelTrack; anchor: number }> = [];
  let before: Level[] = [];
  for (let i = 0; i < bars.length; i++) {
    const levels = findLevels(src, i, settings);
    // A close through a level as it stood on the bar before: the breakout rule with a window of one.
    if (i > 0) {
      const then = bars[i - 1]!.close;
      const now = bars[i]!.close;
      for (const level of before) {
        if (then <= level.price && now > level.price) breaks.push({ index: i, direction: 'above', price: level.price, touches: level.touches });
        else if (then >= level.price && now < level.price) breaks.push({ index: i, direction: 'below', price: level.price, touches: level.touches });
      }
    }
    before = levels;

    const next: Array<{ track: LevelTrack; anchor: number }> = [];
    const taken = new Set<LevelTrack>();
    for (const level of levels) {
      let best: { track: LevelTrack; anchor: number } | null = null;
      let gap = Infinity;
      for (const candidate of open) {
        if (taken.has(candidate.track)) continue;
        const distance = (Math.abs(level.price - candidate.anchor) / candidate.anchor) * 100;
        if (distance <= settings.tolerancePct && distance < gap) {
          best = candidate;
          gap = distance;
        }
      }
      const earliest = Math.min(...level.swings.map((m) => m.index));
      if (best) {
        taken.add(best.track);
        best.track.prices.push(level.price);
        best.track.touches.push(level.touches);
        best.track.from = Math.min(best.track.from, earliest);
        for (const m of level.swings) if (!best.track.swings.some((k) => k.index === m.index && k.side === m.side)) best.track.swings.push(m);
        next.push(best);
      } else {
        const track: LevelTrack = { start: i, prices: [level.price], touches: [level.touches], price: level.price, from: earliest, swings: [...level.swings] };
        tracks.push(track);
        next.push({ track, anchor: level.price });
      }
    }
    open = next;
  }
  for (const track of tracks) track.price = track.prices.reduce((sum, p) => sum + p, 0) / track.prices.length;
  return { tracks, breaks };
}

/** The nearest level (of those on the side wanted) the close is within `withinPct` of. */
export function nearLevel(src: SwingSource, c: Kind<'nearLevel'>, i: number): { level: Level; close: number; distancePct: number } | null {
  const bar = src.bars[i];
  if (!bar) return null;
  let best: { level: Level; close: number; distancePct: number } | null = null;
  for (const level of findLevels(src, i, c)) {
    if (c.levels === 'resistance' && level.price < bar.close) continue;
    if (c.levels === 'support' && level.price > bar.close) continue;
    const distancePct = (Math.abs(bar.close - level.price) / level.price) * 100;
    if (distancePct <= c.withinPct && (!best || distancePct < best.distancePct)) best = { level, close: bar.close, distancePct };
  }
  return best;
}

/**
 * A level the close has crossed (from under it to over, or the other way)
 * since `since` sessions ago: a level as it stood then, from the swings known
 * before the move, with the close then on its far side and now on the near one.
 */
export function brokeLevel(src: SwingSource, c: Kind<'brokeLevel'>, i: number): { level: Level; close: number; sessions: number } | null {
  const start = i - c.since;
  const now = src.bars[i];
  const then = src.bars[start];
  if (!now || !then) return null;
  let best: { level: Level; close: number; sessions: number } | null = null;
  for (const level of findLevels(src, start, c)) {
    const crossed = c.breaks === 'above' ? then.close <= level.price && now.close > level.price : then.close >= level.price && now.close < level.price;
    if (!crossed) continue;
    // The most recent thing worth a look: the level nearest the close.
    if (!best || Math.abs(now.close - level.price) < Math.abs(now.close - best.level.price)) best = { level, close: now.close, sessions: c.since };
  }
  return best;
}
