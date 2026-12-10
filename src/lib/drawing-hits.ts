import type { Drawing, DrawingPoint } from './drawings';
import { measureLayout } from './measure-primitive';
import { timeMeasureLayout } from './time-measure-primitive';
import { distanceToRay } from './ray';
import { distanceToArc } from './arc';
import { fibLevels, NOTE_HIT_PX, noteBox, rectBox, rectCorner } from './shape-geometry';
import { textWidth } from './shape-primitive';
import { type PositionHandle, positionLevels } from './position-drawing';

/**
 * Where drawings are picked up on a chart: the hit tests the price chart and the indicator panes share. Each takes the drawings to
 * test, the chart's own mapping of a drawing point to pixels, and the pointer's pixel, so a pane and the price pane test alike.
 */

/** A pixel on the chart. */
export interface PixelPoint {
  x: number;
  y: number;
}

/** A drawing point's pixel, or null when the chart cannot place it (off its scale, or a time it has no bar for). */
export type PixelOf = (point: DrawingPoint) => PixelPoint | null;

/** How close, in pixels, a pointer must be to a drawn line to pick it up. */
export const LINE_HIT_PX = 6;
const RAY_REACH_PX = 1_000_000;

/** A drawing's handles: its two points, and a rectangle's two other corners. */
export type DrawingEnd = 'a' | 'b' | 'c' | 'c1' | 'c2' | 'left' | 'right' | 'top' | 'bottom' | PositionHandle;

/** The edges of a rectangle, each a handle along its whole length that resizes it on one axis. */
export type RectEdge = 'left' | 'right' | 'top' | 'bottom';

export function isRectEdge(end: DrawingEnd | 'all'): end is RectEdge {
  return end === 'left' || end === 'right' || end === 'top' || end === 'bottom';
}

/** A rectangle with one edge dragged to a point: only that edge's time or price changes, the opposite edge stays. */
export function moveRectEdge(drawing: Drawing, edge: RectEdge, point: DrawingPoint): Drawing {
  if (edge === 'left' || edge === 'right') {
    const aIsLeft = drawing.a.time <= drawing.b.time;
    const key = (edge === 'left') === aIsLeft ? 'a' : 'b';
    return { ...drawing, [key]: { ...drawing[key], time: point.time } };
  }
  const aIsTop = drawing.a.price >= drawing.b.price;
  const key = (edge === 'top') === aIsTop ? 'a' : 'b';
  return { ...drawing, [key]: { ...drawing[key], price: point.price } };
}

export function endsOf(drawing: Drawing): ('a' | 'b' | 'c' | 'c1' | 'c2')[] {
  if (drawing.kind === 'arc') return ['a', 'b', 'c'];
  // A circle has no point handles: its border resizes it and its inside moves it.
  if (drawing.kind === 'circle' || drawing.kind === 'long' || drawing.kind === 'short') return [];
  return drawing.kind === 'rect' ? ['a', 'b', 'c1', 'c2'] : ['a', 'b'];
}

