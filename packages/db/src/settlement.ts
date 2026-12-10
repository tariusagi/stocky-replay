import { type Market, isAlwaysOpen, safeParseSymbolId } from '@stocky/core';
import { type Money, ZERO, add, compare, money, subtract } from './money';

/**
 * Settlement: when bought shares can be sold.
 *
 * Vietnamese stocks settle T+2: shares bought on trading day T arrive in the
 * account at noon of the second trading day after, and can be sold from the
 * afternoon session (12:30 in practice; 13:00 is the session's open). Until
 * then they are "incoming", with that time as their ETA. Crypto settles on the
 * spot. Weekends and market holidays are not trading days, so a Friday buy
 * settles on Tuesday, later around a holiday.
 *
 * Everything here is pure: the trading days come in as a `TradingCalendar`,
 * built from the market's own records (see `TradingCalendarRepository`).
 */

/** Trading days from the buy to its settlement. */
export const VN_SETTLEMENT_DAYS = 2;
/** 12:30 in Vietnam (UTC+7), as ms after UTC midnight: 05:30 UTC. */
const VN_SETTLEMENT_TIME_MS = (5 * 60 + 30) * 60_000;
const VN_OFFSET_MS = 7 * 3_600_000;
const DAY_MS = 86_400_000;

/**
 * The Vietnamese market's trading days, as `YYYY-MM-DD`. Inside the span it
 * knows, a date trades only if listed; outside it (far back, or beyond the
 * exchange's published year), every weekday is assumed to.
 */
export interface TradingCalendar {
  readonly days: ReadonlySet<string>;
  readonly first: string | null;
  readonly last: string | null;
}

export function tradingCalendar(dates: Iterable<string>): TradingCalendar {
  const days = new Set<string>();
  for (const date of dates) if (/^\d{4}-\d{2}-\d{2}$/.test(date)) days.add(date);
  const sorted = [...days].sort();
  return { days, first: sorted[0] ?? null, last: sorted.at(-1) ?? null };
}

/** A calendar that knows nothing: every weekday trades. */
export const WEEKDAY_CALENDAR: TradingCalendar = tradingCalendar([]);

/** The Vietnamese calendar date `ms` falls on. */
export function vietnamDate(ms: number): string {
  return new Date(ms + VN_OFFSET_MS).toISOString().slice(0, 10);
}

