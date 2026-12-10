/**
 * Display formatting. Every function here is presentation-only — never feed a
 * formatted string back into a calculation.
 */

/**
 * Crypto prices span nine orders of magnitude, from BTC near $76,000 to SHIB
 * near $0.000009. A fixed two decimals would render most of the long tail as
 * "$0.00", so precision scales with magnitude.
 */
export function formatPrice(value: number, currency: string = 'USD'): string {
  const magnitude = Math.abs(value);
  // Dong have no minor unit in practice: stock prices are whole, e.g. 60,600 ₫.
  if (currency === 'VND') {
    return `${Math.round(value).toLocaleString('en-US')} ₫`;
  }
  let decimals: number;
  if (magnitude === 0) decimals = 2;
  else if (magnitude >= 1000) decimals = 2;
  else if (magnitude >= 1) decimals = 2;
  else if (magnitude >= 0.01) decimals = 4;
  else if (magnitude >= 0.0001) decimals = 6;
  else decimals = 8;

  const formatted = value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  // Index values are points, not money.
  return currency === 'PTS' ? formatted : `$${formatted}`;
}

/** The Vietnamese market indexes, whose values are points rather than prices. */
const INDEX_TICKERS = new Set(['VNINDEX', 'VN30', 'VN100', 'HNXINDEX', 'HNX30', 'UPCOMINDEX']);

/**
 * How a symbol's prices are shown: dollars for crypto, dong for Vietnamese
 * stocks, and points for the Vietnamese indexes.
 */
export function priceCurrency(symbolId: string): 'USD' | 'VND' | 'PTS' {
  const idx = symbolId.indexOf(':');
  const market = idx === -1 ? '' : symbolId.slice(0, idx);
  if (market === 'CRYPTO' || market === '') return 'USD';
  // The composite (ICB) indexes are points, as the Vietnamese indexes are, and so are the world's CFD indexes.
  if (market === 'ICB' || market === 'WORLD_INDEX') return 'PTS';
  if (market === 'FOREX' || market === 'COMMODITY' || market === 'NYSE' || market === 'US') return 'USD';
  return INDEX_TICKERS.has(symbolId.slice(idx + 1)) ? 'PTS' : 'VND';
}

/**
 * How a whole portfolio's figures are shown, from the instruments it holds.
 *
 * A portfolio is not quoted in one currency: the same account can hold dong
 * stocks and dollar coins, and its cash is a single number that cannot be both.
 * Holdings are what decide it — a portfolio of Vietnamese stocks is a dong
 * portfolio, whatever its `baseCurrency` row happens to say (that field
 * defaults to USD and is not what a user picks).
 *
 * One holding both is `MIXED`, and its totals are not a figure in any currency:
 * dong and dollars cannot be added without a rate. Calling such a portfolio
 * "dong", which is what this used to do, printed a $60,000 crypto position as
 * "60,000 ₫". An empty portfolio keeps the row's own currency, there being no
 * holdings to speak for it.
 */
export function portfolioCurrency(
  symbolIds: readonly string[],
  fallback: string = 'USD',
): 'USD' | 'VND' | 'PTS' | 'MIXED' {
  const currencies = new Set(symbolIds.filter((id) => id !== '').map(priceCurrency));
  // Points are an index, not money: a portfolio of nothing but an index is a dong one.
  const money = new Set([...currencies].filter((currency) => currency !== 'PTS'));
  if (money.size > 1) return 'MIXED';
  if (currencies.has('VND')) return 'VND';
  if (currencies.has('PTS')) return 'VND';
  if (currencies.has('USD')) return 'USD';
  return fallback === 'VND' ? 'VND' : 'USD';
}

/** Whether the symbol trades in daily sessions (Vietnam) rather than around the clock. */
export function hasSessions(symbolId: string): boolean {
  return priceCurrency(symbolId) !== 'USD';
}

/**
 * A quote's traded amount for the volume column: traded value where the venue
 * gives it (crypto), else the share count (Vietnam).
 */
export function formatQuoteVolume(
  quote: { quoteVolume: number | null; volume: number | null },
  /** The share unit in the interface language, e.g. "sh" or "CP"; null for a row that names no unit at all. */
  sharesUnit: string | null = 'sh',
): string {
  if (quote.quoteVolume != null) return `$${formatCompact(quote.quoteVolume)}`;
  if (quote.volume != null) return sharesUnit === null ? formatCompact(quote.volume) : `${formatCompact(quote.volume)} ${sharesUnit}`;
  return '—';
}

/**
 * A money figure with thousands separators and no currency mark, for a table
 * whose unit is stated once in its heading rather than repeated on every row.
 *
 * Dong are whole in practice, so they carry no decimals; dollars keep their two.
 * The grouping is the point: 4620364464 reads as 4,620,364,464.
 */
