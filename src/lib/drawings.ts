/**
 * Chart drawings: trend lines, key levels, price measures, fixed range profiles, anchored VWAPs, rectangles, Fibonacci retracements and
 * text notes a user draws on a market's chart.
 *
 * Plain data shared by the chart (drawing, dragging, styling) and the API that saves them to the account. Nothing is kept in the
 * browser: a drawing is the user's own work, and a chart redrawn on another device should show it.
 */

export type DrawingKind = 'trend' | 'ray' | 'level' | 'measure' | 'timemeasure' | 'frvp' | 'avwap' | 'rect' | 'circle' | 'arc' | 'fib' | 'note' | 'long' | 'short';

/** The kinds a reader can draw, in the order the tools menu lists them. */
export const DRAWING_KINDS: readonly DrawingKind[] = ['trend', 'ray', 'level', 'measure', 'timemeasure', 'frvp', 'avwap', 'rect', 'circle', 'arc', 'fib', 'long', 'short', 'note'];

/**
 * The tools an indicator pane takes. The fixed range profile and the anchored VWAP are built from the stock's prices and volume, which
 * a pane's own values do not have, so they stay on the price pane.
 */
export const PANE_DRAWING_KINDS: readonly DrawingKind[] = ['trend', 'ray', 'level', 'measure', 'timemeasure', 'rect', 'circle', 'fib', 'note'];

import { type TimeframeGroup, sanitizeVisible } from './visibility';

/** A point on the chart: a bar's open time in epoch ms, and a price. */
export interface DrawingPoint {
  time: number;
  price: number;
}

/**
 * How a drawing looks, where the reader has changed it. Every part is optional: an absent part is the chart's own default.
 *
 * Colours are not the reader's to set: every drawing takes the theme's own (see `drawing-shapes`), so it reads on both themes.
 *
 * - `width` (1–4 px), `dash` and `opacity` (0–100 %) are the line's, for the kinds drawn with a line.
 * - `fillOpacity` (0–100 %) is the background, for a rectangle, a circle, an arc and a retracement.
 * - `textSize` (8–32 px) and `textOpacity` are the words of a note and the labels of a retracement.
 * - `levels` are a retracement's levels in per cent (0–500, at most twelve), and `showPrice` and `showPercent` say what each shows.
 */
export interface DrawingStyle {
  width?: number;
  dash?: 'solid' | 'dashed' | 'dotted';
  opacity?: number;
  fillOpacity?: number;
  textSize?: number;
  textOpacity?: number;
  levels?: number[];
  showPrice?: boolean;
  showPercent?: boolean;
  /** A fixed range profile's widest band, as a percentage of the range's width (5–90; 25 when absent). */
  profileWidth?: number;
  /** A note's words against its point (see `noteLayout`): left and middle when absent. */
  noteAlignH?: 'left' | 'center' | 'right';
  noteAlignV?: 'above' | 'middle' | 'below';
  /** A long or short position's target distance as a multiple of its risk, entry to stop loss (0.1–20; 2 when absent). */
  rewardRatio?: number;
  /** A long or short position keeps price alerts at its three levels (true when absent); false leaves it without. */
  setAlerts?: boolean;
}

/**
 * A trend line runs from `a` to `b`. A trend ray starts at `a` and runs through `b`, out to the right edge of the chart, as the line
 * through them would. A key level is horizontal at `a`'s price,
 * from `a`'s time to `b`'s; its `b.price` always equals `a.price`.
 *
 * A price measure is the two points a drag ran between: `a` is where it started
 * and `b` where it ended, and the move is `b`'s price against `a`'s — so dragging
 * downwards measures a fall. Nothing is forced: both the time and the price of
 * each end are the writer's.
 *
 * A time measure is the two bars a drag ran between: it reads the bars and the calendar time from `a`'s to `b`'s, and the prices only say
 * where its lines sit.
 *
 * A fixed range volume profile is the two bars a drag ran between: its profile is of the bars from `a`'s time to `b`'s, and the
 * prices only say where its handles sit. An anchored VWAP is one point, the bar it starts at: `b` always equals `a`.
 *
 * A long or short position is the stop loss `a` (its price, and the time it starts at) and the entry `b` (its price, and the time it ends at):
 * its target is derived, the entry's distance from the stop loss times `style.rewardRatio`, beyond the entry. See `position-drawing`.
 *
 * A circle is its centre `a` and a point on its border `b`: its radius is their distance in pixels, so it stays round at any zoom.
 *
 * An arc is the circular arc through three points: its start `a`, its end `b` and a third point `c` on it, which sets how far it bows (a, b and c
 * on a line make it a straight line).
 *
 * A rectangle is the two opposite corners a drag ran between. A Fibonacci retracement is the two ends of a move (a swing low and
 * a swing high, or the reverse), with its levels drawn between them. A note is one point, `b` equal to `a`, with its words in `text`.
 */
export interface Drawing {
  id: string;
  kind: DrawingKind;
  a: DrawingPoint;
  b: DrawingPoint;
  /** An arc's third point, the one that sets its curvature. Only an arc has it. */
  c?: DrawingPoint;
  /** A note's words. Only a note has them. */
  text?: string;
  /** How it looks, where the reader has changed it. */
  style?: DrawingStyle;
  /** The timeframe groups it is drawn on. Absent means every timeframe. */
  visible?: TimeframeGroup[];
  /** A long or short position's price alerts, by the level each is set at (see `position-alerts`). */
  alerts?: { sl?: string; entry?: string; tp?: string };
  /** The indicator pane it is drawn on, by the indicator's id: its prices are that pane's values. Absent means the price pane. */
  pane?: string;
}

/**
 * How far a price measure moved, as a percentage of the price it started at:
 * positive when the drag went up, negative when it went down.
 */
