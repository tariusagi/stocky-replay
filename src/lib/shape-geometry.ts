/**
 * The geometry of the drawings that are shapes rather than lines: a rectangle's box, a Fibonacci retracement's levels, and where a
 * note's marker is. Plain numbers in, plain numbers out, so the chart and the tests share one answer.
 */

import type { DrawingPoint } from './drawings';

/** The retracement levels, as the share of the move that is given back: 0 at the second end, 100% at the first. */
export const FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2, 2.618, 3.618, 4.236] as const;

/**
 * The price of each level between two ends: `from` is where the move began and `to` where it ended. Up to 100% they fall between the
 * two; beyond it they are the extensions, past the first end.
 */
export function fibLevels(from: DrawingPoint, to: DrawingPoint, ratios: readonly number[] = FIB_RATIOS): { ratio: number; price: number }[] {
  return ratios.map((ratio) => ({ ratio, price: to.price - (to.price - from.price) * ratio }));
}

/** The box a rectangle covers, between its two corners in either order. */
export function rectBox(a: { x: number; y: number }, b: { x: number; y: number }): { x0: number; y0: number; x1: number; y1: number } {
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

/** A note's marker is a dot at its point; its words are read beside it, in this font. */
export const NOTE_HIT_PX = 9;
export const NOTE_FONT = '11px ui-sans-serif, system-ui, sans-serif';
/** How far the words sit to the right of the note's point. */
export const NOTE_TEXT_LEFT = 8;

/** Where a note's words sit against its point: which edge of the words is on the point, and whether the words lie above, on or below it. */
export type NoteAlignH = 'left' | 'center' | 'right';
export type NoteAlignV = 'above' | 'middle' | 'below';
export const NOTE_ALIGN_H: readonly NoteAlignH[] = ['left', 'center', 'right'];
export const NOTE_ALIGN_V: readonly NoteAlignV[] = ['above', 'middle', 'below'];

/**
 * Where a note's words are drawn: the left end of the words and the height of their middle line. Left puts the words' left edge at a small gap
 * right of the point (so they run to its right), right ends them at a gap left of it, centre centres them on it; above, middle and below
 * put the words' middle line above the point, on it, or under it. Left and middle is the original look.
 */
export function noteLayout(
  x: number,
  y: number,
  textWidth: number,
  size: number,
  horizontal: NoteAlignH = 'left',
  vertical: NoteAlignV = 'middle',
): { left: number; middle: number } {
  const left = horizontal === 'left' ? x + NOTE_TEXT_LEFT : horizontal === 'center' ? x - textWidth / 2 : x - NOTE_TEXT_LEFT - textWidth;
  const lift = NOTE_TEXT_LEFT + size / 2;
  const middle = vertical === 'middle' ? y : vertical === 'above' ? y - lift : y + lift;
  return { left, middle };
}

/** The area a note answers to: its marker and its words, with a little room around them. */
export function noteBox(
  x: number,
  y: number,
  textWidth: number,
  size = 11,
  horizontal: NoteAlignH = 'left',
  vertical: NoteAlignV = 'middle',
): { x0: number; y0: number; x1: number; y1: number } {
  const { left, middle } = noteLayout(x, y, textWidth, size, horizontal, vertical);
  const half = Math.max(10, size / 2 + 3);
  return {
    x0: Math.min(x - 4, left - 4),
    y0: Math.min(y - 10, middle - half),
    x1: Math.max(x + 4, left + textWidth + 4),
    y1: Math.max(y + 10, middle + half),
  };
}

/** The corners of a rectangle drawn from `a` to `b`: the two that are not the anchors are `c1` (a's time, b's price) and `c2`. */
export function rectCorner(a: DrawingPoint, b: DrawingPoint, corner: 'c1' | 'c2'): DrawingPoint {
  return corner === 'c1' ? { time: a.time, price: b.price } : { time: b.time, price: a.price };
}
