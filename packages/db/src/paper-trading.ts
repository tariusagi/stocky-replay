import {
  type Money,
  ZERO,
  add,
  round,
  roundDown,
  compare,
  divide,
  isNegative,
  isZero,
  money,
  multiply,
  subtract,
  toNumber,
} from './money';
import { type Notice, notice } from './notice';

/**
 * Order validation, matching and settlement rules for paper trading.
 *
 * Pure functions over plain values: no database, no clock, no network. The
 * money side of trading is where silent errors are least forgivable, so this
 * logic is kept separate from persistence and tested on its own.
 *
 * The model is position-based, like a margin account in hedging mode:
 *
 * - Every filled order opens its own position, LONG for a buy and SHORT for a
 *   sell, carrying its own stop loss and take profit. Opposite positions in one
 *   symbol coexist rather than netting, so a short never silently closes a long.
 * - Positions are fully collateralised (1x). Opening one sets aside
 *   `quantity × entry` of cash as margin, whichever the side. Closing returns
 *   the margin plus the profit or minus the loss.
 * - For a long this is exactly a spot purchase: margin in, `quantity × exit`
 *   out. For a short it is the textbook collateralised short sale, whose loss is
 *   unbounded, so a short whose loss has used up its margin is liquidated.
 * - Trading costs, when a session has them: a fee on every trade's value and
 *   a tax on every sale's. Opening pays its side's costs from cash at once
 *   (kept on the position as `fees`); closing pays the other side's, and the
 *   realized P&L is net of both. An open position's floating P&L is before
 *   costs, so the account's total P&L takes off what open positions have paid.
 */

// ------------------------------------------------------------------- costs

/** A session's trading costs, in % of a trade's value (0.15 for 0.15%). */
export interface TradingCosts {
  /** Broker fee on every buy and sell. */
  feePct: number;
  /** Tax on every sale (Vietnam: 0.1% of what is sold). */
  sellTaxPct: number;
}

export const NO_COSTS: TradingCosts = { feePct: 0, sellTaxPct: 0 };
/** Vietnamese stocks: a 0.15% broker fee each way and the 0.1% tax on sales. */
export const VIETNAM_STOCK_COSTS: TradingCosts = { feePct: 0.15, sellTaxPct: 0.1 };

/** What a market charges by default: Vietnamese stocks' fee and tax, nothing on crypto. */
export function defaultCosts(currency: string): TradingCosts {
  return currency === 'VND' ? VIETNAM_STOCK_COSTS : NO_COSTS;
}

/** Costs from anywhere untrusted: each a % from 0 to 5; null if either is not. */
export function sanitizeCosts(value: unknown): TradingCosts | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  const pct = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 5 ? n : null;
  };
  const feePct = pct(raw.feePct);
  const sellTaxPct = pct(raw.sellTaxPct);
  return feePct === null || sellTaxPct === null ? null : { feePct, sellTaxPct };
}

/** Fee (and, on a sale, tax) on trading `quantity` at `price`. */
export function tradeCost(costs: TradingCosts, action: OrderSide, quantity: Money, price: Money): Money {
  const pct = costs.feePct + (action === 'SELL' ? costs.sellTaxPct : 0);
  if (pct === 0) return ZERO;
  return divide(multiply(multiply(quantity, price), String(pct)), '100');
}

/** What opening a position costs: a long is a buy, a short a sale. */
export function openingCost(costs: TradingCosts, side: PositionSide, quantity: Money, price: Money): Money {
  return tradeCost(costs, side === 'LONG' ? 'BUY' : 'SELL', quantity, price);
}

/** What closing a position costs: a long is sold, a short bought back. */
export function closingCost(costs: TradingCosts, side: PositionSide, quantity: Money, price: Money): Money {
  return tradeCost(costs, side === 'LONG' ? 'SELL' : 'BUY', quantity, price);
}

export type OrderSide = 'BUY' | 'SELL';
export type OrderType = 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
export type PositionSide = 'LONG' | 'SHORT';
export type CloseReason = 'MANUAL' | 'STOP_LOSS' | 'TAKE_PROFIT' | 'LIQUIDATION';

