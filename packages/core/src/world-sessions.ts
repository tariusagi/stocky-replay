import { type Market, isWorldMarket } from './market';

/**
 * When the world markets trade, read from their own clocks. A market with a weekly pattern of sessions in its own time zone
 * (a stock exchange) is open between those sessions on its weekdays; a market that trades around the clock from Sunday to
 * Friday (currency pairs, metals and oil, the CFD indexes) is open on that week-long run, which the forex week starts at
 * 22:00 UTC on Sunday and ends at 22:00 UTC on Friday. Public holidays are not known here: a holiday reads as a trading day.
 */

interface ExchangeClock {
  /** The IANA time zone the exchange's sessions are kept in. */
  zone: string;
  /** Sessions as [open, close) in minutes after the local midnight, Monday to Friday. */
  sessions: ReadonlyArray<readonly [number, number]>;
}

/** The US exchanges' regular session: 09:30 to 16:00 Eastern, Monday to Friday. */
const NEW_YORK_CLOCK: ExchangeClock = { zone: 'America/New_York', sessions: [[9 * 60 + 30, 16 * 60]] };

const EXCHANGE_CLOCKS: Partial<Record<Market, ExchangeClock>> = { NYSE: NEW_YORK_CLOCK, US: NEW_YORK_CLOCK };

const FOREX_WEEK_OPEN_UTC = 22 * 60;
const FOREX_WEEK_CLOSE_UTC = 22 * 60;

interface LocalClock {
  /** 0 is Sunday. */
  weekday: number;
  /** Minutes after the local midnight. */
  minutes: number;
  /** The local calendar date, `YYYY-MM-DD`. */
  date: string;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function localClock(zone: string, at: number): LocalClock {
  let formatter = formatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(zone, formatter);
  }
  const parts = Object.fromEntries(formatter.formatToParts(new Date(at)).map((part) => [part.type, part.value]));
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday!);
  return {
    weekday,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    date: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

/** Whether a world market is trading at `at`. Null for a market that is not a world one. */
export function worldMarketOpen(market: Market, at: number): boolean | null {
  if (!isWorldMarket(market)) return null;
  const clock = EXCHANGE_CLOCKS[market];
  if (!clock) return forexWeekOpen(at);
  const local = localClock(clock.zone, at);
  if (local.weekday === 0 || local.weekday === 6) return false;
  return clock.sessions.some(([open, close]) => local.minutes >= open && local.minutes < close);
}

function forexWeekOpen(at: number): boolean {
  const utc = new Date(at);
  const weekday = utc.getUTCDay();
  const minutes = utc.getUTCHours() * 60 + utc.getUTCMinutes();
  if (weekday === 6) return false;
  if (weekday === 5) return minutes < FOREX_WEEK_CLOSE_UTC;
  if (weekday === 0) return minutes >= FOREX_WEEK_OPEN_UTC;
  return true;
}

/**
 * The trading day a world market's moment belongs to, `YYYY-MM-DD`: the exchange's own date for a stock exchange, the UTC
 * date for a market that trades around the clock. Null for a market that is not a world one.
 */
export function worldSessionDate(market: Market, at: number): string | null {
  if (!isWorldMarket(market)) return null;
  const clock = EXCHANGE_CLOCKS[market];
  if (clock) return localClock(clock.zone, at).date;
  return new Date(at).toISOString().slice(0, 10);
}
