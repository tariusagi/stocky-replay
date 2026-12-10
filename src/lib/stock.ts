import {
  type Money,
  type Oversell,
  type StockMovement,
  type TradingCalendar,
  firstOversell,
  movement,
  shareMovement,
  stockAt,
} from '@stocky/db/pure';

/** A ledger row as far as stock is concerned. */
export interface StockTrade {
  symbolId: string | null;
  type: string;
  quantity: Money;
  executedAt: Date;
}

/** A holding's shares split by settlement, ready to render. */
export interface HoldingStock {
  inStock: Money;
  incoming: Money;
  /** Incoming lots, soonest first, each with when it can be sold. */
  lots: Array<{ quantity: Money; availableAt: number }>;
}

/** One instrument's share movements (buys, bonus shares, rights subscriptions and sales), in the ledger's order. */
export function movementsFor(trades: readonly StockTrade[], symbolId: string): StockMovement[] {
  return trades
    .filter((trade) => trade.symbolId === symbolId && shareMovement(trade.type) !== null)
    .map((trade) => movement(shareMovement(trade.type)!, trade.quantity, trade.executedAt.getTime()));
}

/** Every instrument's shares at `at`: in stock, and incoming with ETAs. */
export function stockBySymbol(
  trades: readonly StockTrade[],
  calendar: TradingCalendar,
  at: number,
): Record<string, HoldingStock> {
  const result: Record<string, HoldingStock> = {};
  const symbolIds = new Set(trades.map((trade) => trade.symbolId).filter((id): id is string => id !== null));
  for (const symbolId of symbolIds) {
    const position = stockAt(calendar, symbolId, movementsFor(trades, symbolId), at);
    result[symbolId] = {
      inStock: position.inStock,
      incoming: position.incoming,
      lots: position.lots.map((lot) => ({ quantity: lot.quantity, availableAt: lot.availableAt })),
    };
  }
  return result;
}

/** The first sale of `symbolId` in these trades not covered by shares in stock at its time. */
export function uncoveredSale(
  trades: readonly StockTrade[],
  calendar: TradingCalendar,
  symbolId: string,
): Oversell | null {
  return firstOversell(calendar, symbolId, movementsFor(trades, symbolId));
}

/**
 * The first sale left uncovered if the entry `transactionId` were deleted, with the stock it concerns: null when the
 * entry brings no shares in (a sale, a dividend, cash), or every sale stays covered. A purchase, bonus shares and a
 * rights subscription all bring shares in, so deleting any of them can leave a later sale without its shares.
 */
export function uncoveredAfterDeleting(
  trades: ReadonlyArray<StockTrade & { id?: string }>,
  calendar: TradingCalendar,
  transactionId: string,
): { symbolId: string; oversell: Oversell } | null {
  const removed = trades.find((trade) => trade.id === transactionId);
  if (!removed?.symbolId || shareMovement(removed.type) !== 'IN') return null;
  const oversell = uncoveredSale(
    trades.filter((trade) => trade.id !== transactionId),
    calendar,
    removed.symbolId,
  );
  return oversell ? { symbolId: removed.symbolId, oversell } : null;
}

/** A moment in Vietnamese time, e.g. "Wed 30/09, 12:30", where settlement is reckoned. */
export function formatVietnamTime(ms: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(ms);
}
