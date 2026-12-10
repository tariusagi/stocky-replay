import type { Money } from './money';
import type { CloseReason, OrderSide, OrderType, PositionSide } from './paper-trading';

/** A paper (here: replay) order as the trading screens hold it. */
export interface PaperOrderRecord {
  id: string;
  portfolioId: string;
  symbolId: string;
  side: OrderSide;
  type: OrderType;
  quantity: Money;
  limitPrice: Money | null;
  stopPrice: Money | null;
  stopLoss: Money | null;
  takeProfit: Money | null;
  /** When a STOP_LIMIT's stop was hit. */
  triggeredAt: Date | null;
  /** 1 = fully funded, 0 = unlimited. */
  leverage: number;
  status: 'PENDING' | 'FILLED' | 'CANCELLED' | 'REJECTED';
  filledQuantity: Money;
  filledPrice: Money | null;
  rejectReason: string | null;
  createdAt: Date;
  filledAt: Date | null;
  /** A replay order's note on why it was placed (the idea behind it); the position it opens carries it on. */
  idea?: string | null;
}

export interface PaperPositionRecord {
  id: string;
  portfolioId: string;
  symbolId: string;
  orderId: string | null;
  side: PositionSide;
  quantity: Money;
  entryPrice: Money;
  /** Leverage it was opened with; 1 = fully funded, 0 = unlimited. */
  leverage: number;
  /** Cash locked while open (isolated margin). */
  margin: Money;
  stopLoss: Money | null;
  takeProfit: Money | null;
  status: 'OPEN' | 'CLOSED';
  exitPrice: Money | null;
  /** After costs. */
  realizedPnl: Money | null;
  /** Costs paid: opening's while open, opening's and closing's once closed. */
  fees: Money;
  closeReason: CloseReason | null;
  /** Closed by closing only part of a position; the rest stayed open. */
  partial: boolean;
  openedAt: Date;
  closedAt: Date | null;
  /** How the opening order was placed. Null only where it was not looked up. */
  orderType: OrderType | null;
  /** The idea behind the order that opened it (a replay's). */
  idea?: string | null;
  /** The stop loss and take profit it was opened with, before any move (a replay's; absent on positions opened before they were kept). */
  initialStopLoss?: Money | null;
  initialTakeProfit?: Money | null;
}

/** What is left of a symbol in one portfolio, for the cost lines a chart draws. */
export interface SymbolHolding {
  portfolioId: string;
  portfolioName: string;
  /** Shares left. */
  quantity: number;
  /** Cost per share of those, fees included. */
  averageCost: number;
}
