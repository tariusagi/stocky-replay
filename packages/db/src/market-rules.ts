import { type Market, isWorldMarket, priceBand, safeParseSymbolId } from '@stocky/core';
import Decimal from 'decimal.js';
import { type Money, compare, isZero, money } from './money';
import { type Notice, notice } from './notice';

/**
 * How an instrument may be traded, by its market.
 *
 * Crypto trades any size at any price, long or short, with leverage. The
 * Vietnamese exchanges set rules a paper order must follow too: shares in
 * lots of 100, prices on the exchange's price steps and inside the day's band
 * around the reference price, no short selling by retail accounts and no
 * leverage here. Shares bought settle T+2 (see `settlement.ts`).
 */
export interface MarketRules {
  market: Market;
  /** Shares per lot; 0 for any size. */
  lotSize: number;
  /** A retail account may sell what it does not own. */
  shortSelling: boolean;
  /** Leverage (margin) is on offer. */
  leverage: boolean;
  /** The day's limit around the reference price, as a fraction; null for none. */
  band: number | null;
}

/** HOSE's price steps for stocks: 10 dong below 10,000, 50 below 50,000, 100 above. */
function hoseStep(price: number): number {
  if (price < 10_000) return 10;
  if (price < 50_000) return 50;
  return 100;
}

/** A dong amount for a message, e.g. "55,800 ₫". */
function dong(value: Money): string {
  return `${Number(value).toLocaleString('en-US')} ₫`;
}

export function marketRules(symbolId: string): MarketRules {
  const market = safeParseSymbolId(symbolId)?.market ?? 'CRYPTO';
  if (market === 'CRYPTO') return { market, lotSize: 0, shortSelling: true, leverage: true, band: null };
  // The US market trades whole shares, sells short, and has no daily band (it has no limit on a day's move).
  if (market === 'US') return { market, lotSize: 1, shortSelling: true, leverage: false, band: null };
  // The other world markets are quoted, not traded here: no lots, no leverage, no short sales and no daily band.
  if (isWorldMarket(market)) return { market, lotSize: 0, shortSelling: false, leverage: false, band: null };
  return { market, lotSize: 100, shortSelling: false, leverage: false, band: priceBand(market) };
}

/** HOSE's exchange-traded funds (E1VFVN30, FUEVFVND, …), which step by 10 dong. */
function isHoseFund(symbolId: string): boolean {
  return /^HOSE:(E1|FUE)/.test(symbolId);
}

/**
 * The price step at `price`, in dong, or null where prices are free. HOSE's
 * depends on the price (its funds step by 10); HNX and UPCoM use 100.
 */
export function priceStep(symbolId: string, price: number): number | null {
  const { market } = marketRules(symbolId);
  switch (market) {
    case 'CRYPTO':
    case 'ICB':
    case 'FOREX':
    case 'COMMODITY':
    case 'WORLD_INDEX':
    case 'NYSE':
    case 'US':
      return null;
    case 'HOSE':
      return isHoseFund(symbolId) ? 10 : hoseStep(price);
    case 'HNX':
    case 'UPCOM':
      return 100;
  }
}

/** Whether `price` sits on a step (always, where prices are free). */
export function onPriceStep(symbolId: string, price: Money): boolean {
  const step = priceStep(symbolId, Number(price));
  return step === null || new Decimal(price).mod(step).isZero();
}

/**
 * The day's ceiling and floor: the reference price ± the band, rounded inward
 * to a price step (the ceiling down, the floor up). Null without a band.
 */
export function priceLimits(symbolId: string, reference: Money): { floor: Money; ceiling: Money } | null {
  const { band } = marketRules(symbolId);
  if (band === null) return null;
  const ref = new Decimal(reference);
  const rawCeiling = ref.mul(1 + band);
  const rawFloor = ref.mul(1 - band);
  const ceilingStep = priceStep(symbolId, rawCeiling.toNumber()) ?? 1;
  const floorStep = priceStep(symbolId, rawFloor.toNumber()) ?? 1;
  const ceiling = rawCeiling.div(ceilingStep).floor().mul(ceilingStep);
  const floor = rawFloor.div(floorStep).ceil().mul(floorStep);
  return { floor: money(floor.toString()), ceiling: money(ceiling.toString()) };
}

/** Whether `quantity` is whole lots (always, where any size trades). */
export function wholeLots(symbolId: string, quantity: Money): boolean {
  const { lotSize } = marketRules(symbolId);
  return lotSize === 0 || new Decimal(quantity).mod(lotSize).isZero();
}

/**
 * An order checked against its market's rules, beyond what every order must
 * satisfy (`validateOrder`): the side, the lot, the leverage, each price on a
 * step, and limit and stop prices inside the day's band.
 */