export const ORDER_TYPES: readonly OrderType[] = ['MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT'];

export interface OrderRequest {
  side: OrderSide;
  type: OrderType;
  quantity: Money;
  /**
   * 1 (the default) is fully funded; L locks value ÷ L as margin; 0 is
   * unlimited, which locks only the loss at the stop loss.
   */
  leverage?: number;
  /** Required for LIMIT and STOP_LIMIT. */
  limitPrice: Money | null;
  /** The trigger. Required for STOP and STOP_LIMIT. */
  stopPrice: Money | null;
  stopLoss: Money | null;
  takeProfit: Money | null;
}

export type ValidationResult = { ok: true } | { ok: false; notice: Notice };

/**
 * Stored on an order the matcher rejects because the cash went before it
 * could fill. Kept in English in the database; the app shows it translated.
 */
export const INSUFFICIENT_CASH_AT_FILL = 'Not enough cash when the order was due to fill.';

export function positionSideFor(side: OrderSide): PositionSide {
  return side === 'BUY' ? 'LONG' : 'SHORT';
}

export function needsLimitPrice(type: OrderType): boolean {
  return type === 'LIMIT' || type === 'STOP_LIMIT';
}

export function needsStopPrice(type: OrderType): boolean {
  return type === 'STOP' || type === 'STOP_LIMIT';
}

/**
 * The price an order expects to enter at, used to size it and to check its
 * stop loss and take profit: the market for a market order, the stop for a
 * stop order (it becomes a market order there), and the limit otherwise.
 */
export function entryReferencePrice(
  order: Pick<OrderRequest, 'type' | 'limitPrice' | 'stopPrice'>,
  marketPrice: Money | null,
): Money | null {
  switch (order.type) {
    case 'MARKET':
      return marketPrice;
    case 'STOP':
      return order.stopPrice;
    case 'LIMIT':
    case 'STOP_LIMIT':
      return order.limitPrice;
  }
}

function isPositive(value: Money): boolean {
  return !isZero(value) && !isNegative(value);
}

/**
 * Stop loss below and take profit above the entry for a long; the mirror image
 * for a short. Either may be absent.
 *
 * Used when an order is placed (against its expected entry) and when an open
 * position's protection is edited (against the current price, since an SL the
 * market has already passed would close the position on the next tick).
 */
// ---------------------------------------------------------------- leverage

/** Leverage 0: no margin beyond what the stop loss can lose. */
export const UNLIMITED_LEVERAGE = 0;

/** The leverages a risk-sized order may use, besides 1x. */
export const LEVERAGE_CHOICES: readonly number[] = [25, 50, 100, 200, 500, 1000, 2000, UNLIMITED_LEVERAGE];

export function isLeverage(value: unknown): value is number {
  return typeof value === 'number' && (value === 1 || LEVERAGE_CHOICES.includes(value));
}

/**
 * Cash a position locks as margin (isolated): its value ÷ leverage, the whole
 * value at 1x. Unlimited leverage locks the loss at the stop loss instead, so
 * the position is backed by exactly what it can lose.
 */
export function marginFor(
  quantity: Money,
  entry: Money,
  leverage = 1,
  stopLoss: Money | null = null,
): Money {
  if (leverage === UNLIMITED_LEVERAGE) {
    if (stopLoss === null) return multiply(quantity, entry);
    const gap = subtract(entry, stopLoss);
    return multiply(quantity, isNegative(gap) ? subtract(ZERO, gap) : gap);
  }
  return divide(multiply(quantity, entry), String(leverage));
}

/**
 * The price at which a position's loss uses up its margin, where it is
 * liquidated: below the entry for a long, above it for a short.
 */
export function liquidationPrice(
  side: PositionSide,
  entry: Money,
  quantity: Money,
  margin: Money,
): Money {
  if (isZero(quantity)) return entry;
  const room = divide(margin, quantity);
  return side === 'LONG' ? subtract(entry, room) : add(entry, room);
}

