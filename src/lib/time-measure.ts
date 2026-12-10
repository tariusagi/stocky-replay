import type { Candle } from '@stocky/core';

/**
 * The "Time measure" drawing's reading: how many bars lie between two bars, and how long that is on the calendar, as
 * "N bars, 1y2m3d". Pure, so the chart and the panes write it alike.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * The calendar span between two moments as years, months and days ("1y2m3d"; the parts that are zero are left out). A span under a day
 * reads in hours and minutes ("3h20m"), as an intraday chart has no whole days to count. Always positive: the order of the moments is
 * not the reader's concern.
 */
export function durationText(fromMs: number, toMs: number): string {
  const earlier = Math.min(fromMs, toMs);
  const later = Math.max(fromMs, toMs);
  if (later - earlier < DAY_MS) {
    const minutes = Math.round((later - earlier) / 60_000);
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0 && rest === 0) return '0d';
    return `${hours > 0 ? `${hours}h` : ''}${rest > 0 ? `${rest}m` : ''}`;
  }
  const from = new Date(earlier);
  const to = new Date(later);
  let total = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  // The date `n` whole months after the start, kept inside a shorter month (31 Jan + 1 month is the end of February).
  const after = (n: number): number => {
    const month = from.getUTCMonth() + n;
    const first = Date.UTC(from.getUTCFullYear(), month, 1);
    const length = new Date(Date.UTC(from.getUTCFullYear(), month + 1, 0)).getUTCDate();
    return first + (Math.min(from.getUTCDate(), length) - 1) * DAY_MS + (earlier % DAY_MS);
  };
  if (after(total) > later) total -= 1;
  const days = Math.round((later - after(total)) / DAY_MS);
  const years = Math.floor(total / 12);
  const months = total % 12;
  return `${years > 0 ? `${years}y` : ''}${months > 0 ? `${months}m` : ''}${days > 0 ? `${days}d` : ''}` || '0d';
}

/** A moment's position in the bars: its index when it is a loaded bar, counted on past the last bar by whole intervals. */
function positionOf(bars: readonly Candle[], time: number, intervalMs: number): number {
  const last = bars[bars.length - 1]!;
  if (time > last.time) return bars.length - 1 + Math.round((time - last.time) / intervalMs);
  let low = 0;
  let high = bars.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (bars[mid]!.time < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** How many bars apart two moments are: the difference of their positions among the bars. */
export function barsBetween(bars: readonly Candle[], aMs: number, bMs: number, intervalMs: number): number {
  if (bars.length === 0) return 0;
  return Math.abs(positionOf(bars, aMs, intervalMs) - positionOf(bars, bMs, intervalMs));
}

/** The words written on a time measure: "12 bars, 2m1d". `bars` words the count (its own translation). */
export function timeMeasureLabel(
  bars: readonly Candle[],
  aMs: number,
  bMs: number,
  intervalMs: number,
  barsWord: (count: number) => string,
): string {
  return `${barsWord(barsBetween(bars, aMs, bMs, intervalMs))}, ${durationText(aMs, bMs)}`;
}
