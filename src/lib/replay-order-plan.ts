import type { OrderType } from '@stocky/db/pure';

/** The distances of a replay order's levels, in ATR(14)s: the stop loss and the take profit from the entry. */
export const SL_ATRS = 3;
export const TP_ATRS = 6;
/** A limit or stop entry sits this far from the current price; a stop-limit's limit this far below its stop. */
export const ENTRY_ATRS = 2;
export const LIMIT_ATRS = 1;

/** The levels of an order being set up, in price. `limit` is a stop-limit's limit, the only order with one. */
export interface OrderPlan {
  type: OrderType;
  /** Where the order enters: the price now (market), the limit (limit), or the stop (stop and stop-limit). */
  entry: number;
  stopLoss: number;
  /** Null once the take profit has been taken off while setting the order up. */
  takeProfit: number | null;
  limit: number | null;
}

/**
 * The first levels of a long order from the current price and the ATR(14): the stop loss 3 ATR and the take profit 6 ATR from the entry.
 * Market: the entry is the price now. Limit: 2 ATR below it, to buy on a dip. Stop: 2 ATR above it, to buy a breakout. Stop limit: the stop
 * 2 ATR above, and the limit 1 ATR below that stop. Null when there is no price or no ATR, or the stop loss would not be a price.
 */
export function planOrder(type: OrderType, price: number, atr: number): OrderPlan | null {
  if (!(price > 0) || !(atr > 0)) return null;
  const entry = type === 'MARKET' ? price : type === 'LIMIT' ? price - ENTRY_ATRS * atr : price + ENTRY_ATRS * atr;
  const stopLoss = entry - SL_ATRS * atr;
  if (!(entry > 0) || !(stopLoss > 0)) return null;
  return { type, entry, stopLoss, takeProfit: entry + TP_ATRS * atr, limit: type === 'STOP_LIMIT' ? entry - LIMIT_ATRS * atr : null };
}

/** How far a line may be dragged: a level beyond a bound would be refused, so the line stops there. */
export interface Bounds {
  min?: number;
  max?: number;
}

/** One level of an order. */
export type Level = 'entry' | 'limit' | 'sl' | 'tp';

/**
 * Where each level of a long order may be dragged to, `tick` being the smallest step in price. The stop loss stays below the entry and the take
 * profit above it; a limit entry below the price now and a stop entry above it; a stop-limit's limit below its stop. A bound is the level
 * itself less or plus a tick, so the order stays valid whatever is dropped. `reference` is the price an order's SL and TP are measured from: the entry,
 * or for a stop-limit its limit, and for a position already open the price now.
 */
export function levelBounds(
  level: Level,
  plan: Pick<OrderPlan, 'type' | 'entry' | 'stopLoss' | 'takeProfit' | 'limit'>,
  price: number,
  tick: number,
  /** The lowest the stop loss may go: its original level once the order is confirmed. */
  stopFloor?: number,
): Bounds {
  const reference = plan.type === 'STOP_LIMIT' && plan.limit !== null ? plan.limit : plan.entry;
  switch (level) {
    case 'sl':
      return { min: Math.max(tick, stopFloor ?? 0), max: reference - tick };
    case 'tp':
      return { min: reference + tick };
    case 'limit':
      return { min: plan.stopLoss + tick, max: plan.entry - tick };
    case 'entry': {
      const top = plan.takeProfit === null ? undefined : plan.takeProfit - tick;
      const under = (value: number) => (top === undefined ? value : Math.min(value, top));
      if (plan.type === 'LIMIT') return { min: plan.stopLoss + tick, max: under(price - tick) };
      if (plan.type === 'STOP') return { min: Math.max(price + tick, plan.stopLoss + tick), ...(top === undefined ? {} : { max: top }) };
      // A stop-limit's stop (its entry) stays above the price now, and above its limit.
      if (plan.type === 'STOP_LIMIT') return { min: Math.max(price + tick, (plan.limit ?? plan.stopLoss) + tick), ...(top === undefined ? {} : { max: top }) };
      return {};
    }
  }
}

/** A price held inside bounds. */
export function clampTo(price: number, bounds: Bounds): number {
  const above = bounds.min === undefined ? price : Math.max(price, bounds.min);
  return bounds.max === undefined ? above : Math.min(above, bounds.max);
}
