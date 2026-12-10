import { type Drawing, type DrawingKind, type DrawingStyle, MAX_FIB_LEVELS } from './drawings';
import { FIB_RATIOS } from './shape-geometry';

/** Which settings a drawing has: a line, a background fill, its words, a retracement's levels, and a fixed range profile's width. */
export interface DrawingFields {
  line: boolean;
  fill: boolean;
  text: boolean;
  levels: boolean;
  note: boolean;
  profile: boolean;
  /** A long or short position's three level colours, its background and its reward/risk ratio. */
  position: boolean;
}

/** How wide a fixed range profile's busiest band is, as a percentage of the range's width, unless the reader changes it. */
export const PROFILE_WIDTH_DEFAULT = 25;
export const PROFILE_WIDTH_MIN = 5;
export const PROFILE_WIDTH_MAX = 90;

/** The width a fixed range profile is drawn at, in % of its range: the reader's, else the default, kept within its limits. */
export function profileWidthOf(style: DrawingStyle | undefined): number {
  const width = style?.profileWidth ?? PROFILE_WIDTH_DEFAULT;
  return Math.min(PROFILE_WIDTH_MAX, Math.max(PROFILE_WIDTH_MIN, width));
}

export function fieldsOf(kind: DrawingKind): DrawingFields {
  return {
    line: kind === 'trend' || kind === 'ray' || kind === 'level' || kind === 'measure' || kind === 'timemeasure' || kind === 'avwap' || kind === 'rect' || kind === 'circle' || kind === 'arc' || kind === 'fib',
    fill: kind === 'rect' || kind === 'circle' || kind === 'arc' || kind === 'fib',
    text: kind === 'note' || kind === 'fib',
    levels: kind === 'fib',
    note: kind === 'note',
    profile: kind === 'frvp',
    position: kind === 'long' || kind === 'short',
  };
}

/** `#rrggbb` at an opacity in per cent, as a CSS colour the chart can draw with. */
export function withAlpha(hex: string, opacity: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const alpha = Math.min(100, Math.max(0, opacity)) / 100;
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

/** lightweight-charts' LineStyle numbers: solid 0, dotted 1, dashed 2. */
export function dashNumber(dash: DrawingStyle['dash']): 0 | 1 | 2 {
  return dash === 'dotted' ? 1 : dash === 'dashed' ? 2 : 0;
}

/** A line's colour, thickness and style: the reader's, else the chart's `fallback` colour, a thin solid line, at full opacity. */
export function lineLook(style: DrawingStyle | undefined, fallback: string): { color: string; width: 1 | 2 | 3 | 4; dash: 0 | 1 | 2 } {
  return {
    color: withAlpha(fallback, style?.opacity ?? 100),
    width: (style?.width ?? 1) as 1 | 2 | 3 | 4,
    dash: dashNumber(style?.dash),
  };
}

/** A retracement's levels in per cent: the reader's list, else the standard ones. */
export function retracementPercents(style: DrawingStyle | undefined): number[] {
  return style?.levels ?? FIB_RATIOS.map((ratio) => Math.round(ratio * 1000) / 10);
}

/** The label each level of a retracement shows, from the toggles: its per cent, its price, or both. */
export function levelLabel(percent: number, price: string, style: DrawingStyle | undefined): string {
  const showPercent = style?.showPercent ?? true;
  const showPrice = style?.showPrice ?? true;
  const parts = [showPercent ? `${percent.toFixed(1)}%` : null, showPrice ? price : null].filter((part): part is string => part !== null);
  return parts.join('  ');
}

/** The drawing's style as the dialog keeps it: the reader's own values, or none. */
export function styleOf(drawing: Pick<Drawing, 'style'>): DrawingStyle {
  return drawing.style ?? {};
}

/**
 * A retracement's levels as typed in the dialog: numbers from 0 to 500 (per cent) separated by commas, spaces or semicolons, each
 * once, in order, at most twelve. Null when anything is not such a number, or there are too many.
 */
export function parseDrawingLevels(text: string): number[] | null {
  const parts = text.split(/[,;\s]+/).filter((part) => part !== '');
  if (parts.length === 0 || parts.length > MAX_FIB_LEVELS) return null;
  const numbers = parts.map((part) => (/^\d{1,3}(\.\d)?$/.test(part) ? Number(part) : Number.NaN));
  if (numbers.some((n) => !(n >= 0 && n <= 500))) return null;
  return [...new Set(numbers)].sort((x, y) => x - y);
}

export function formatDrawingLevels(levels: readonly number[]): string {
  return levels.join(', ');
}

/** A background's opacity when the reader has not set one: a rectangle is tinted as it always was, a circle a quarter, a retracement none. */
export function defaultFillOpacity(kind: DrawingKind): number {
  return kind === 'rect' || kind === 'long' || kind === 'short' ? 10 : kind === 'circle' ? 25 : 0;
}
