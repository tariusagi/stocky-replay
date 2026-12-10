import { z } from 'zod';

/**
 * Markets Stocky can serve. Crypto ships first; the Vietnamese exchanges are
 * declared up front so that every downstream type, database row and UI branch is
 * already shaped for them — adding VN later is a provider adapter, not a refactor.
 */
export const MARKETS = [
  'CRYPTO',
  'HOSE',
  'HNX',
  'UPCOM',
  'ICB',
  // World markets, from biquote: currency pairs, metals and oil, the CFD indexes, and the New York Stock Exchange. The other
  // exchanges biquote lists have no quotes in the last week, so they are not served.
  'FOREX',
  'COMMODITY',
  'WORLD_INDEX',
  'NYSE',
  // The US stock market from Alpaca: the most traded stocks and ETFs of every US exchange, under one market. `NYSE` above is
  // biquote's short list of large US names from before; it is no longer served, and its symbols moved here.
  'US',
] as const;
export const marketSchema = z.enum(MARKETS);
export type Market = z.infer<typeof marketSchema>;

/** Markets that trade continuously, with no session calendar to honour. */
const ALWAYS_OPEN: ReadonlySet<Market> = new Set<Market>(['CRYPTO']);

export function isAlwaysOpen(market: Market): boolean {
  return ALWAYS_OPEN.has(market);
}

/** The markets served from outside Vietnam: quoted in dollars or points, on their own hours. */
export const WORLD_MARKETS: ReadonlySet<Market> = new Set<Market>(['FOREX', 'COMMODITY', 'WORLD_INDEX', 'NYSE', 'US']);

export function isWorldMarket(market: Market): boolean {
  return WORLD_MARKETS.has(market);
}

/**
 * Markets whose prices only a signed-in account may see. The US data comes from a free plan meant for the people using the
 * app, not for the public, so a visitor who has not signed in is shown none of it.
 */
const SIGNED_IN_MARKETS: ReadonlySet<Market> = new Set<Market>(['US']);

export function requiresSignIn(market: Market): boolean {
  return SIGNED_IN_MARKETS.has(market);
}

/** The currency an instrument is quoted in, by market. */
export function quoteCurrency(market: Market): 'USD' | 'VND' {
  return market === 'CRYPTO' || isWorldMarket(market) ? 'USD' : 'VND';
}

/**
 * Daily price limits enforced by the Vietnamese exchanges, as a fraction of the
 * reference price. Crypto has none. Used for ceiling/floor colouring and to
 * validate paper orders.
 */
export function priceBand(market: Market): number | null {
  switch (market) {
    case 'HOSE':
      return 0.07;
    case 'HNX':
      return 0.1;
    case 'UPCOM':
      return 0.15;
    case 'CRYPTO':
    case 'ICB':
    case 'FOREX':
    case 'COMMODITY':
    case 'WORLD_INDEX':
    case 'NYSE':
    case 'US':
      return null;
  }
}

/** The Vietnamese markets: what every account, and a visitor with no account, may use. The sector indexes (ICB) are Vietnam's. */
export const VIETNAM_MARKETS = ['HOSE', 'HNX', 'UPCOM', 'ICB'] as const satisfies readonly Market[];

/** The markets an administrator may add to an account, one by one. (`NYSE` is no longer served, so it is not offered.) */
export const GRANTABLE_MARKETS = ['CRYPTO', 'US', 'FOREX', 'COMMODITY', 'WORLD_INDEX'] as const satisfies readonly Market[];
export type GrantableMarket = (typeof GRANTABLE_MARKETS)[number];

export function isGrantableMarket(value: unknown): value is GrantableMarket {
  return typeof value === 'string' && (GRANTABLE_MARKETS as readonly string[]).includes(value);
}

/** The grants as they are stored, kept to the markets that can be granted, each once, in the order the administrator sees them. */
export function cleanGrants(stored: unknown): GrantableMarket[] {
  const given = new Set(Array.isArray(stored) ? stored.filter(isGrantableMarket) : []);
  return GRANTABLE_MARKETS.filter((market) => given.has(market));
}

/**
 * The markets an account may use: Vietnam's always, plus what an administrator granted. An administrator, who is not limited, may use
 * every market. This list, and nothing else, decides what a person sees and what the server serves (see `canUseMarket`).
 */
export function marketsFor({ granted, isAdmin = false }: { granted?: unknown; isAdmin?: boolean }): Market[] {
  if (isAdmin) return [...MARKETS];
  return [...VIETNAM_MARKETS, ...cleanGrants(granted)];
}

/** Whether a market is among those an account may use. */
export function canUseMarket(allowed: readonly Market[], market: Market): boolean {
  return allowed.includes(market);
}

/** Whether a symbol (`MARKET:CODE`) is in a market the account may use. A symbol that cannot be read is not. */
export function canUseSymbol(allowed: readonly Market[], symbolId: string): boolean {
  const market = symbolId.split(':', 1)[0] as Market;
  return (MARKETS as readonly string[]).includes(market) && allowed.includes(market);
}
