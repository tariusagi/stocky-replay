import type { Market } from '@stocky/core';

/**
 * The baskets a strategy's Markets-it-trades-on condition can name, as a real-time filter's groups can: a stock is in one when it is one
 * of the basket's members (`marketRepository.groupMembers`). A basket's stocks trade on the market in `BASKET_MARKETS`.
 */
export const BASKETS = ['VN30', 'VN100', 'HNX30', 'DOW30', 'SP500'] as const;
export type Basket = (typeof BASKETS)[number];

/** The market each basket's stocks trade on: the one a run's universe is taken from when the condition names only the basket. */
export const BASKET_MARKETS: Readonly<Record<Basket, Market>> = {
  VN30: 'HOSE',
  VN100: 'HOSE',
  HNX30: 'HNX',
  DOW30: 'US',
  SP500: 'US',
};

/** The markets a Market-is condition lets a stock in through: its own markets, and those of the baskets it names. */
export function marketsAllowedBy(condition: { markets: readonly Market[]; baskets?: readonly Basket[] }): Market[] {
  return [...new Set<Market>([...condition.markets, ...(condition.baskets ?? []).map((basket) => BASKET_MARKETS[basket])])];
}
