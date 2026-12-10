import { intervalToMs } from '@stocky/core';
import type { VolumeProfile } from '@stocky/indicators';

/**
 * What the chart needs to draw volume profiles: which sessions a run of bars falls into, where a profile is shown, and a
 * profile's bands as pixels. The profiles themselves are `volumeProfile` in the indicators package; nothing here reads a chart.
 */

const DAY_MS = 86_400_000;

export type SessionPeriod = 'daily' | 'weekly' | 'monthly';

/**
 * Where a session profile is shown, by the length of the chart's bars. A day's profile needs bars shorter than a day to have
 * anything to spread; a week's is drawn on daily bars only; a month's on daily and weekly ones. Anywhere else the chart draws
 * nothing, rather than a profile of one bar or of a handful of huge ones.
 */
export function sessionProfileShown(period: SessionPeriod, barMs: number): boolean {
  if (!(barMs > 0)) return false;
  if (period === 'daily') return barMs < DAY_MS;
  if (period === 'weekly') return barMs === DAY_MS;
  return barMs === DAY_MS || barMs === intervalToMs('1w');
}

/**
 * How far to shift a daily or longer bar's time to land on the exchange's own midnight. A Vietnamese daily bar opens at midnight
 * Vietnam time, which is 17:00 UTC the evening before: read in UTC it would fall into the previous day, and a Monday's bar into
 * the previous week. The shift is whatever brings the first bar's time to a whole day, and zero for bars that already are (a coin's)
 * and for intraday bars, whose session lies inside one UTC day either way.
 */
export function sessionShiftMs(firstTimeMs: number, barMs: number): number {
  if (barMs < DAY_MS) return 0;
  const into = ((firstTimeMs % DAY_MS) + DAY_MS) % DAY_MS;
  return into === 0 ? 0 : DAY_MS - into;
}

/** The session a moment falls in, as a number that differs from one session to the next: the day, the Monday-start week, the month. */
export function sessionKey(period: SessionPeriod, ms: number): number {
  const days = Math.floor(ms / DAY_MS);
  if (period === 'daily') return days;
  // 1 January 1970 was a Thursday, so counting weeks from the Monday three days before it keeps a week Monday to Sunday.
  if (period === 'weekly') return Math.floor((days + 3) / 7);
  const date = new Date(ms);
  return date.getUTCFullYear() * 12 + date.getUTCMonth();
}

/** A run of bars in one session: the first and last index, inclusive. */
export interface SessionSpan {
  from: number;
  to: number;
}

/** The sessions the bars fall into, in order, as runs of consecutive indexes. `times` are bar open times in ms, oldest first. */
export function sessionSpans(times: readonly number[], period: SessionPeriod, shiftMs = 0): SessionSpan[] {
  const spans: SessionSpan[] = [];
  let key: number | null = null;
  for (let i = 0; i < times.length; i++) {
    const k = sessionKey(period, times[i]! + shiftMs);
    if (k !== key) {
      spans.push({ from: i, to: i });
      key = k;
    } else {
      spans[spans.length - 1]!.to = i;
    }
  }
  return spans;
}

/** One band of a profile as pixels: its edges, and how far the up and the down volume reach from the anchor. */
export interface PixelRow {
  top: number;
  bottom: number;
  up: number;
  down: number;
  inValueArea: boolean;
}

/** A profile ready to paint: bands growing from `anchorX` in `direction` (1 to the right, -1 to the left), and the lines across it. */
export interface ProfileLayout {
  anchorX: number;
  direction: 1 | -1;
  rows: PixelRow[];
  /** The point of control's y, and the value area's top and bottom, when the bands can be placed. */
  pocY: number | null;
  valueTop: number | null;
  valueBottom: number | null;
  /** The x extent of the lines across the profile (the point of control, the value area's edges). */
  lineFrom: number;
  lineTo: number;
  /** A fixed range's two edges, drawn as dashed vertical lines the height of the pane. */
  frame?: { x0: number; x1: number };
  /** The points a drawing is held by, drawn as small dots. */
  handles?: Array<{ x: number; y: number }>;
}

export interface ProfileBox {
  anchorX: number;
  direction: 1 | -1;
  /** How far the busiest band reaches, in pixels. */
  maxWidth: number;
  lineFrom: number;
  lineTo: number;
}

/**
 * A profile's bands as pixels, on a price-to-y scale: each band spans its own prices, and reaches out from the anchor in
 * proportion to its volume against the busiest band. Null when no band can be placed (the prices are off the scale).
 */
/** The opacity (%) a profile's value-area bands have unless the reader changes it: what the profiles were always drawn at. */
export const DEFAULT_PROFILE_OPACITY = 50;

/**
 * The alphas a profile's bars are painted with for an opacity in %: the value area's bands at that opacity, the bands outside it
 * at 48% of it (they were 0.24 against 0.5), and both raised a step while the profile is highlighted, never past fully opaque.
 */
export function profileAlphas(opacityPct: number, highlighted = false): { insideAlpha: number; outsideAlpha: number } {
  const inside = Math.min(1, Math.max(0.05, opacityPct / 100));
  const outside = inside * 0.48;
  return highlighted ? { insideAlpha: Math.min(1, inside + 0.35), outsideAlpha: Math.min(1, outside + 0.26) } : { insideAlpha: inside, outsideAlpha: outside };
}

/**
 * Where the visible range profile sits: its bands reach from the left edge of the plot (side 0) or from the right edge (side 1)
 * across `fraction` of the plot's width, and the point of control and the value area's edges run across the same stretch.
 */
export function vrvpBox(side: number, plotWidth: number, fraction: number): ProfileBox {
  const reach = plotWidth * fraction;
  return side === 1
    ? { anchorX: plotWidth, direction: -1, maxWidth: reach, lineFrom: plotWidth - reach, lineTo: plotWidth }
    : { anchorX: 0, direction: 1, maxWidth: reach, lineFrom: 0, lineTo: reach };
}

export function layoutProfile(profile: VolumeProfile, box: ProfileBox, priceToY: (price: number) => number | null): ProfileLayout | null {
  const rows: PixelRow[] = [];
  let pocY: number | null = null;
  let valueTop: number | null = null;
  let valueBottom: number | null = null;
  const scale = profile.maxVolume > 0 ? box.maxWidth / profile.maxVolume : 0;
  profile.rows.forEach((row, index) => {
    const a = priceToY(row.high);
    const b = priceToY(row.low);
    if (a === null || b === null) return;
    const top = Math.min(a, b);
    const bottom = Math.max(a, b);
    const inValueArea = index >= profile.valueAreaFrom && index <= profile.valueAreaTo;
    rows.push({ top, bottom, up: row.up * scale, down: row.down * scale, inValueArea });
    if (index === profile.pocIndex) pocY = (top + bottom) / 2;
    if (index === profile.valueAreaTo) valueTop = top;
    if (index === profile.valueAreaFrom) valueBottom = bottom;
  });
  if (rows.length === 0) return null;
  return { anchorX: box.anchorX, direction: box.direction, rows, pocY, valueTop, valueBottom, lineFrom: box.lineFrom, lineTo: box.lineTo };
}
