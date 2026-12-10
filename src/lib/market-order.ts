import type { Market } from '@stocky/core';

/** The markets the home page can show, which are its tabs: crypto, Vietnam, and the world markets from biquote. */
export const MARKET_VIEWS = ['crypto', 'vietnam', 'forex', 'commodities', 'worldIndices', 'worldStocks'] as const;
export type MarketView = (typeof MARKET_VIEWS)[number];

/** The market each home-page view shows (Vietnam's three exchanges and its indexes count as one view). */
export const VIEW_MARKET = {
  crypto: 'CRYPTO',
  vietnam: 'HOSE',
  forex: 'FOREX',
  commodities: 'COMMODITY',
  worldIndices: 'WORLD_INDEX',
  worldStocks: 'US',
} as const satisfies Record<MarketView, Market>;

/** The views of the markets in the list, in the order given: the tabs a visitor who may use only those markets is shown. Never empty: Vietnam is always there. */
export function viewsAllowed(order: readonly MarketView[], allowed: readonly Market[]): MarketView[] {
  const views = order.filter((view) => allowed.includes(VIEW_MARKET[view]));
  return views.length > 0 ? views : ['vietnam'];
}

/** The account setting that keeps the order the user put the markets in: the first is the one the page opens on. */
export const MARKET_ORDER_SETTING = 'marketOrder';

export function isMarketView(value: unknown): value is MarketView {
  return typeof value === 'string' && (MARKET_VIEWS as readonly string[]).includes(value);
}

/**
 * The markets in the order saved (a comma-separated list), whatever it holds: unknown names and repeats are dropped and
 * any market the list lacks (one added since it was saved) goes last, in its usual place. Never empty.
 */
export function parseMarketOrder(saved: unknown): MarketView[] {
  const asked = typeof saved === 'string' ? saved.split(',').map((s) => s.trim()) : Array.isArray(saved) ? saved : [];
  const order: MarketView[] = [];
  for (const item of asked) if (isMarketView(item) && !order.includes(item)) order.push(item);
  for (const view of MARKET_VIEWS) if (!order.includes(view)) order.push(view);
  return order;
}

export function serializeMarketOrder(order: readonly MarketView[]): string {
  return parseMarketOrder([...order]).join(',');
}