/** Why a stop loss sits past the liquidation price, or null if it does not. */
export function stopBeyondLiquidation(
  side: PositionSide,
  stopLoss: Money,
  liquidation: Money,
  leverage: number,
  /** The factor the liquidation price is named at (a replay showing scaled prices); 1 when absent. */
  priceScale = 1,
): Notice | null {
  const beyond =
    side === 'LONG' ? compare(stopLoss, liquidation) < 0 : compare(stopLoss, liquidation) > 0;
  if (!beyond) return null;
  // Leverage 0 is unlimited, which the message words as "this margin".
  return notice('stopBeyondLiquidation', { leverage, price: round(money(String(toNumber(liquidation) * priceScale)), 2) });
}

export function validateProtection(
  side: PositionSide,
  reference: Money,
  stopLoss: Money | null,
  takeProfit: Money | null,
  /** What `reference` is: an order's entry price, or the current price. */
  referenceKind: 'entry' | 'current' = 'entry',
): ValidationResult {
  if (stopLoss !== null) {
    if (!isPositive(stopLoss)) return { ok: false, notice: notice('stopLossNotPositive') };
    const wrongSide =
      side === 'LONG' ? compare(stopLoss, reference) >= 0 : compare(stopLoss, reference) <= 0;
    if (wrongSide) {
      return { ok: false, notice: notice('stopLossWrongSide', { side, reference: referenceKind }) };
    }
  }

  if (takeProfit !== null) {
    if (!isPositive(takeProfit)) return { ok: false, notice: notice('takeProfitNotPositive') };
    const wrongSide =
      side === 'LONG' ? compare(takeProfit, reference) <= 0 : compare(takeProfit, reference) >= 0;
    if (wrongSide) {
      return { ok: false, notice: notice('takeProfitWrongSide', { side, reference: referenceKind }) };
    }
  }

  return { ok: true };
}

export function validateOrder(
  request: OrderRequest,
  account: {
    /** Cash not already committed to open positions or other pending orders. */
    availableCash: Money;
    /** Latest known price. Null when unknown. */
    marketPrice: Money | null;
    /** The session's trading costs: opening's are paid from cash with the margin. */
    costs?: TradingCosts;
    /** The factor prices are named at in a message (a replay showing scaled prices); 1 when absent. */
    priceScale?: number;
  },
): ValidationResult {
  if (!isPositive(request.quantity)) {
    return { ok: false, notice: notice('quantityNotPositive') };
  }

  if (needsLimitPrice(request.type)) {
    if (request.limitPrice === null) return { ok: false, notice: notice('enterLimitPrice') };
    if (!isPositive(request.limitPrice)) return { ok: false, notice: notice('limitNotPositive') };
  }

  if (needsStopPrice(request.type)) {
    if (request.stopPrice === null) return { ok: false, notice: notice('enterStopPrice') };
    if (!isPositive(request.stopPrice)) return { ok: false, notice: notice('stopNotPositive') };
  }

  const { marketPrice } = account;
  if (marketPrice === null) return { ok: false, notice: notice('noPrice') };

  // A stop waits for the market to move *through* it. One already passed would
  // trigger on the next tick, which is a market order in disguise, and almost
  // always a mistake about which side of the price the stop belongs on.
  if (needsStopPrice(request.type) && request.stopPrice !== null) {
    const passed =
      request.side === 'BUY'
        ? compare(request.stopPrice, marketPrice) <= 0
        : compare(request.stopPrice, marketPrice) >= 0;
    if (passed) return { ok: false, notice: notice('stopAlreadyPassed', { side: request.side }) };
  }

  const reference = entryReferencePrice(request, marketPrice);
  if (reference === null) return { ok: false, notice: notice('noPrice') };

  const protection = validateProtection(
    positionSideFor(request.side),
    reference,
    request.stopLoss,
    request.takeProfit,
  );
  if (!protection.ok) return protection;

  const leverage = request.leverage ?? 1;
  if (!isLeverage(leverage)) return { ok: false, notice: notice('leverageUnavailable') };
  if (leverage === UNLIMITED_LEVERAGE && request.stopLoss === null) {
    return { ok: false, notice: notice('unlimitedNeedsStop') };
  }

  const margin = marginFor(request.quantity, reference, leverage, request.stopLoss);
  if (request.stopLoss !== null) {
    const side = positionSideFor(request.side);
    const liquidation = liquidationPrice(side, reference, request.quantity, margin);
    const problem = stopBeyondLiquidation(side, request.stopLoss, liquidation, leverage, account.priceScale);
    if (problem) return { ok: false, notice: problem };
  }

  const cost = openingCost(account.costs ?? NO_COSTS, positionSideFor(request.side), request.quantity, reference);
  if (compare(add(margin, cost), account.availableCash) > 0) return { ok: false, notice: notice('notEnoughCash') };

  return { ok: true };
}

