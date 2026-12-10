import { type Candle, type Quote, alignToInterval } from './quote';
import { sessionDateOf } from './session';

/**
 * The session a quote is of: the one it says, or, for a quote that does not say (one restored from storage is not trusted as of a
 * session), the Vietnamese day its figures are for, which its timestamp gives. Null for a market that never closes.
 */
export function sessionDateOfQuote(symbolId: string, quote: Pick<Quote, 'sessionDate' | 'timestamp'>): string | null {
  return quote.sessionDate ?? sessionDateOf(symbolId, quote.timestamp);
}

/**
 * The daily bar of the session a quote is of, from the quote's own open, range, price and volume; null when the
 * quote cannot make one (no session, or no open yet). The venue's daily series has no bar for a session until long
 * after it, so this is the bar a chart needs for it.
 */
export function sessionBarFromQuote(quote: Pick<Quote, 'sessionDate' | 'open' | 'high' | 'low' | 'price' | 'volume'>): Candle | null {
  if (!quote.sessionDate || quote.open === null || quote.open === undefined) return null;
  const time = Date.parse(`${quote.sessionDate}T00:00:00Z`);
  if (Number.isNaN(time) || !(quote.price > 0) || !(quote.open > 0)) return null;
  return {
    time,
    open: quote.open,
    high: Math.max(quote.high ?? quote.price, quote.open, quote.price),
    low: Math.min(quote.low ?? quote.price, quote.open, quote.price),
    close: quote.price,
    volume: quote.volume ?? 0,
  };
}

/**
 * A series of daily bars with the session in progress (or the last one the venue has not published yet) on its end:
 * replaces the bar of the same day, appends a later one, and leaves the series alone when the bar is older than its
 * last. Never adds a bar for a day that did not trade, since `forming` is a session's own.
 */
export function withFormingDaily(daily: readonly Candle[], forming: Candle | null): Candle[] {
  if (!forming) return [...daily];
  const last = daily[daily.length - 1];
  if (!last || forming.time > last.time) return [...daily, forming];
  if (forming.time === last.time) return [...daily.slice(0, -1), forming];
  return [...daily];
}

/**
 * A series of weekly or monthly bars with the current period's, built from the daily bars of that period (the last of them the
 * forming one): the period opens at its first day's open, and holds the range and the volume of them all. Replaces the bar of
 * that period if the series has one, else appends it. Weekly bars open on Monday 00:00 UTC, monthly ones on the first.
 */
export function withFormingPeriod(periods: readonly Candle[], dailyBars: readonly Candle[], interval: '1w' | '1M'): Candle[] {
  const last = dailyBars[dailyBars.length - 1];
  if (!last) return [...periods];
  const time = alignToInterval(last.time, interval);
  const days = dailyBars.filter((bar) => alignToInterval(bar.time, interval) === time);
  const first = days[0]!;
  const period: Candle = {
    time,
    open: first.open,
    high: Math.max(...days.map((bar) => bar.high)),
    low: Math.min(...days.map((bar) => bar.low)),
    close: last.close,
    volume: days.reduce((sum, bar) => sum + bar.volume, 0),
  };
  const end = periods[periods.length - 1];
  if (!end || time > end.time) return [...periods, period];
  if (time === end.time) return [...periods.slice(0, -1), period];
  return [...periods];
}

/** A series of weekly bars with the current week's: see {@link withFormingPeriod}. */
export function withFormingWeek(weekly: readonly Candle[], dailyBars: readonly Candle[]): Candle[] {
  return withFormingPeriod(weekly, dailyBars, '1w');
}
