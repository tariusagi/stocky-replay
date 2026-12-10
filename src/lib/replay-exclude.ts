/** The most tickers a random draw can be told to leave out. */
export const MAX_EXCLUDED_SYMBOLS = 500;

/**
 * The tickers typed in "Exclude these symbols": split on commas, semicolons or spaces, upper-cased, each once, in the order typed. An
 * exchange prefix ("HOSE:BSR") is dropped, and anything that is not a ticker is left out.
 */
export function parseExcludedSymbols(text: unknown): string[] {
  if (typeof text !== 'string') return [];
  const tickers = text
    .split(/[,;\s]+/)
    .map((part) => part.trim().toUpperCase().replace(/^[A-Z]+:/, ''))
    .filter((part) => /^[A-Z0-9]{1,12}$/.test(part));
  return [...new Set(tickers)].slice(0, MAX_EXCLUDED_SYMBOLS);
}

/** Whether a symbol id ("HOSE:BSR") is one of the excluded tickers. */
export function isExcludedSymbol(symbolId: string, excluded: ReadonlySet<string>): boolean {
  return excluded.has(symbolId.slice(symbolId.indexOf(':') + 1).toUpperCase());
}

/** The exchanges a random symbol can be drawn from. */
export type RandomExchange = 'HOSE' | 'HNX' | 'UPCOM';
export const RANDOM_EXCHANGES: readonly RandomExchange[] = ['HOSE', 'HNX', 'UPCOM'];
/** Ticked to begin with. */
export const DEFAULT_RANDOM_EXCHANGES: readonly RandomExchange[] = ['HOSE'];
/** The least average daily volume (shares) a random symbol needs, unless the reader sets another. */
export const DEFAULT_MIN_AVERAGE_VOLUME = 100_000;

/** The exchanges asked for, in order, each once; HOSE alone when none valid. */
export function parseRandomExchanges(value: unknown): RandomExchange[] {
  if (!Array.isArray(value)) return [...DEFAULT_RANDOM_EXCHANGES];
  const picked = RANDOM_EXCHANGES.filter((exchange) => value.includes(exchange));
  return picked.length > 0 ? picked : [...DEFAULT_RANDOM_EXCHANGES];
}

/** The volume floor asked for: a whole number of shares, 0 or more; the default when it is not one. */
export function parseMinAverageVolume(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return DEFAULT_MIN_AVERAGE_VOLUME;
  return Math.min(Math.floor(value), 1_000_000_000);
}
