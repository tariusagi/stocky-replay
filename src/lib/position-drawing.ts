/**
 * A long or short position drawn on a chart: the stop loss `a` (its price, and the time the box starts at) and the entry `b` (its price, and
 * the time the box ends at). The target is not stored: it is the entry's distance from the stop loss times the reward/risk ratio, past the entry,
 * so moving the entry or the stop loss carries it along, and dragging it changes the ratio.
 */

import type { Drawing, DrawingPoint, DrawingStyle } from './drawings';

export const DEFAULT_REWARD_RATIO = 2;
export const MIN_REWARD_RATIO = 0.1;
export const MAX_REWARD_RATIO = 20;

/** The stop loss, entry and target lines' colours unless the reader changes them: red, orange, green. */
export const POSITION_COLORS = { sl: '#ef4444', entry: '#f97316', tp: '#22c55e' } as const;

/** The reward/risk ratio a position is drawn with: the reader's, else 2, kept within its limits. */
export function rewardRatioOf(style: DrawingStyle | undefined): number {
  const ratio = style?.rewardRatio ?? DEFAULT_REWARD_RATIO;
  return Math.min(MAX_REWARD_RATIO, Math.max(MIN_REWARD_RATIO, ratio));
}

/** The three levels of a position: its stop loss, its entry and its target (beyond the entry, the ratio times the risk away). */
export function positionLevels(drawing: Pick<Drawing, 'a' | 'b' | 'style'>): { sl: number; entry: number; tp: number; ratio: number } {
  const ratio = rewardRatioOf(drawing.style);
  const sl = drawing.a.price;
  const entry = drawing.b.price;
  return { sl, entry, tp: entry + (entry - sl) * ratio, ratio };
}

/** A level's distance from the entry, in per cent of the entry: `-5` for a level 5% under it. */
export function percentFromEntry(price: number, entry: number): number {
  return ((price - entry) / entry) * 100;
}

/**
 * A level's caption: its price and its % from the entry, such as `23500 (-5%)` or `48300 (+20%)`; the target's also says its reward/risk
 * ratio (`11,000 (+9.6%, 2.5R)`) when `ratio` is given.
 */
export function positionLabel(price: number, entry: number, priceText: string, ratio?: number): string {
  const percent = Math.round(percentFromEntry(price, entry) * 100) / 100;
  const reward = ratio === undefined ? '' : `, ${Math.round(ratio * 100) / 100}R`;
  return `${priceText} (${percent > 0 ? '+' : ''}${percent}%${reward})`;
}

/** The handles of a position: its three levels along their lines, and the four corners of its box (at the stop loss and the target). */
export type PositionHandle = 'sl' | 'entry' | 'tp' | 'slLeft' | 'slRight' | 'tpLeft' | 'tpRight';
export const POSITION_HANDLES: readonly PositionHandle[] = ['sl', 'entry', 'tp', 'slLeft', 'slRight', 'tpLeft', 'tpRight'];

export function isPositionHandle(end: string): end is PositionHandle {
  return (POSITION_HANDLES as readonly string[]).includes(end);
}

/** The point a corner handle sits at. */
export function positionCorner(drawing: Drawing, corner: 'slLeft' | 'slRight' | 'tpLeft' | 'tpRight'): DrawingPoint {
  const left = Math.min(drawing.a.time, drawing.b.time);
  const right = Math.max(drawing.a.time, drawing.b.time);
  const { sl, tp } = positionLevels(drawing);
  return { time: corner.endsWith('Left') ? left : right, price: corner.startsWith('sl') ? sl : tp };
}

/**
 * The position with a handle dragged to a point, worked out from the position as it was when the drag began. The stop loss and the entry
 * take the pointer's price; the target takes it as a new reward/risk ratio (kept past the entry and within the limits); a corner moves
 * its side of the box in time too.
 */
export function movePositionHandle(drawing: Drawing, handle: PositionHandle, point: DrawingPoint): Drawing {
  const { sl, entry } = positionLevels(drawing);
  const withRatio = (price: number): Drawing => {
    const raw = (price - entry) / (entry - sl);
    const ratio = Math.round(Math.min(MAX_REWARD_RATIO, Math.max(MIN_REWARD_RATIO, Number.isFinite(raw) ? raw : DEFAULT_REWARD_RATIO)) * 100) / 100;
    return { ...drawing, style: { ...drawing.style, rewardRatio: ratio } };
  };
  const withSide = (moved: Drawing, corner: string): Drawing => {
    // Whichever of the two points is on that side of the box takes the new time.
    const aIsLeft = drawing.a.time <= drawing.b.time;
    const key = corner.endsWith('Left') === aIsLeft ? 'a' : 'b';
    return { ...moved, [key]: { ...moved[key], time: point.time } };
  };
  switch (handle) {
    case 'sl':
      return { ...drawing, a: { ...drawing.a, price: point.price } };
    case 'entry':
      return { ...drawing, b: { ...drawing.b, price: point.price } };
    case 'tp':
      return withRatio(point.price);
    case 'slLeft':
    case 'slRight':
      return withSide({ ...drawing, a: { ...drawing.a, price: point.price } }, handle);
    case 'tpLeft':
    case 'tpRight':
      return withSide(withRatio(point.price), handle);
  }
}
