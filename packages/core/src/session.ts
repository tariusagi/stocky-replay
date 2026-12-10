import { vietnamDay } from './freshness';
import { isAlwaysOpen, isWorldMarket } from './market';
import type { Candle, Quote, Tick } from './quote';
import { marketOf } from './symbol';
import { worldSessionDate } from './world-sessions';

/**
 * The trading session a moment belongs to, `YYYY-MM-DD`, for a market with sessions; null for one that never closes. The
 * date is Vietnam's, except for a world market, which is its own exchange's (or the UTC date for a market that trades
 * around the clock). A live trade happens in the session of its own day.
 */
export function sessionDateOf(symbolId: string, at: number): string | null {
  const market = marketOf(symbolId);
  if (isAlwaysOpen(market)) return null;
  return isWorldMarket(market) ? worldSessionDate(market, at) : vietnamDay(at);
}

/** The session a daily bar is of: the Vietnamese date its UTC-midnight open stands for. */
export function sessionDateOfBar(barOpenTime: number): string {
  return vietnamDay(barOpenTime);
}

/** Whether `incoming` is of an earlier session than `held`: figures that must not replace newer ones. */
export function isOlderSession(incoming: Pick<Quote, 'sessionDate'>, held: Pick<Quote, 'sessionDate'>): boolean {
  return Boolean(incoming.sessionDate && held.sessionDate && incoming.sessionDate < held.sessionDate);
}

/**
 * A live trade folded into the quote held for its symbol: the one place that says how a tick changes a quote, for
 * the gateway's store, the hub's cache and the browser alike.
 *
 * A tick is narrow (the trade, and what the venue sends with it), so a held quote's open, range, volume and
 * previous close carry over, but only when they are of the tick's own session. For a market with sessions the
 * held quote must say which session it is of; one that does not (or is of an earlier one) is not carried, and the
 * quote starts the session from the tick: its open and range from what the tick carries, else from its price.
 * Nothing is invented: an open the tick does not carry is left null.
 *
 * The change is measured from the previous close the tick names, or else the held one; with neither it is
 * whatever the tick says, which a provider with no reference reports as 0.
 */
export function foldTick(tick: Tick, previous?: Quote | null): Quote {
  const session = sessionDateOf(tick.symbolId, tick.timestamp);
  // A market that never closes has one continuous window: what is held always applies.
  const carry = previous && (session === null || previous.sessionDate === session) ? previous : null;

  const previousClose = tick.previousClose ?? carry?.previousClose ?? null;
  let change = tick.change;
  let changePercent = tick.changePercent;
  if (session !== null && tick.previousClose == null && previousClose !== null) {
    change = tick.price - previousClose;
    changePercent = previousClose ? (change / previousClose) * 100 : 0;
  }

  // The venue's own range for the session, when the trade carries it, is the range: nothing held can widen it. Without
  // it the range is built, from the held one (of this session) and the price.
  const high = Math.max(tick.sessionHigh ?? carry?.high ?? tick.price, tick.price);
  const low = Math.min(tick.sessionLow ?? carry?.low ?? tick.price, tick.price);
  return {
    symbolId: tick.symbolId,
    price: tick.price,
    change,
    changePercent,
    open: tick.sessionOpen ?? carry?.open ?? null,
    high,
    low,
    previousClose,
    volume: tick.volume ?? carry?.volume ?? null,
    quoteVolume: carry?.quoteVolume ?? null,
    timestamp: tick.timestamp,
    sessionDate: session,
  };
}

/**
 * The session's daily bar (forming, from a venue's stream) folded into the quote held for the symbol: the open,
 * range and volume are the venue's own for the whole session, so they replace what was built from ticks. The price
 * stays the held quote's when it is of the same session, since a trade tick may be newer than the bar. Returns the
 * held quote unchanged when the bar is of an earlier session.
 */
export function foldSessionBar(symbolId: string, bar: Candle, previous: Quote | null | undefined, at: number): Quote {
  const session = sessionDateOfBar(bar.time);
  if (previous && isOlderSession({ sessionDate: session }, previous)) return previous;
  const carry = previous && previous.sessionDate === session ? previous : null;
  const price = carry?.price ?? bar.close;
  const previousClose = carry?.previousClose ?? null;
  const change = previousClose === null ? (carry?.change ?? 0) : price - previousClose;
  return {
    symbolId,
    price,
    change,
    changePercent: previousClose ? (change / previousClose) * 100 : (carry?.changePercent ?? 0),
    open: bar.open,
    // The bar is the venue's own range for the whole session; only the price, which may be newer, can lie outside it.
    high: Math.max(bar.high, price),
    low: Math.min(bar.low, price),
    previousClose,
    volume: bar.volume,
    quoteVolume: carry?.quoteVolume ?? null,
    timestamp: carry?.timestamp ?? at,
    sessionDate: session,
  };
}