// ------------------------------------------------------------------ matching

/** A resting order as the matcher sees it. */
export interface WorkingOrder {
  id: string;
  side: OrderSide;
  type: OrderType;
  quantity: Money;
  limitPrice: Money | null;
  stopPrice: Money | null;
  /** True once a STOP_LIMIT's stop has been hit and it rests as a limit. */
  triggered: boolean;
  stopLoss: Money | null;
  takeProfit: Money | null;
  /** 1 unless the order was risk-sized with leverage; 0 is unlimited. */
  leverage?: number;
}

export type OrderStep =
  | { kind: 'none' }
  /** A STOP_LIMIT's stop was hit but its limit is not yet reachable. */
  | { kind: 'trigger' }
  | { kind: 'fill'; price: Money };

function stopHit(side: OrderSide, stopPrice: Money, price: Money): boolean {
  return side === 'BUY' ? compare(price, stopPrice) >= 0 : compare(price, stopPrice) <= 0;
}

function limitReached(side: OrderSide, limitPrice: Money, price: Money): boolean {
  return side === 'BUY' ? compare(price, limitPrice) <= 0 : compare(price, limitPrice) >= 0;
}

/**
 * What a resting order does at a traded price.
 *
 * Fills execute at the traded price, not the order's own price. A buy limit at
 * 100 that sees the market at 95 fills at 95 (the improvement is the user's),
 * and a buy stop at 100 that the market gaps through to 103 fills at 103 (the
 * slippage is theirs too). That is what a real venue would do.
 */
export function stepOrder(order: WorkingOrder, price: Money): OrderStep {
  switch (order.type) {
    case 'MARKET':
      return { kind: 'fill', price };

    case 'LIMIT':
      if (order.limitPrice === null) return { kind: 'none' };
      return limitReached(order.side, order.limitPrice, price)
        ? { kind: 'fill', price }
        : { kind: 'none' };

    case 'STOP':
      if (order.stopPrice === null) return { kind: 'none' };
      return stopHit(order.side, order.stopPrice, price)
        ? { kind: 'fill', price }
        : { kind: 'none' };

    case 'STOP_LIMIT': {
      if (order.stopPrice === null || order.limitPrice === null) return { kind: 'none' };
      const triggered = order.triggered || stopHit(order.side, order.stopPrice, price);
      if (!triggered) return { kind: 'none' };
      if (limitReached(order.side, order.limitPrice, price)) return { kind: 'fill', price };
      return order.triggered ? { kind: 'none' } : { kind: 'trigger' };
    }
  }
}

/**
 * Cash committed to pending orders: the margin each will lock at its expected
 * entry. Without this a user could rest ten limit orders each spending their
 * whole balance and have all ten fill.
 */
export function computeReservedCash(
  orders: ReadonlyArray<
    Pick<WorkingOrder, 'type' | 'quantity' | 'limitPrice' | 'stopPrice'> &
      Partial<Pick<WorkingOrder, 'stopLoss' | 'leverage' | 'side'>>
  >,
  marketPrice: Money | null = null,
  costs: TradingCosts = NO_COSTS,
): Money {
  let reserved = ZERO;
  for (const order of orders) {
    const price = entryReferencePrice(order, marketPrice);
    if (price === null) continue;
    reserved = add(
      reserved,
      marginFor(order.quantity, price, order.leverage ?? 1, order.stopLoss ?? null),
    );
    // With its costs, paid from cash when it fills.
    if (order.side !== undefined) {
      reserved = add(reserved, openingCost(costs, positionSideFor(order.side), order.quantity, price));
    }
  }
  return reserved;
}

// ----------------------------------------------------------------- positions

