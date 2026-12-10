import type { Drawing, DrawingKind, DrawingPoint } from './drawings';
import { type PixelOf, type PixelPoint, hitDrawingAt, insideCircle, onMeasureCenter } from './drawing-hits';
import { positionLevels } from './position-drawing';
import { rectBox } from './shape-geometry';

/** The point halfway between a drawing's two points: what a drawing being placed is held by. */
export function centerOf(drawing: Pick<Drawing, 'a' | 'b'>): DrawingPoint {
  return { time: (drawing.a.time + drawing.b.time) / 2, price: (drawing.a.price + drawing.b.price) / 2 };
}

/**
 * The drawing moved as a whole: both its points shifted by `dt` in time and `dp` in price, so its shape and size are kept. A key level keeps
 * its one price. Null when the move would take a price to zero or below, which no drawing can have.
 */
export function shiftDrawing(drawing: Drawing, dt: number, dp: number): Drawing | null {
  const a = { time: drawing.a.time + dt, price: drawing.a.price + dp };
  const b = { time: drawing.b.time + dt, price: drawing.kind === 'level' ? a.price : drawing.b.price + dp };
  if (!(a.time > 0) || !(b.time > 0) || !(a.price > 0) || !(b.price > 0)) return null;
  if (drawing.c) {
    const c = { time: drawing.c.time + dt, price: drawing.c.price + dp };
    if (!(c.time > 0) || !(c.price > 0)) return null;
    return { ...drawing, a, b, c };
  }
  return { ...drawing, a, b };
}

/**
 * The drawing whose body is under a point, the last drawn first: a line, a ray or a level near the point; a rectangle, a retracement, a
 * or a fixed range volume profile anywhere inside it. A price or time measure is taken only by its centre line, the arrow between its two
 * levels (or bars): its ends are the handles that extend or shrink it, and the space inside its box is left to the chart. Notes are picked up
 * by their words elsewhere.
 */
export function hitBodyAt(list: readonly Drawing[], toPixel: PixelOf, width: number, x: number, y: number): Drawing | null {
  for (const drawing of [...list].reverse()) {
    if (drawing.kind === 'note' || drawing.kind === 'avwap') continue;
    if (drawing.kind === 'measure' || drawing.kind === 'timemeasure') {
      const from = toPixel(drawing.a);
      const to = toPixel(drawing.b);
      if (from && to && onMeasureCenter(drawing.kind, from, to, x, y)) return drawing;
      continue;
    }
    if (hitDrawingAt([drawing], toPixel, width, x, y)) return drawing;
    const a = toPixel(drawing.a);
    const b = toPixel(drawing.b);
    if (!a || !b) continue;
    const box = rectBox(a, b);
    if (drawing.kind === 'circle') {
      if (insideCircle(a, b, x, y)) return drawing;
    } else if (drawing.kind === 'rect') {
      if (x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1) return drawing;
    } else if (drawing.kind === 'fib') {
      // The span of its levels: between the anchors in time, and from the extreme levels it draws in price.
      const levels = [drawing.a.price, drawing.b.price].map((price) => toPixel({ time: drawing.a.time, price })?.y).filter((v): v is number => v !== undefined);
      if (levels.length === 2 && x >= box.x0 && x <= box.x1 && y >= Math.min(...levels) && y <= Math.max(...levels)) return drawing;
    } else if (drawing.kind === 'frvp') {
      if (x >= box.x0 && x <= box.x1) return drawing;
    } else if (drawing.kind === 'long' || drawing.kind === 'short') {
      // The whole box, from the stop loss to the target.
      const tp = toPixel({ time: drawing.a.time, price: positionLevels(drawing).tp });
      if (tp && x >= box.x0 && x <= box.x1 && y >= Math.min(box.y0, box.y1, tp.y) && y <= Math.max(box.y0, box.y1, tp.y)) return drawing;
    }
  }
  return null;
}

/** The pixel of a point, for a caller that only has the pointer. */
export type { PixelPoint };

/** The message key under Chart for what a drawing is called, for the context menu ("Delete trend line"). */
export const DRAWING_NAME_KEY: Record<DrawingKind, 'trendLine' | 'trendRay' | 'keyLevel' | 'priceMeasure' | 'timeMeasure' | 'rangeProfile' | 'anchoredVwap' | 'rectangle' | 'circle' | 'arc' | 'fibonacci' | 'textNote' | 'longPosition' | 'shortPosition'> = {
  trend: 'trendLine',
  ray: 'trendRay',
  level: 'keyLevel',
  measure: 'priceMeasure',
  timemeasure: 'timeMeasure',
  frvp: 'rangeProfile',
  avwap: 'anchoredVwap',
  rect: 'rectangle',
  circle: 'circle',
  arc: 'arc',
  fib: 'fibonacci',
  note: 'textNote',
  long: 'longPosition',
  short: 'shortPosition',
};

/** A text note to write or reword in place: where on screen, and either the point a new note goes at or the note being reworded. */
export interface NoteEditRequest {
  at: { x: number; y: number };
  point?: DrawingPoint;
  drawingId?: string;
  /** The indicator pane the note belongs to; absent for the price pane. */
  pane?: string;
}
