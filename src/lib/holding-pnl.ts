import type { SymbolHolding } from '@stocky/db';

/** What a holding of one symbol has gained or lost at a price: the amount, and the percentage against its cost. */
export interface HoldingPnl {
  pnl: number;
  percent: number;
}

/** (price − average cost) × shares, and the % of the cost; null while there is no price or no cost to measure against. */
export function holdingPnl(holding: Pick<SymbolHolding, 'quantity' | 'averageCost'>, price: number | null): HoldingPnl | null {
  if (price === null || !(holding.averageCost > 0)) return null;
  return {
    pnl: (price - holding.averageCost) * holding.quantity,
    percent: ((price - holding.averageCost) / holding.averageCost) * 100,
  };
}

/** All the holdings together: the sum of their gains and losses, and the % of everything they cost. */
export function totalHoldingPnl(holdings: ReadonlyArray<Pick<SymbolHolding, 'quantity' | 'averageCost'>>, price: number | null): HoldingPnl | null {
  const parts = holdings.map((holding) => holdingPnl(holding, price));
  if (parts.length === 0 || parts.some((part) => part === null)) return null;
  const cost = holdings.reduce((sum, holding) => sum + holding.averageCost * holding.quantity, 0);
  const pnl = parts.reduce((sum, part) => sum + part!.pnl, 0);
  return { pnl, percent: (pnl / cost) * 100 };
}