export interface PositionState {
  side: PositionSide;
  quantity: Money;
  entryPrice: Money;
  stopLoss: Money | null;
  takeProfit: Money | null;
  /** Cash locked while open (isolated margin); the whole value at 1x. */
  margin: Money;
  /** Costs paid so far: opening's while open, opening's and closing's once closed. */
  fees?: Money;
}

/** Cash set aside while the position is open. */
export function positionMargin(position: Pick<PositionState, 'margin'>): Money {
  return position.margin;
}

/** Profit (positive) or loss (negative) if the position closed at `price`. */
export function unrealizedPnl(
  position: Pick<PositionState, 'side' | 'quantity' | 'entryPrice'>,
  price: Money,
): Money {
  const move =
    position.side === 'LONG'
      ? subtract(price, position.entryPrice)
      : subtract(position.entryPrice, price);
  return multiply(move, position.quantity);
}

/** P&L as a percentage of the margin, which for 1x is the move in the price. */
export function pnlPercent(
  position: Pick<PositionState, 'side' | 'quantity' | 'entryPrice' | 'margin'>,
  price: Money,
): number {
  const margin = positionMargin(position);
  if (isZero(margin)) return 0;
  return toNumber(divide(unrealizedPnl(position, price), margin)) * 100;
}

/**
 * Whether a traded price closes the position, and why.
 *
 * A stop loss or take profit the price has reached comes first, so a stop set
 * exactly at the liquidation price (as unlimited leverage does) closes as the
 * stop it is. Otherwise, a position whose loss has used up its margin is
 * liquidated: letting it run further would overdraw the account. At 1x that
 * is a short run to twice its entry; with leverage it comes much sooner.
 */
export function exitTrigger(position: PositionState, price: Money): CloseReason | null {
  if (position.side === 'LONG') {
    if (position.stopLoss !== null && compare(price, position.stopLoss) <= 0) return 'STOP_LOSS';
    if (position.takeProfit !== null && compare(price, position.takeProfit) >= 0) {
      return 'TAKE_PROFIT';
    }
  } else {
    if (position.stopLoss !== null && compare(price, position.stopLoss) >= 0) return 'STOP_LOSS';
    if (position.takeProfit !== null && compare(price, position.takeProfit) <= 0) {
      return 'TAKE_PROFIT';
    }
  }

  const equity = add(positionMargin(position), unrealizedPnl(position, price));
  return compare(equity, ZERO) <= 0 ? 'LIQUIDATION' : null;
}

export interface Settlement {
  /** After every cost, opening's and closing's. */
  realizedPnl: Money;
  /** Margin plus the price's P&L, less closing's costs: what goes back into cash. */
  cashReturned: Money;
  /** Every cost the position paid, opening's and closing's. */
  fees: Money;
}

/**
 * Closes at the traded price, paying closing's costs. A short gapped far past
 * its liquidation price can return less than nothing; that is recorded
 * honestly rather than clamped, so the books always balance.
 */
export function settlePosition(position: PositionState, exitPrice: Money, costs: TradingCosts = NO_COSTS): Settlement {
  const gross = unrealizedPnl(position, exitPrice);
  const exitCost = closingCost(costs, position.side, position.quantity, exitPrice);
  const fees = add(position.fees ?? ZERO, exitCost);
  return {
    realizedPnl: subtract(gross, fees),
    cashReturned: subtract(add(positionMargin(position), gross), exitCost),
    fees,
  };
}

// ------------------------------------------------------------------- account

export interface AccountSummary {
  initialBalance: Money;
  /** Cash not locked in open positions. Includes what pending orders reserve. */
  cash: Money;
  reservedCash: Money;
  /** Cash free for a new order. */
  availableCash: Money;
  usedMargin: Money;
  floatingPnl: Money;
  realizedPnl: Money;
  /** Cash plus the value of every open position at the current price. */
  equity: Money;
  /** Realized plus floating. */
  totalPnl: Money;
  totalPnlPercent: number;
}

/**
 * Values the account at the given prices. A position with no known price is
 * valued at its entry, which shows zero floating P&L rather than a bogus loss.
 */
