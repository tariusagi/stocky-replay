import type { OrderSide, OrderType } from '@stocky/db/pure';

export interface PaperOrderInput {
  symbolId: string;
  side: OrderSide;
  type: OrderType;
  quantity: string;
  limitPrice?: string;
  stopPrice?: string;
  stopLoss?: string;
  takeProfit?: string;
  /** A replay order's idea (why it is placed); the live paper account ignores it. */
  idea?: string;
  /**
   * Size by risk instead: the quantity sent is ignored and recomputed here, so
   * losing at the stop loss costs this much (a % of equity, or dollars).
   */
  risk?: {
    unit: 'percent' | 'amount';
    value: string;
    /** 1 (fully funded), a leverage from LEVERAGE_CHOICES, or 0 for unlimited. */
    leverage?: number;
    /** A replay's cash limit: the share of the available cash, in % (1 to 100), this order may tie up. Absent means all of it. */
    cashLimitPct?: number;
  };
  /** A bar replay's: the stop loss placed may be raised afterwards, never lowered below it or removed. Unused by paper accounts. */
  lockStop?: boolean;
}