function dateToUtcMs(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

function nextDate(date: string, step: 1 | -1 = 1): string {
  return new Date(dateToUtcMs(date) + step * DAY_MS).toISOString().slice(0, 10);
}

export function isTradingDay(calendar: TradingCalendar, date: string): boolean {
  const known = calendar.first !== null && calendar.last !== null && date >= calendar.first && date <= calendar.last;
  if (known) return calendar.days.has(date);
  const weekday = new Date(dateToUtcMs(date)).getUTCDay();
  return weekday !== 0 && weekday !== 6;
}

/** The first trading day on or after `date`. */
export function tradingDayOnOrAfter(calendar: TradingCalendar, date: string): string {
  let day = date;
  // A year of holidays in a row is not a calendar; stop well before looping forever.
  for (let i = 0; i < 400 && !isTradingDay(calendar, day); i++) day = nextDate(day);
  return day;
}

/** The trading day `count` trading days after `date` (itself a trading day). */
export function addTradingDays(calendar: TradingCalendar, date: string, count: number): string {
  let day = date;
  for (let added = 0; added < count; ) {
    day = nextDate(day);
    if (isTradingDay(calendar, day)) added += 1;
  }
  return day;
}

/** Whether an instrument's purchases wait for settlement before they can be sold. */
export function settlesLater(symbolId: string): boolean {
  const parsed = safeParseSymbolId(symbolId);
  return parsed !== null && settlementMarket(parsed.market);
}

/** The US market's shares are sold the same day they are bought, so only the Vietnamese ones (and the rest) wait to settle. */
function settlementMarket(market: Market): boolean {
  return !isAlwaysOpen(market) && market !== 'US';
}

/**
 * When shares bought at `tradeTime` can be sold: 12:30 on the second trading
 * day after the trade's, for Vietnamese stocks; at once for crypto. A trade
 * recorded on a non-trading day counts from the next trading day.
 */
export function settlementTime(calendar: TradingCalendar, symbolId: string, tradeTime: number): number {
  if (!settlesLater(symbolId)) return tradeTime;
  const tradeDay = tradingDayOnOrAfter(calendar, vietnamDate(tradeTime));
  const settleDay = addTradingDays(calendar, tradeDay, VN_SETTLEMENT_DAYS);
  // 12:30 Vietnamese time on that day.
  return dateToUtcMs(settleDay) + VN_SETTLEMENT_TIME_MS;
}

// ------------------------------------------------------------------ stock

/** One movement of an instrument's shares: bought (in) or sold (out). */
export interface StockMovement {
  side: 'IN' | 'OUT';
  quantity: Money;
  /** When it traded, epoch ms. */
  time: number;
}

/** Shares bought and not yet settled: they arrive at `availableAt`. */
export interface IncomingLot {
  quantity: Money;
  tradedAt: number;
  availableAt: number;
}

export interface StockPosition {
  /** Everything held: in stock plus incoming. */
  total: Money;
  /** Settled shares, free to sell. */
  inStock: Money;
  incoming: Money;
  /** Incoming lots, soonest first. */
  lots: IncomingLot[];
}

/**
 * An instrument's shares at `at`: what has settled and can be sold, and what
 * is still on its way, with when it arrives. Sales come out of settled shares
 * (a sale of unsettled shares cannot happen; see `firstOversell`).
 */
export function stockAt(
  calendar: TradingCalendar,
  symbolId: string,
  movements: readonly StockMovement[],
  at: number,
): StockPosition {
  let inStock = ZERO;
  let incoming = ZERO;
  const lots: IncomingLot[] = [];
  for (const move of movements) {
    if (move.time > at) continue;
    if (move.side === 'OUT') {
      inStock = subtract(inStock, move.quantity);
      continue;
    }
    const availableAt = settlementTime(calendar, symbolId, move.time);
    if (availableAt <= at) {
      inStock = add(inStock, move.quantity);
    } else {
      incoming = add(incoming, move.quantity);
      lots.push({ quantity: move.quantity, tradedAt: move.time, availableAt });
    }
  }
  lots.sort((a, b) => a.availableAt - b.availableAt);
  return { total: add(inStock, incoming), inStock, incoming, lots };
}

/** A sale of more shares than were in stock when it was made. */
export interface Oversell {
  /** The sale's index in the movements given. */
  index: number;
  time: number;
  quantity: Money;
  /** Settled shares at the time of the sale. */
  inStock: Money;
  /** Shares bought but not yet arrived then, with the earliest arrival. */
  incoming: Money;
  nextAvailableAt: number | null;
}

/**
 * The first sale, in time order, that sells more than was in stock at that
 * moment; null when every sale was covered. Checks the whole history, so a
 * back-dated entry that leaves a later sale uncovered is caught too. Sales at
 * the same moment are taken in the order given.
 */
export function firstOversell(
  calendar: TradingCalendar,
  symbolId: string,
  movements: readonly StockMovement[],
): Oversell | null {
  const order = movements.map((move, index) => ({ move, index })).sort((a, b) => a.move.time - b.move.time || a.index - b.index);
  for (const { move, index } of order) {
    if (move.side !== 'OUT') continue;
    // Everything before this sale, and buys at the same instant (which cannot have settled).
    const before = order
      .filter((o) => o.move.time < move.time || (o.move.time === move.time && o.move.side === 'IN') || (o.move.time === move.time && o.index < index))
      .map((o) => o.move);
    const position = stockAt(calendar, symbolId, before, move.time);
    if (compare(position.inStock, move.quantity) < 0) {
      return {
        index,
        time: move.time,
        quantity: move.quantity,
        inStock: position.inStock.startsWith('-') ? ZERO : position.inStock,
        incoming: position.incoming,
        nextAvailableAt: position.lots[0]?.availableAt ?? null,
      };
    }
  }
  return null;
}

/** Shares in movements, from quantities as strings, e.g. a ledger's. */
export function movement(side: 'IN' | 'OUT', quantity: Money | string, time: number): StockMovement {
  return { side, quantity: money(quantity), time };
}

// ---------------------------------------------------------------- sessions

/** Continuous trading, Vietnamese time, in minutes after midnight: morning and afternoon. */
const VN_SESSIONS: ReadonlyArray<readonly [number, number]> = [
  [9 * 60 + 15, 11 * 60 + 30],
  [13 * 60, 14 * 60 + 30],
];

/**
 * Whether the Vietnamese market trades continuously at `at`: 9:15–11:30 and
 * 13:00–14:30, Vietnamese time, on a trading day. The opening and closing
 * auctions are left out; a paper order at the market needs a price to take.
 */
export function vietnamMarketOpen(calendar: TradingCalendar, at: number): boolean {
  if (!isTradingDay(calendar, vietnamDate(at))) return false;
  const minutes = Math.floor(((at + VN_OFFSET_MS) % DAY_MS) / 60_000);
  return VN_SESSIONS.some(([open, close]) => minutes >= open && minutes < close);
}

/** A session a queued market order fills at the open of: the morning's or, after the lunch break, the afternoon's. */
export interface MarketOrderSession {
  /** The trading day, `YYYY-MM-DD`. */
  date: string;
  part: 'MORNING' | 'AFTERNOON';
  /** When its open price is known (epoch ms): 9:15 when the opening auction ends, or 13:00. */
  opensAt: number;
}

/**
 * The session a market order placed at `placedAt` while the market is shut is filled in. Called only
 * for an order that cannot fill at once: one placed during continuous trading (9:15-11:30, 13:00-14:30
 * on a trading day) fills immediately at the current price and never comes here.
 *
 * Only Vietnamese stocks queue: crypto never closes, so a crypto order is filled at once and this is
 * null. A stock order placed while the market is shut waits for the session at or right after it:
 *  - before 9:15 on a trading day (the pre-open and the opening auction): that day's morning open, the
 *    price the day opens at, settled when the auction ends at 9:15;
 *  - during the lunch break (11:30 to 13:00): that day's afternoon open, the price trading resumes at;
 *  - from 14:30 on (the closing auction included), and on weekends and holidays: the next trading
 *    day's morning open.
 */
export function sessionForMarketOrder(
  calendar: TradingCalendar,
  symbolId: string,
  placedAt: number,
): MarketOrderSession | null {
  if (!settlesLater(symbolId)) return null;
  const today = vietnamDate(placedAt);
  const minutes = Math.floor((((placedAt + VN_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS / 60_000);
  const [morning, afternoon] = VN_SESSIONS;
  const tradingToday = isTradingDay(calendar, today);
  const at = (date: string, minute: number) => dateToUtcMs(date) + minute * 60_000 - VN_OFFSET_MS;
  if (tradingToday && minutes < morning![0]) return { date: today, part: 'MORNING', opensAt: at(today, morning![0]) };
  if (tradingToday && minutes >= morning![1] && minutes < afternoon![0]) {
    return { date: today, part: 'AFTERNOON', opensAt: at(today, afternoon![0]) };
  }
  const date = tradingDayOnOrAfter(calendar, nextDate(today));
  return { date, part: 'MORNING', opensAt: at(date, morning![0]) };
}

/**
 * Which way a ledger row moves an instrument's shares: bought, received as a bonus or subscribed to in a rights
 * issue they come in (and settle like a purchase); sold they go out. Null for a row that moves none (cash, a
 * dividend, a fee).
 */
export function shareMovement(type: string): 'IN' | 'OUT' | null {
  if (type === 'BUY' || type === 'BONUS' || type === 'RIGHTS') return 'IN';
  if (type === 'SELL') return 'OUT';
  return null;
}