/** A circle's radius in pixels: from its centre `a` to its border point `b`. */
export function circleRadius(a: PixelPoint, b: PixelPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Whether a point is on a circle's border, within reach. */
export function onCircleBorder(a: PixelPoint, b: PixelPoint, x: number, y: number): boolean {
  return Math.abs(Math.hypot(x - a.x, y - a.y) - circleRadius(a, b)) <= LINE_HIT_PX;
}

/** Whether a point is inside a circle (or on its border). */
export function insideCircle(a: PixelPoint, b: PixelPoint, x: number, y: number): boolean {
  return Math.hypot(x - a.x, y - a.y) <= circleRadius(a, b) + LINE_HIT_PX;
}

/**
 * Whether a point is on a measure's centre line: the arrow between a price measure's two levels, or between a time measure's two bars.
 * That line is what moves the measure whole; its ends are the handles that stretch it.
 */
export function onMeasureCenter(kind: 'measure' | 'timemeasure', a: PixelPoint, b: PixelPoint, x: number, y: number): boolean {
  if (kind === 'measure') {
    const where = measureLayout(a, b);
    return Math.abs(x - where.middle) <= LINE_HIT_PX && y >= Math.min(where.start, where.end) - LINE_HIT_PX && y <= Math.max(where.start, where.end) + LINE_HIT_PX;
  }
  const where = timeMeasureLayout(a, b);
  return Math.abs(y - where.middle) <= LINE_HIT_PX && x >= Math.min(where.start, where.end) - LINE_HIT_PX && x <= Math.max(where.start, where.end) + LINE_HIT_PX;
}

/** The drawing end within reach of a point, if any; the last drawn is tried first. */
export function hitDrawingEndAt(list: readonly Drawing[], toPixel: PixelOf, x: number, y: number): { drawing: Drawing; end: DrawingEnd } | null {
  for (const drawing of [...list].reverse()) {
    for (const end of endsOf(drawing)) {
      const point = end === 'c1' || end === 'c2' ? rectCorner(drawing.a, drawing.b, end) : drawing[end];
      const pixel = point ? toPixel(point) : null;
      if (pixel && Math.hypot(pixel.x - x, pixel.y - y) <= LINE_HIT_PX + 1) return { drawing, end };
    }
    if (drawing.kind === 'long' || drawing.kind === 'short') {
      const hit = hitPositionHandle(drawing, toPixel, x, y);
      if (hit) return { drawing, end: hit };
    }
    if (drawing.kind === 'circle') {
      // Anywhere on the border takes its `b`, which then follows the pointer: the centre stays and the radius changes.
      const a = toPixel(drawing.a);
      const b = toPixel(drawing.b);
      if (a && b && onCircleBorder(a, b, x, y)) return { drawing, end: 'b' };
    }
    if (drawing.kind === 'rect') {
      const a = toPixel(drawing.a);
      const b = toPixel(drawing.b);
      if (a && b) {
        const box = rectBox(a, b);
        const near = (v: number, edge: number) => Math.abs(v - edge) <= LINE_HIT_PX;
        const within = (v: number, lo: number, hi: number) => v >= lo && v <= hi;
        if (within(y, box.y0, box.y1) && near(x, box.x0)) return { drawing, end: 'left' };
        if (within(y, box.y0, box.y1) && near(x, box.x1)) return { drawing, end: 'right' };
        if (within(x, box.x0, box.x1) && near(y, box.y0)) return { drawing, end: 'top' };
        if (within(x, box.x0, box.x1) && near(y, box.y1)) return { drawing, end: 'bottom' };
      }
    }
  }
  return null;
}

/** A position's box in pixels: its two sides and the height of its stop loss, entry and target lines. Null when the chart cannot place them. */
export function positionBox(drawing: Drawing, toPixel: PixelOf): { x0: number; x1: number; sl: number; entry: number; tp: number } | null {
  const a = toPixel(drawing.a);
  const b = toPixel(drawing.b);
  const levels = positionLevels(drawing);
  const tp = toPixel({ time: drawing.a.time, price: levels.tp });
  if (!a || !b || !tp) return null;
  return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), sl: a.y, entry: b.y, tp: tp.y };
}

/** The handle of a position under a point: a corner of its box, else one of its three level lines (along the box's width). */
export function hitPositionHandle(drawing: Drawing, toPixel: PixelOf, x: number, y: number): PositionHandle | null {
  const box = positionBox(drawing, toPixel);
  if (!box) return null;
  const reach = LINE_HIT_PX + 1;
  const corners: [PositionHandle, number, number][] = [
    ['slLeft', box.x0, box.sl],
    ['slRight', box.x1, box.sl],
    ['tpLeft', box.x0, box.tp],
    ['tpRight', box.x1, box.tp],
  ];
  for (const [handle, cx, cy] of corners) if (Math.hypot(cx - x, cy - y) <= reach) return handle;
  if (x < box.x0 - LINE_HIT_PX || x > box.x1 + LINE_HIT_PX) return null;
  const lines: [PositionHandle, number][] = [
    ['entry', box.entry],
    ['sl', box.sl],
    ['tp', box.tp],
  ];
  for (const [handle, ly] of lines) if (Math.abs(y - ly) <= LINE_HIT_PX) return handle;
  return null;
}

/** Where a note's body is under a point: its offset from its marker, so a drag keeps the grab point under the pointer. */
export function noteGrabAt(drawing: Drawing, toPixel: PixelOf, x: number, y: number): PixelPoint | null {
  const a = toPixel(drawing.a);
  if (!a || !drawing.text) return null;
  const size = drawing.style?.textSize ?? 11;
  const box = noteBox(a.x, a.y, textWidth(drawing.text, size), size, drawing.style?.noteAlignH, drawing.style?.noteAlignV);
  const inside = x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
  return inside || Math.hypot(x - a.x, y - a.y) <= NOTE_HIT_PX ? { x: x - a.x, y: y - a.y } : null;
}

export function hitNoteBodyAt(list: readonly Drawing[], toPixel: PixelOf, x: number, y: number): { drawing: Drawing; offset: PixelPoint } | null {
  for (const drawing of [...list].reverse()) {
    if (drawing.kind !== 'note') continue;
    const offset = noteGrabAt(drawing, toPixel, x, y);
    if (offset) return { drawing, offset };
  }
  return null;
}

/**
 * Whether a point is on a trend ray: its drawn line, from its start to the chart's right edge. The reach is far beyond any pane, so a
 * vertical ray runs as far as the pane's own top and bottom.
 */
export function rayTouches(from: PixelPoint, through: PixelPoint, width: number, x: number, y: number): boolean {
  return x >= from.x - LINE_HIT_PX && distanceToRay(from, through, width, RAY_REACH_PX, { x, y }) <= LINE_HIT_PX;
}