export function summarizeAccount(input: {
  initialBalance: Money;
  cash: Money;
  reservedCash: Money;
  realizedPnl: Money;
  positions: ReadonlyArray<PositionState & { symbolId: string }>;
  prices: ReadonlyMap<string, Money>;
}): AccountSummary {
  let usedMargin = ZERO;
  let floatingPnl = ZERO;
  let openFees = ZERO;
  for (const position of input.positions) {
    usedMargin = add(usedMargin, positionMargin(position));
    openFees = add(openFees, position.fees ?? ZERO);
    const price = input.prices.get(position.symbolId);
    if (price !== undefined) floatingPnl = add(floatingPnl, unrealizedPnl(position, price));
  }

  // Open positions' costs have left cash already: the total counts them.
  const totalPnl = subtract(add(input.realizedPnl, floatingPnl), openFees);
  return {
    initialBalance: input.initialBalance,
    cash: input.cash,
    reservedCash: input.reservedCash,
    availableCash: subtract(input.cash, input.reservedCash),
    usedMargin,
    floatingPnl,
    realizedPnl: input.realizedPnl,
    equity: add(add(input.cash, usedMargin), floatingPnl),
    totalPnl,
    totalPnlPercent: isZero(input.initialBalance)
      ? 0
      : toNumber(divide(totalPnl, input.initialBalance)) * 100,
  };
}

// ------------------------------------------------------------ equity curve

/** One position, or one partially closed piece of it, as the curve sees it. */
export interface EquityLot {
  symbolId: string;
  side: PositionSide;
  quantity: number;
  entryPrice: number;
  openedAt: number;
  /** Epoch ms; null while still open. */
  closedAt: number | null;
  /** After costs, once closed. */
  realizedPnl: number | null;
  /** Costs paid while open (opening's), taken off its floating P&L. */
  fees?: number;
}

export interface EquityCurve {
  /** Bar open times, epoch ms. */
  times: number[];
  /** Account equity at the end of each bar. */
  total: number[];
  /** Each symbol's contribution to equity: its realized plus floating P&L. */
  bySymbol: Record<string, number[]>;
}

/**
 * Rebuilds how an account's equity moved, bar by bar, from its trades and
 * the markets' historical closes.
 *
 * At the end of each bar, a lot not yet opened contributes nothing, a lot
 * already closed contributes its realized P&L, and a lot still open
 * contributes its floating P&L at that bar's close, less the costs it paid to
 * open. Equity is the initial balance plus all of it: exactly cash plus open
 * positions at their market value.
 *
 * `closes` holds each symbol's close by bar open time. A bar missing from it
 * reuses the symbol's last known close; before any close is known, an open
 * lot counts as flat.
 *
 * Numbers rather than exact decimals: this is a chart, and the exact figures
 * live in the ledger.
 */
export function buildEquityCurve(input: {
  initialBalance: number;
  times: readonly number[];
  intervalMs: number;
  /** The instant the last bar is valued at, if it is still forming. */
  now?: number;
  lots: readonly EquityLot[];
  closes: ReadonlyMap<string, ReadonlyMap<number, number>>;
}): EquityCurve {
  const { initialBalance, times, intervalMs, lots, closes } = input;
  const symbols = [...new Set(lots.map((lot) => lot.symbolId))].sort();
  const bySymbol: Record<string, number[]> = Object.fromEntries(symbols.map((s) => [s, []]));
  const total: number[] = [];
  const lastClose = new Map<string, number>();

  for (const time of times) {
    const at = Math.min(time + intervalMs, input.now ?? Number.POSITIVE_INFINITY);
    for (const symbol of symbols) {
      const close = closes.get(symbol)?.get(time);
      if (close !== undefined) lastClose.set(symbol, close);
    }

    const contribution = new Map<string, number>(symbols.map((s) => [s, 0]));
    for (const lot of lots) {
      if (lot.openedAt > at) continue;
      let pnl = 0;
      if (lot.closedAt !== null && lot.closedAt <= at) {
        pnl = lot.realizedPnl ?? 0;
      } else {
        const price = lastClose.get(lot.symbolId);
        if (price !== undefined) {
          const move = lot.side === 'LONG' ? price - lot.entryPrice : lot.entryPrice - price;
          pnl = move * lot.quantity;
        }
        pnl -= lot.fees ?? 0;
      }
      contribution.set(lot.symbolId, contribution.get(lot.symbolId)! + pnl);
    }

    let sum = initialBalance;
    for (const symbol of symbols) {
      const value = contribution.get(symbol)!;
      bySymbol[symbol]!.push(value);
      sum += value;
    }
    total.push(sum);
  }

  return { times: [...times], total, bySymbol };
}

