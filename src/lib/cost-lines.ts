import type { SymbolHolding } from '@stocky/db';
import type { ChartPriceLine } from '@/components/price-chart';
import { type HoldingPnl, holdingPnl } from './holding-pnl';

/** A cost line's id, which the chart keeps its live label under. */
const idOf = (portfolioId: string) => `cost-${portfolioId}`;

/** Shares as the portfolio shows them: whole numbers with thousands separators, a few decimals only when there are some. */
function formatShares(quantity: number): string {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(quantity);
}

/** A holding's name and shares, as its line and its menu entry name it: `Long term: 1,000`. */
export function costHead(holding: SymbolHolding): string {
  return `${holding.portfolioName}: ${formatShares(holding.quantity)}`;
}

/**
 * A cost line's label: the portfolio's name, the shares left in it and what they are worth against `price`, in %
 * (`Long term: 1,000 +5.2%`). Unknown while there is no price yet.
 */
export function costLabel(holding: SymbolHolding, price: number | null): string {
  const head = costHead(holding);
  if (price === null || !(holding.averageCost > 0)) return head;
  // Rounded first, so a hair under or over the cost reads 0.0% and not −0.0%.
  const percent = Number((((price - holding.averageCost) / holding.averageCost) * 100).toFixed(1));
  const sign = percent > 0 ? '+' : percent < 0 ? '−' : '';
  return `${head} ${sign}${Math.abs(percent).toFixed(1)}%`;
}

/** A label's colour: green for a gain, red for a loss, the line's own orange when the price is at the cost (or unknown). */
export function costTone(holding: SymbolHolding, price: number | null): 'up' | 'down' | 'cost' {
  if (price === null || !(holding.averageCost > 0)) return 'cost';
  const percent = ((price - holding.averageCost) / holding.averageCost) * 100;
  // As the label shows it: to one decimal, so a label that reads 0.0% is not coloured as a gain or a loss.
  const shown = Number(percent.toFixed(1));
  return shown > 0 ? 'up' : shown < 0 ? 'down' : 'cost';
}

/**
 * The average cost of what the user's portfolios hold of a symbol as chart lines: thin, dashed, orange, one for each
 * portfolio that holds some, each with its label as a tag at the pane's right edge. The tags start from `price` and follow
 * the live price through `costTags`.
 */
export function costLines(holdings: readonly SymbolHolding[], price: number | null): ChartPriceLine[] {
  return holdings
    .filter((holding) => holding.averageCost > 0)
    .map((holding) => ({
      id: idOf(holding.portfolioId),
      price: holding.averageCost,
      title: costLabel(holding, price),
      tone: 'cost',
      style: 'dashed',
      tag: true,
      tagTone: costTone(holding, price),
      // The name, shares and P&L the Show trades list writes for it, from the price the line was drawn at.
      cost: { head: costHead(holding), pnl: holdingPnl(holding, price) },
    }));
}

/**
 * The tags of those lines at the current price (their text, and green or red for a gain or a loss), to hand to the chart so it
 * can change them without redrawing the lines.
 */
export function costTags(
  holdings: readonly SymbolHolding[],
  price: number | null,
): Map<string, CostTag> {
  return new Map(
    holdings.map((holding) => [
      idOf(holding.portfolioId),
      { text: costLabel(holding, price), tone: costTone(holding, price), head: costHead(holding), pnl: holdingPnl(holding, price) },
    ]),
  );
}

/** A cost line's tag as the chart shows it, with the holding's name and shares and what it has gained or lost at the live price. */
export interface CostTag {
  text: string;
  tone: 'up' | 'down' | 'cost';
  head: string;
  pnl: HoldingPnl | null;
}

/** A profit or loss written for a menu: its amount, its percentage of the cost, and the colour of the two. */
export function costResult(pnl: HoldingPnl): { amount: string; percent: string; tone: 'up' | 'down' | 'flat' } {
  const signed = (value: number) => `${value > 0 ? '+' : ''}${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const percent = Number(pnl.percent.toFixed(2));
  return {
    amount: signed(pnl.pnl),
    percent: `${signed(percent)}%`,
    tone: pnl.pnl > 0 ? 'up' : pnl.pnl < 0 ? 'down' : 'flat',
  };
}
