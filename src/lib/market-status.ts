import { isOpen, isWorldMarket, safeParseSymbolId } from '@stocky/core';

/**
 * Whether a market is trading right now, for a chart's open/closed dot:
 * crypto always; Vietnamese stocks on weekdays 09:00–11:30 and 13:00–14:45
 * Vietnam time (holidays are not known here, so one reads open); the world
 * markets on their own hours.
 */
export function isMarketOpen(symbolId: string, now: number = Date.now()): boolean {
  if (symbolId.startsWith('CRYPTO:')) return true;
  const market = safeParseSymbolId(symbolId)?.market;
  if (market && isWorldMarket(market)) return isOpen(market, now);
  const local = new Date(now + 7 * 3_600_000);
  const day = local.getUTCDay();
  if (day === 0 || day === 6) return false;
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  return (minutes >= 9 * 60 && minutes < 11 * 60 + 30) || (minutes >= 13 * 60 && minutes < 14 * 60 + 45);
}

/** The venue a symbol trades on, as a chart's legend names it: "HOSE", "UPCOM", "Binance". */
export function venueOf(symbolId: string): string {
  const market = symbolId.slice(0, symbolId.indexOf(':'));
  return market === 'CRYPTO' ? 'Binance' : market;
}

/** An interval as charts label it: 1D, 1W, 4h, 15m. */
export function intervalLabel(interval: string): string {
  return /[dw]$/.test(interval) ? interval.toUpperCase() : interval;
}