export function formatAmount(value: number, currency: string = 'USD'): string {
  const decimals = currency === 'VND' || currency === 'PTS' ? 0 : 2;
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** Compact notation for volume and market cap: 1.2B, 340.5M, 12.3K. */
export function formatCompact(value: number): string {
  const magnitude = Math.abs(value);
  if (magnitude >= 1e12) return `${(value / 1e12).toFixed(2)}T`;
  if (magnitude >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (magnitude >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (magnitude >= 1e3) return `${(value / 1e3).toFixed(2)}K`;
  return value.toFixed(2);
}

/** An amount in billions, millions or thousands, for a tight space: 2.87B, 450.20M, 12.30K, and the plain figure below a thousand. */
export function formatShortAmount(value: number): string {
  const magnitude = Math.abs(value);
  if (magnitude >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
  if (magnitude >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
  if (magnitude >= 1e3) return `${(value / 1e3).toFixed(2)}K`;
  return String(Math.round(value));
}

/** Always signed, so the direction reads without relying on colour alone. */
export function formatPercent(value: number): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(2)}%`;
}

export function formatChange(value: number, currency: string = 'USD'): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${formatPrice(Math.abs(value), currency)}`;
}

/**
 * An arrow glyph paired with every percentage. Colour alone is not an accessible
 * way to encode up versus down.
 */
export function directionGlyph(value: number): string {
  if (value > 0) return '↑';
  if (value < 0) return '↓';
  return '→';
}

export function directionClass(value: number): string {
  if (value > 0) return 'text-up';
  if (value < 0) return 'text-down';
  return 'text-text-muted';
}

/** Splits `CRYPTO:BTCUSDT` into its display parts. */
export function displayTicker(symbolId: string): string {
  const idx = symbolId.indexOf(':');
  return idx === -1 ? symbolId : symbolId.slice(idx + 1);
}

/**
 * Orders symbol ids the way a reader sees them: by ticker, alphabetically.
 *
 * Not by the raw id, which would group by exchange — `HOSE:AAA` before
 * `HNX:AAA` before `UPCOM:AAA` — so a card's results would come out in market
 * order and look unsorted. The reader is looking for a ticker, not a venue.
 *
 * Compared case-insensitively, since a list mixing `FPT` and `fpt` is meant to
 * read as one run of letters rather than upper-case first.
 */
export function byDisplayTicker(a: string, b: string): number {
  return displayTicker(a).localeCompare(displayTicker(b), undefined, { sensitivity: 'base' });
}

/** A day's bar time (the UTC midnight of its date) as `yyyymmdd`, for names: 1785542400000 is `20260801`. */
export function compactDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10).replace(/-/g, '');
}

export function displayMarket(symbolId: string): string {
  const idx = symbolId.indexOf(':');
  return idx === -1 ? '' : symbolId.slice(0, idx);
}

const RELATIVE = new Map<string, Intl.RelativeTimeFormat>();

/** "3 hours ago", or in the given interface language, "3 giờ trước". */
export function formatRelativeTime(timestamp: number, locale = 'en'): string {
  let format = RELATIVE.get(locale);
  if (!format) {
    format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
    RELATIVE.set(locale, format);
  }
  const deltaSeconds = Math.round((timestamp - Date.now()) / 1000);
  const absolute = Math.abs(deltaSeconds);
  if (absolute < 60) return format.format(deltaSeconds, 'second');
  if (absolute < 3600) return format.format(Math.round(deltaSeconds / 60), 'minute');
  if (absolute < 86_400) return format.format(Math.round(deltaSeconds / 3600), 'hour');
  return format.format(Math.round(deltaSeconds / 86_400), 'day');
}

/**
 * Decimals a price in this market is quoted to, from its tick size, so a price
 * the app fills in (the ticket's "Last" button, a dragged chart line) is one
 * the market could actually trade at.
 */
export function priceDecimals(tickSize: number | null | undefined, price: number): number {
  if (tickSize && tickSize > 0) return Math.max(0, Math.round(-Math.log10(tickSize)));
  return price >= 1 ? 2 : 6;
}

const HOUR_MS = 3_600_000;

/**
 * A holding time as months, days and hours: "2m 12d 14h" (a month counted as 30 days, hours to the
 * nearest). Under a day it is hours to a tenth, rounded up so a short span never reads as none:
 * "5.3h", at least "0.1h".
 */
export function formatHolding(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0h';
  const tenths = Math.ceil((ms / HOUR_MS) * 10 - 1e-9);
  if (tenths < 240) return `${(Math.max(tenths, 1) / 10).toFixed(1)}h`;
  const hours = Math.round(ms / HOUR_MS);
  const months = Math.floor(hours / (24 * 30));
  const days = Math.floor((hours % (24 * 30)) / 24);
  const rest = hours % 24;
  return [months > 0 ? `${months}m` : '', days > 0 ? `${days}d` : '', rest > 0 ? `${rest}h` : ''].filter(Boolean).join(' ');
}
