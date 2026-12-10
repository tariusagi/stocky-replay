import { isAlwaysOpen } from './market';
import { type Interval, alignToInterval, intervalToMs } from './quote';
import { marketOf } from './symbol';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** Vietnam is UTC+7, without daylight saving. */
export const VIETNAM_OFFSET_MS = 7 * HOUR_MS;
/** A session opens at 09:00 and, with its closing auctions and put-through deals, is over by 15:05 (local). */
const SESSION_OPENS_MS = 9 * HOUR_MS;
/** ... which is 08:05 UTC, counted from the UTC midnight a daily bar opens on. */
const SESSION_OVER_FROM_BAR_OPEN_MS = 15 * HOUR_MS + 5 * 60_000 - VIETNAM_OFFSET_MS;

/**
 * Whether a bar is final and may be cached for good. A Vietnamese daily bar
 * (opening on its date's UTC midnight) is final once its session is over, not
 * a whole UTC day later, so the day's bar is cached the evening it trades
 * rather than being asked of the venue again on every chart until morning.
 */
export function isBarClosed(symbolId: string, interval: Interval, openTime: number, now: number): boolean {
  if (interval === '1d' && !isAlwaysOpen(marketOf(symbolId))) return openTime + SESSION_OVER_FROM_BAR_OPEN_MS <= now;
  return openTime + intervalToMs(interval) <= now;
}

/**
 * The open time of the newest bar that can exist by `now`. For a Vietnamese
 * daily bar that is the latest weekday session that has started: weekends,
 * and mornings before 09:00, have nothing newer than the session before, so
 * cached bars up to it are all there is.
 */
export function latestBarOpen(symbolId: string, interval: Interval, now: number): number {
  if (interval !== '1d' || isAlwaysOpen(marketOf(symbolId))) return alignToInterval(now, interval);
  const local = now + VIETNAM_OFFSET_MS;
  let day = Math.floor(local / DAY_MS) * DAY_MS;
  if (local - day < SESSION_OPENS_MS) day -= DAY_MS;
  // Saturday and Sunday (a holiday is not known here: it costs one look).
  while ([0, 6].includes(new Date(day).getUTCDay())) day -= DAY_MS;
  return day;
}