// ------------------------------------------------------------- risk sizing

/**
 * Quantity decimals for a market at `price`: enough that one step is worth
 * about a cent, e.g. 7 for BTC near $60,000 and 1 for DOGE near $0.10.
 */
export function quantityDecimals(price: number): number {
  if (!(price > 0)) return 6;
  return Math.min(8, Math.max(0, Math.ceil(Math.log10(price)) + 2));
}

export type RiskSizing =
  | {
      ok: true;
      quantity: Money;
      /** The loss if the stop loss is hit, at the rounded quantity. */
      risk: Money;
      /** The quantity was cut to what available cash can fund, so risk < asked. */
      capped: boolean;
    }
  | { ok: false; notice: Notice };

/**
 * Sizes an order so that hitting its stop loss loses `riskAmount`:
 * quantity = riskAmount / |entry − stop loss|, rounded down.
 *
 * Positions are fully funded, so the quantity is also capped at what the
 * available cash buys at the entry; `capped` says so, and `risk` then reports
 * the smaller real risk. Rounding is always down, so the risk never exceeds
 * what was asked for.
 */
export function sizeByRisk(input: {
  riskAmount: Money;
  entry: Money;
  stopLoss: Money;
  availableCash: Money;
  /** 1 (default), a leverage from LEVERAGE_CHOICES, or 0 for unlimited. */
  leverage?: number;
}): RiskSizing {
  const { riskAmount, entry, stopLoss, availableCash } = input;
  const leverage = input.leverage ?? 1;
  if (!isPositive(riskAmount)) return { ok: false, notice: notice('riskNotPositive') };
  if (!isPositive(entry)) return { ok: false, notice: notice('noEntryToSize') };

  const gap = subtract(entry, stopLoss);
  const distance = isNegative(gap) ? subtract(ZERO, gap) : gap;
  if (isZero(distance)) return { ok: false, notice: notice('stopEqualsEntry') };

  // With leverage L, the position is liquidated once it has moved 1/L against
  // it; a stop further out than that would never be reached.
  if (leverage !== UNLIMITED_LEVERAGE && compare(multiply(distance, String(leverage)), entry) > 0) {
    return { ok: false, notice: notice('liquidatedBeforeStop', { leverage }) };
  }

  const decimals = quantityDecimals(toNumber(entry));
  let quantity = roundDown(divide(riskAmount, distance), decimals);
  // The most the cash can back: its buying power at L, or, unlimited, as
  // much as the cash can lose at the stop.
  const affordable = roundDown(
    leverage === UNLIMITED_LEVERAGE
      ? divide(availableCash, distance)
      : divide(multiply(availableCash, String(leverage)), entry),
    decimals,
  );
  const capped = compare(quantity, affordable) > 0;
  if (capped) quantity = affordable;

  if (!isPositive(quantity)) {
    return { ok: false, notice: notice(capped ? 'notEnoughCash' : 'riskTooSmall') };
  }
  return { ok: true, quantity, risk: multiply(quantity, distance), capped };
}

/**
 * What the account is worth at the given prices: cash plus every open
 * position's margin and floating P&L. A position with no price counts at its
 * entry. Risk percentages are taken of this.
 */
export function accountEquity(
  cash: Money,
  positions: ReadonlyArray<PositionState & { symbolId: string }>,
  prices: ReadonlyMap<string, Money>,
): Money {
  let equity = cash;
  for (const position of positions) {
    const price = prices.get(position.symbolId);
    equity = add(equity, positionMargin(position));
    if (price !== undefined) equity = add(equity, unrealizedPnl(position, price));
  }
  return equity;
}