/** The trend ray a point is on, if any: the one a press there moves whole. */
export function hitRayAt(list: readonly Drawing[], toPixel: PixelOf, width: number, x: number, y: number): Drawing | null {
  for (const drawing of [...list].reverse()) {
    if (drawing.kind !== 'ray') continue;
    const a = toPixel(drawing.a);
    const b = toPixel(drawing.b);
    if (a && b && rayTouches(a, b, width, x, y)) return drawing;
  }
  return null;
}

/** The drawing whose line passes within reach of a point, if any. */
export function hitDrawingAt(list: readonly Drawing[], toPixel: PixelOf, width: number, x: number, y: number): Drawing | null {
  for (const drawing of [...list].reverse()) {
    const a = toPixel(drawing.a);
    const b = toPixel(drawing.b);
    if (!a || !b) continue;
    if (drawing.kind === 'note') {
      if (noteGrabAt(drawing, toPixel, x, y)) return drawing;
      continue;
    }
    if (drawing.kind === 'circle') {
      if (onCircleBorder(a, b, x, y)) return drawing;
      continue;
    }
    if (drawing.kind === 'arc') {
      const c = drawing.c ? toPixel(drawing.c) : null;
      if (c && distanceToArc(a, b, c, { x, y }) <= LINE_HIT_PX) return drawing;
      continue;
    }
    if (drawing.kind === 'rect') {
      // A rectangle is taken by its edges, as a fixed range is by its own.
      const box = rectBox(a, b);
      const onX = (v: number) => Math.abs(v) <= LINE_HIT_PX;
      const within = (v: number, lo: number, hi: number) => v >= lo - LINE_HIT_PX && v <= hi + LINE_HIT_PX;
      if (within(y, box.y0, box.y1) && (onX(x - box.x0) || onX(x - box.x1))) return drawing;
      if (within(x, box.x0, box.x1) && (onX(y - box.y0) || onX(y - box.y1))) return drawing;
      continue;
    }
    if (drawing.kind === 'fib') {
      // A retracement is taken by any of its level lines between its anchors, or by the dashed line joining them.
      const left = Math.min(a.x, b.x) - LINE_HIT_PX;
      const right = Math.max(a.x, b.x) + LINE_HIT_PX;
      const onLevel = fibLevels(drawing.a, drawing.b).some((level) => {
        const at = toPixel({ time: drawing.a.time, price: level.price });
        return at !== null && Math.abs(y - at.y) <= LINE_HIT_PX && x >= left && x <= right;
      });
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = dx * dx + dy * dy;
      const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length));
      const onReference = Math.hypot(a.x + t * dx - x, a.y + t * dy - y) <= LINE_HIT_PX;
      if (onLevel || onReference) return drawing;
      continue;
    }
    if (drawing.kind === 'long' || drawing.kind === 'short') {
      if (hitPositionHandle(drawing, toPixel, x, y)) return drawing;
      continue;
    }
    if (drawing.kind === 'ray') {
      if (rayTouches(a, b, width, x, y)) return drawing;
      continue;
    }
    if (drawing.kind === 'frvp') {
      // A fixed range is taken by either of its two edges, which run the height of the pane.
      if (Math.abs(x - a.x) <= LINE_HIT_PX || Math.abs(x - b.x) <= LINE_HIT_PX) return drawing;
      continue;
    }
    if (drawing.kind === 'measure') {
      // A measure's lines are the two levels and the arrow between them, not the diagonal between its points.
      const where = measureLayout(a, b);
      const onLevel = (level: number) => Math.abs(y - level) <= LINE_HIT_PX && x >= where.left - LINE_HIT_PX && x <= where.right + LINE_HIT_PX;
      const top = Math.min(where.start, where.end);
      const bottom = Math.max(where.start, where.end);
      if (onLevel(where.start) || onLevel(where.end)) return drawing;
      if (Math.abs(x - where.middle) <= LINE_HIT_PX && y >= top - LINE_HIT_PX && y <= bottom + LINE_HIT_PX) return drawing;
      continue;
    }
    if (drawing.kind === 'timemeasure') {
      // A time measure's lines are the two vertical bars and the arrow between them.
      const where = timeMeasureLayout(a, b);
      const left = Math.min(where.start, where.end);
      const right = Math.max(where.start, where.end);
      const onBar = (bar: number) => Math.abs(x - bar) <= LINE_HIT_PX && y >= where.top - LINE_HIT_PX - 12 && y <= where.bottom + LINE_HIT_PX + 12;
      if (onBar(where.start) || onBar(where.end)) return drawing;
      if (Math.abs(y - where.middle) <= LINE_HIT_PX && x >= left - LINE_HIT_PX && x <= right + LINE_HIT_PX) return drawing;
      continue;
    }
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length));
    if (Math.hypot(a.x + t * dx - x, a.y + t * dy - y) <= LINE_HIT_PX) return drawing;
  }
  return null;
}