export function measurePct(drawing: Pick<Drawing, 'a' | 'b'>): number {
  return ((drawing.b.price - drawing.a.price) / drawing.a.price) * 100;
}

/** A note's words, kept short: the most a note can say on a chart. */
export const MAX_NOTE_LENGTH = 80;

/** The words of a note, trimmed and kept to its length; null when there are none. */
export function sanitizeNoteText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const words = value.trim().slice(0, MAX_NOTE_LENGTH);
  return words.length > 0 ? words : null;
}

/** Keeps a chart usable and the saved value small. */
export const MAX_DRAWINGS = 50;

/** The most levels a retracement can have. */
export const MAX_FIB_LEVELS = 12;

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function point(value: unknown): DrawingPoint | null {
  if (typeof value !== 'object' || value === null) return null;
  const { time, price } = value as Record<string, unknown>;
  if (typeof time !== 'number' || !Number.isFinite(time) || time <= 0) return null;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;
  return { time, price };
}

/** A drawing's style from anywhere untrusted, kept to what is valid; undefined when nothing is set. */
export function sanitizeDrawingStyle(value: unknown): DrawingStyle | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const raw = value as Record<string, unknown>;
  const style: DrawingStyle = {};
  const number = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const width = number(raw.width);
  if (width !== null && Number.isInteger(width)) style.width = clamp(width, 1, 4);
  if (raw.dash === 'solid' || raw.dash === 'dashed' || raw.dash === 'dotted') style.dash = raw.dash;
  for (const key of ['opacity', 'fillOpacity', 'textOpacity'] as const) {
    const v = number(raw[key]);
    if (v !== null) style[key] = Math.round(clamp(v, 0, 100));
  }
  const size = number(raw.textSize);
  if (size !== null) style.textSize = Math.round(clamp(size, 8, 32));
  if (Array.isArray(raw.levels)) {
    const levels = raw.levels.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 500);
    style.levels = [...new Set(levels.map((v) => Math.round(v * 10) / 10))].sort((x, y) => x - y).slice(0, MAX_FIB_LEVELS);
  }
  const ratio = number(raw.rewardRatio);
  if (ratio !== null) style.rewardRatio = Math.round(clamp(ratio, 0.1, 20) * 100) / 100;
  if (raw.noteAlignH === 'left' || raw.noteAlignH === 'center' || raw.noteAlignH === 'right') style.noteAlignH = raw.noteAlignH;
  if (raw.noteAlignV === 'above' || raw.noteAlignV === 'middle' || raw.noteAlignV === 'below') style.noteAlignV = raw.noteAlignV;
  if (typeof raw.showPrice === 'boolean') style.showPrice = raw.showPrice;
  if (typeof raw.showPercent === 'boolean') style.showPercent = raw.showPercent;
  if (typeof raw.setAlerts === 'boolean') style.setAlerts = raw.setAlerts;
  return Object.keys(style).length > 0 ? style : undefined;
}

/** A position's alert ids from anywhere untrusted: short strings under the three level names; undefined when there are none. */
function sanitizeAlertIds(value: unknown): Drawing['alerts'] {
  if (typeof value !== 'object' || value === null) return undefined;
  const raw = value as Record<string, unknown>;
  const ids: NonNullable<Drawing['alerts']> = {};
  for (const key of ['sl', 'entry', 'tp'] as const) {
    const id = raw[key];
    if (typeof id === 'string' && id.length > 0 && id.length <= 64) ids[key] = id;
  }
  return Object.keys(ids).length > 0 ? ids : undefined;
}

/**
 * Drawings from anywhere untrusted (the account, browser storage, a request
 * body), keeping only well-formed ones. A key level is forced horizontal, and an anchored VWAP has one point.
 */
export function sanitizeDrawings(value: unknown): Drawing[] {
  if (!Array.isArray(value)) return [];
  const drawings: Drawing[] = [];
  for (const item of value.slice(0, MAX_DRAWINGS)) {
    if (typeof item !== 'object' || item === null) continue;
    const { id, kind, a, b, c, text, style, visible, pane, alerts } = item as Record<string, unknown>;
    if (typeof id !== 'string' || id.length === 0 || id.length > 64) continue;
    if (!(DRAWING_KINDS as readonly unknown[]).includes(kind)) continue;
    const known = kind as DrawingKind;
    const start = point(a);
    const end = point(b);
    if (!start || !end) continue;
    const looks = sanitizeDrawingStyle(style);
    const timeframes = sanitizeVisible(visible);
    // An indicator pane's id names the pane it is drawn on; a drawing without a valid one is the price pane's.
    const paneId = typeof pane === 'string' && pane.length > 0 && pane.length <= 64 ? pane : null;
    const alertIds = known === 'long' || known === 'short' ? sanitizeAlertIds(alerts) : undefined;
    const shaped = {
      ...(looks ? { style: looks } : {}),
      ...(alertIds ? { alerts: alertIds } : {}),
      ...(timeframes ? { visible: timeframes } : {}),
      ...(paneId ? { pane: paneId } : {}),
    };
    if (known === 'note') {
      const words = sanitizeNoteText(text);
      if (words === null) continue;
      drawings.push({ id, kind: known, a: start, b: { ...start }, text: words, ...shaped });
      continue;
    }
    if (known === 'arc') {
      const third = point(c);
      if (!third) continue;
      drawings.push({ id, kind: known, a: start, b: end, c: third, ...shaped });
      continue;
    }
    const second = known === 'level' ? { ...end, price: start.price } : known === 'avwap' ? { ...start } : end;
    drawings.push({ id, kind: known, a: start, b: second, ...shaped });
  }
  return drawings;
}
