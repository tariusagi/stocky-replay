import { VIETNAM_OFFSET_MS } from './daily-bars';
import { type Market, isAlwaysOpen, isWorldMarket } from './market';
import { worldMarketOpen } from './world-sessions';

const DAY_MS = 86_400_000;

/**
 * Whether a piece of market data is recent enough to serve without asking the
 * venue for it again.
 *
 * One rule covers every case: **data is fresh if it was fetched after the point
 * it could last have changed.** While the market is open that point is a moment
 * ago; while it is closed it is the last session's close, because nothing has
 * happened since.
 *
 * That single idea is what makes the awkward cases fall out rather than needing
 * their own rules:
 *
 * - A Vietnamese quote fetched on Friday at 15:12 is fresh all weekend, and
 *   through a holiday, and on Monday morning until the market opens — because
 *   the last close has not moved in any of that time.
 * - One fetched at 14:58 is not: the session closed at 15:10, so it is now a
 *   mid-session price being shown as the day's.
 * - A closed daily bar never goes stale, since its close is final.
 * - Crypto never closes, so its rule is a plain short TTL at every hour.
 *
 * Nothing here is about how *old* the data is in wall-clock terms. Age is the
 * wrong measure: ten minutes old is stale during a session and perfectly good
 * on a Sunday.
 */

/** The Vietnamese session's close, in minutes after Vietnamese midnight. */
export const VIETNAM_CLOSE_MINUTES = 15 * 60 + 10;

/** How long a quote stays fresh while its market is trading. */
export const OPEN_TTL_MS = 60_000;

/**
 * How long a world market's quote stays fresh once the market has closed. Their sessions are not in the Vietnamese close table
 * below, so rather than find the last close, a closed world quote is refetched hourly: the price it holds does not move until
 * the next session.
 */
export const WORLD_CLOSED_TTL_MS = 3_600_000;

/**
 * The trading days a caller knows about, as `YYYY-MM-DD`.
 *
 * Deliberately structural rather than importing the database's `TradingCalendar`:
 * this is pure logic about time, and `packages/core` sits below the package that
 * owns that type. Anything with these three fields fits — including a plain
 * object in a test.
 *
 * Outside the span it knows (`first`..`last`), every weekday is assumed to trade,
 * which is the same assumption the calendar itself makes.
 */
export interface TradingDays {
  readonly days: ReadonlySet<string>;
  readonly first: string | null;
  readonly last: string | null;
}

/** A calendar that knows nothing: every weekday trades. */
export const NO_HOLIDAYS: TradingDays = { days: new Set(), first: null, last: null };