export function checkMarketRules(
  symbolId: string,
  order: {
    side: 'BUY' | 'SELL';
    quantity: Money;
    leverage?: number;
    limitPrice: Money | null;
    stopPrice: Money | null;
    stopLoss: Money | null;
    takeProfit: Money | null;
  },
  /** The day's reference price (yesterday's close); null when unknown. */
  reference: Money | null,
  /** The factor the band is named at in a message (a replay showing scaled prices); 1 when absent. */
  priceScale = 1,
): Notice | null {
  const rules = marketRules(symbolId);
  if (order.side === 'SELL' && !rules.shortSelling) return notice('noShortSelling');
  if (!wholeLots(symbolId, order.quantity)) return notice('wholeLots', { lot: rules.lotSize });
  if (!rules.leverage && (order.leverage ?? 1) !== 1) return notice('leverageUnavailable');

  const prices = [order.limitPrice, order.stopPrice, order.stopLoss, order.takeProfit];
  for (const price of prices) {
    if (price !== null && !onPriceStep(symbolId, price)) {
      return notice('offPriceStep', { step: dong(String(priceStep(symbolId, Number(price)) ?? 0)) });
    }
  }

  const limits = reference === null ? null : priceLimits(symbolId, reference);
  if (limits) {
    for (const price of [order.limitPrice, order.stopPrice]) {
      if (price !== null && (compare(price, limits.floor) < 0 || compare(price, limits.ceiling) > 0)) {
        return notice('outsideBand', { floor: dong(String(Number(limits.floor) * priceScale)), ceiling: dong(String(Number(limits.ceiling) * priceScale)) });
      }
    }
  }
  return null;
}

/** Whole lots at or below `quantity`, e.g. for a size worked out from risk. */
export function roundDownToLot(symbolId: string, quantity: Money): Money {
  const { lotSize } = marketRules(symbolId);
  if (lotSize === 0 || isZero(quantity)) return quantity;
  const lots = new Decimal(quantity).div(lotSize).floor();
  return money(lots.mul(lotSize).toString());
}

// ------------------------------------------------------------ conforming

/** The order fields the exchange's rules can move. */
export type ConformField = 'quantity' | 'limitPrice' | 'stopPrice' | 'stopLoss' | 'takeProfit';

/** A value moved to fit the rules: what it was, and what it became. */
export interface Adjustment {
  field: ConformField;
  from: Money;
  to: Money;
}

/** The price step nearest `price` (itself where prices are free). */
export function nearestStep(symbolId: string, price: Money): Money {
  const step = priceStep(symbolId, Number(price));
  if (step === null) return price;
  const nearest = new Decimal(price).div(step).round().mul(step);
  // Near where the step size changes, the nearest step of the old size may
  // not be one of the new: then the step below it.
  if (onPriceStep(symbolId, money(nearest.toString()))) return money(nearest.toString());
  return money(new Decimal(price).div(step).floor().mul(step).toString());
}

/**
 * Moves an order's values onto the exchange's rules instead of refusing
 * them: every price to its nearest step, limit and stop prices inside the
 * day's band, the quantity down to whole lots (unless that leaves none, which
 * the rules then refuse). Returns the order as it will go in, and what moved.
 */
export function conformToMarket<T extends Partial<Record<ConformField, Money | null>>>(
  symbolId: string,
  values: T,
  reference: Money | null,
): { values: T; adjustments: Adjustment[] } {
  const next = { ...values };
  const adjustments: Adjustment[] = [];
  const limits = reference === null ? null : priceLimits(symbolId, reference);
  for (const field of ['limitPrice', 'stopPrice', 'stopLoss', 'takeProfit'] as const) {
    const from = values[field];
    if (from == null || !(Number(from) > 0)) continue;
    let to = nearestStep(symbolId, from);
    if (limits && (field === 'limitPrice' || field === 'stopPrice')) {
      if (compare(to, limits.floor) < 0) to = limits.floor;
      if (compare(to, limits.ceiling) > 0) to = limits.ceiling;
    }
    if (compare(to, from) !== 0) {
      (next as Record<ConformField, Money | null>)[field] = to;
      adjustments.push({ field, from, to });
    }
  }
  const quantity = values.quantity;
  if (quantity != null && Number(quantity) > 0) {
    const whole = roundDownToLot(symbolId, quantity);
    if (!isZero(whole) && compare(whole, quantity) !== 0) {
      (next as Record<ConformField, Money | null>).quantity = whole;
      adjustments.push({ field: 'quantity', from: quantity, to: whole });
    }
  }
  return { values: next, adjustments };
}