/** The Vietnamese calendar date `ms` falls on, `YYYY-MM-DD`. */
export function vietnamDay(at: number): string {
  return new Date(at + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
}

/** Minutes after Vietnamese midnight. */
function vietnamMinutes(at: number): number {
  return Math.floor(((at + VIETNAM_OFFSET_MS) % DAY_MS) / 60_000);
}

/** Whether the calendar says this date trades. */
export function tradesOn(calendar: TradingDays, date: string): boolean {
  const known = calendar.first !== null && calendar.last !== null && date >= calendar.first && date <= calendar.last;
  if (known) return calendar.days.has(date);
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekday !== 0 && weekday !== 6;
}

/**
 * The moment a market's prices last stopped changing, at or before `now`.
 *
 * For crypto, which never stops, that is `now` itself — the caller's TTL is what
 * bounds freshness. For a session market it is the close of the most recent
 * session that has finished: today's close if the market has closed already,
 * otherwise the previous trading day's.
 */
export function lastSessionClose(market: Market, now: number, calendar: TradingDays = NO_HOLIDAYS): number {
  if (isAlwaysOpen(market)) return now;

  // Walk back to the most recent day that traded, giving up rather than looping
  // forever on a calendar with a hole in it.
  let date = vietnamDay(now);
  for (let i = 0; i < 400 && !tradesOn(calendar, date); i++) {
    date = vietnamDay(Date.parse(`${date}T00:00:00Z`) - DAY_MS);
  }

  const closeToday = Date.parse(`${date}T00:00:00Z`) + VIETNAM_CLOSE_MINUTES * 60_000 - VIETNAM_OFFSET_MS;
  // Before today's close the market has not finished: the last one that did was
  // the previous trading day's.
  if (now >= closeToday) return closeToday;

  let previous = vietnamDay(Date.parse(`${date}T00:00:00Z`) - DAY_MS);
  for (let i = 0; i < 400 && !tradesOn(calendar, previous); i++) {
    previous = vietnamDay(Date.parse(`${previous}T00:00:00Z`) - DAY_MS);
  }
  return Date.parse(`${previous}T00:00:00Z`) + VIETNAM_CLOSE_MINUTES * 60_000 - VIETNAM_OFFSET_MS;
}

/**
 * Whether data fetched at `fetchedAt` may be served at `now` without refetching.
 *
 * A missing `fetchedAt` (null, or a row that predates the column) is never
 * fresh: not knowing when something was fetched is not the same as knowing it
 * was fetched recently.
 */
export function isFresh(
  fetchedAt: number | null | undefined,
  market: Market,
  now: number,
  calendar: TradingDays = NO_HOLIDAYS,
): boolean {
  if (fetchedAt == null) return false;
  // A clock that has gone backwards, or a row stamped in the future: treat as
  // unusable rather than fresh forever.
  if (fetchedAt > now) return false;

  if (isAlwaysOpen(market)) return now - fetchedAt < OPEN_TTL_MS;

  // While the session is running, a quote is worth a minute.
  const inSession = isOpen(market, now, calendar);
  if (isWorldMarket(market)) return now - fetchedAt < (inSession ? OPEN_TTL_MS : WORLD_CLOSED_TTL_MS);
  const close = lastSessionClose(market, now, calendar);
  if (inSession) return now - fetchedAt < OPEN_TTL_MS;
  // Closed: anything fetched after the last close is current, however old.
  return fetchedAt >= close;
}

/** Whether a session market is trading at `now`: a trading day, between its sessions. */
export function isOpen(market: Market, now: number, calendar: TradingDays = NO_HOLIDAYS): boolean {
  if (isAlwaysOpen(market)) return true;
  const world = worldMarketOpen(market, now);
  if (world !== null) return world;
  if (!tradesOn(calendar, vietnamDay(now))) return false;
  const minutes = vietnamMinutes(now);
  return SESSIONS.some(([open, close]) => minutes >= open && minutes <= close);
}

/** The Vietnamese trading sessions, in minutes after Vietnamese midnight. */
const SESSIONS: ReadonlyArray<readonly [number, number]> = [
  [9 * 60, 11 * 60 + 30],
  [13 * 60, 15 * 60],
];

/**
 * How long data fetched now stays fresh, in ms.
 *
 * While the market is open, the answer is the TTL. Once it has closed, what is
 * fetched now is current until the *next* session's close — so this finds the
 * close that comes after `now`, not the most recent one before it.
 */
export function freshForMs(market: Market, now: number, calendar: TradingDays = NO_HOLIDAYS): number {
  if (isAlwaysOpen(market)) return OPEN_TTL_MS;
  if (isOpen(market, now, calendar)) return OPEN_TTL_MS;
  if (isWorldMarket(market)) return WORLD_CLOSED_TTL_MS;
  return Math.max(0, nextSessionClose(market, now, calendar) - now);
}

/**
 * The first session close strictly after `now`.
 *
 * Walks forward a day at a time rather than asking `lastSessionClose` about a
 * future moment: that function answers "what closed most recently", which for a
 * Saturday is still Friday, and Friday's close is already behind us.
 */
export function nextSessionClose(market: Market, now: number, calendar: TradingDays = NO_HOLIDAYS): number {
  if (isAlwaysOpen(market)) return now + OPEN_TTL_MS;
  for (let i = 1; i <= 400; i++) {
    const close = lastSessionClose(market, now + i * DAY_MS, calendar);
    // The first close found that is genuinely ahead of `now`.
    if (close > now) return close;
  }
  return now + OPEN_TTL_MS;
}