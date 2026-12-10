import {
  type Money,
  ZERO,
  add,
  compare,
  divide,
  money,
  multiply,
  subtract,
  toNumber,
} from '../money';
import {
  NO_COSTS,
  ORDER_TYPES,
  type CloseReason,
  type TradingCosts,
  openingCost,
  type OrderSide,
  type OrderType,
  accountEquity,
  computeReservedCash,
  entryReferencePrice,
  isLeverage,
  liquidationPrice,
  marginFor,
  needsLimitPrice,
  needsStopPrice,
  positionSideFor,
  settlePosition,
  sizeByRisk,
  stopBeyondLiquidation,
  validateOrder,
  validateProtection,
} from '../paper-trading';
import { type Notice, notice } from '../notice';
import {
  type Adjustment,
  checkMarketRules,
  conformToMarket,
  marketRules,
  roundDownToLot,
  wholeLots,
} from '../market-rules';
import { type TradingCalendar, WEEKDAY_CALENDAR, settlementTime } from '../settlement';
import type { PaperOrderRecord, PaperPositionRecord } from '../paper-records';
import type { ReplayState } from './state';

/**
 * The bar replay engine: paper trading against a replayed clock instead of
 * live ticks. Pure and synchronous, so the browser runs it as bars play.
 *
 * Every rule is the paper account's own, from `paper-trading.ts`: the same
 * validation, sizing, margin, liquidation and settlement. What differs is how
 * price moves: a bar at a time, not tick by tick. A bar only says its open,
 * high, low and close, not the order they came in, so it is settled as the
 * worst case (a stop loss the bar reached counts before a take profit it also
 * reached, and a new position's take profit waits for the next bar). For
 * precision, the caller feeds the bar's 1m bars one by one instead.
 */

/** The replay clock and market, at the moment of an action. */
export interface ReplayMarket {
  sessionId: string;
  symbolId: string;
  /** Shown in messages, e.g. "BTC". */
  label: string;
  /** The last price: the latest bar's close. */
  price: Money;
  /** The replay clock, epoch ms. */
  time: number;
  /** The money the session is in: dollars for crypto, dong for Vietnamese stocks. */
  currency?: 'USD' | 'VND';
  /** Trading days, which Vietnamese settlement (T+2) counts; weekdays if absent. */
  calendar?: TradingCalendar;
  /** The day's reference price (the last session's close), for the price band. */
  reference?: Money | null;
  /** How a replay time reads in a message, e.g. a bar number while dates are hidden. */
  formatTime?: (time: number) => string;
  /** The session's fee and sales tax; none if absent. */
  costs?: TradingCosts;
  /**
   * The factor the session shows its prices at (1 when they are real). Trading is always in the real prices; a message that names a price
   * names it at this factor, so it agrees with the screen.
   */
  priceScale?: number;
  /**
   * A market order waits for the next bar and fills at its open, as a trader who sees a bar close can only act on what comes after it; without
   * this it fills at once, at the price now.
   */
  marketAtNextOpen?: boolean;
  /**
   * The trading day a time falls on, as a number that grows with the day. Given when the session's bars are finer than a day: a market
   * order then waits for the first bar of a LATER day than the one it was placed in, so it fills at the next day's open whatever the
   * chart's timeframe. Absent, the next bar is the next day's (a daily or coarser session), and the order fills at it.
   */
  dayKey?: (time: number) => number;
}

/** A bar, or the part of one, to settle. */
export interface ReplayBar {
  /** When this stretch starts: the time any fill or close in it is stamped with. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

/** Every outcome carries a notice for the user, in the app's words. */
export type EngineResult =
  | {
      ok: true;
      state: ReplayState;
      notice: Notice;
      /** Values moved onto the exchange's rules (price steps, band, lots) on the way in. */
      adjustments?: Adjustment[];
    }
  | { ok: false; notice: Notice };

export interface ReplayEvent {
  kind: 'fill' | 'close' | 'trigger' | 'reject' | 'alert';
  notice: Notice;
  /** For a close: the realized P&L. */
  pnl?: number;
  /** For a close: why the position left (the stop loss, the take profit, liquidation). */
  reason?: CloseReason;
  /** The order that filled, triggered or was rejected. */
  orderId?: string;
  /** For a fill, the position it opened; for a close, the position that closed (see `ReplayState.closed`). */
  positionId?: string;
  /** For an alert: which one, and the price it was set at. */
  alertId?: string;
  price?: number;
}

/** An order as the ticket sends it: text amounts, parsed and checked here. */
export interface ReplayOrderInput {
  side: OrderSide;
  type: OrderType;
  quantity: string;
  limitPrice?: string;
  stopPrice?: string;
  stopLoss?: string;
  takeProfit?: string;
  risk?: { unit: 'percent' | 'amount'; value: string; leverage?: number };
  /** Lock the stop loss the order is placed with: it may be raised toward the entry afterwards, never lowered below it and never removed. */
  lockStop?: boolean;
  /** Why the order is placed, as its author put it; kept with the order, the position it opens and the trade it closes as. */
  idea?: string;
}

// ------------------------------------------------------------------ helpers

/** The state with an open position's idea replaced (an empty one removes it); null when there is no such position. */
export function setPositionIdea(state: ReplayState, positionId: string, idea: string): ReplayState | null {
  if (!state.positions.some((p) => p.id === positionId)) return null;
  const text = cleanIdea(idea);
  return { ...state, positions: state.positions.map((p) => (p.id === positionId ? { ...p, idea: text } : p)) };
}

/** The state with a pending order's idea replaced (an empty one removes it); null when there is no such order. */
export function setOrderIdea(state: ReplayState, orderId: string, idea: string): ReplayState | null {
  if (!state.orders.some((o) => o.id === orderId)) return null;
  const text = cleanIdea(idea);
  return { ...state, orders: state.orders.map((o) => (o.id === orderId ? { ...o, idea: text } : o)) };
}

/** An idea trimmed and cut to 500 characters; null when there is none. */
export function cleanIdea(raw: string | undefined | null): string | null {
  const text = (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 500);
  return text.length === 0 ? null : text;
}

const AMOUNT = /^\d*\.?\d+$/;

/** A ticket field an amount comes from; the app translates its name. */
type AmountField = 'quantity' | 'risk' | 'limitPrice' | 'stopPrice' | 'stopLoss' | 'takeProfit' | 'quantityToClose';

function parseAmount(raw: string | undefined, field: AmountField): Money | { notice: Notice } {
  const trimmed = (raw ?? '').trim();
  if (trimmed.length === 0) return { notice: notice('amountRequired', { field }) };
  if (!AMOUNT.test(trimmed)) return { notice: notice('amountNotNumber', { field }) };
  const value = money(trimmed);
  if (Number(value) <= 0) return { notice: notice('amountNotPositive', { field }) };
  return value;
}

function parseOptional(raw: string | undefined, field: AmountField): Money | null | { notice: Notice } {
  if (raw == null || raw.trim().length === 0) return null;
  return parseAmount(raw, field);
}

/** Money for a message: "$1,234.50", or "1,234,500 ₫" in dong (which has no minor unit). */
/** A real price as the session shows it in a message (see `ReplayMarket.priceScale`). */
function shownAt(value: number, scale: number | undefined): number {
  return scale === undefined || scale === 1 ? value : value * scale;
}

function usd(value: number, currency: 'USD' | 'VND' = 'USD'): string {
  if (currency === 'VND') return `${Math.round(Math.abs(value)).toLocaleString('en-US')} ₫`;
  const digits = Math.abs(value) >= 1 ? 2 : 6;
  return `$${Math.abs(value).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function signedUsd(value: number, currency: 'USD' | 'VND' = 'USD'): string {
  return `${value > 0 ? '+' : value < 0 ? '−' : ''}${usd(value, currency)}`;
}

/** When a position's shares can be sold: at once, or 12:30 on T+2 for Vietnamese stocks. */
function sellableAt(position: Pick<PaperPositionRecord, 'symbolId' | 'openedAt'>, calendar?: TradingCalendar): number {
  return settlementTime(calendar ?? WEEKDAY_CALENDAR, position.symbolId, new Date(position.openedAt).getTime());
}

/** Why a position cannot be sold at the market's time, or null when it can. */
function notYetSellable(position: PaperPositionRecord, market: ReplayMarket): Notice | null {
  const at = sellableAt(position, market.calendar);
  if (at <= market.time) return null;
  return notice('notSettled', { eta: market.formatTime ? market.formatTime(at) : new Date(at).toISOString() });
}

/**
 * A locked stop loss (`ReplayOrderInput.lockStop`) only moves up toward the entry: taking it away, or putting it below the level it was
 * placed at, is refused. Null when the stop is free (no floor) or the move is allowed.
 */
function lockedStopProblem(
  floor: Money | undefined,
  next: Money | null,
  long: boolean,
  currency: 'USD' | 'VND' | undefined,
  scale?: number,
): Notice | null {
  if (floor === undefined) return null;
  if (next === null) return notice('stopLossLocked');
  if (long ? compare(next, floor) < 0 : compare(next, floor) > 0) {
    return notice('stopBelowOriginal', { level: usd(shownAt(toNumber(floor), scale), currency) });
  }
  return null;
}

function trimQty(quantity: Money): string {
  return quantity.includes('.') ? quantity.replace(/\.?0+$/, '') : quantity;
}

function nextId(state: ReplayState): [string, number] {
  const seq = state.seq + 1;
  return [`r${seq}`, seq];
}

function availableCash(state: ReplayState, price: Money, costs: TradingCosts, excludeOrderId?: string): Money {
  const pending = state.orders.filter((o) => o.id !== excludeOrderId);
  return subtract(state.cash, computeReservedCash(pending, price, costs));
}

// ------------------------------------------------------------------ trading

/**
 * Opens a position from an order at `price`, taking its margin from cash.
 * Null when the cash is not there any more (the live account rejects then too).
 */
function fill(
  state: ReplayState,
  order: Pick<PaperOrderRecord, 'id' | 'symbolId' | 'side' | 'type' | 'quantity' | 'stopLoss' | 'takeProfit' | 'leverage' | 'idea'>,
  price: Money,
  time: number,
  sessionId: string,
  costs: TradingCosts,
): ReplayState | null {
  const margin = marginFor(order.quantity, price, order.leverage, order.stopLoss);
  const fees = openingCost(costs, positionSideFor(order.side), order.quantity, price);
  if (compare(add(margin, fees), state.cash) > 0) return null;
  const [id, seq] = nextId(state);
  const position: PaperPositionRecord = {
    id,
    portfolioId: sessionId,
    symbolId: order.symbolId,
    orderId: order.id,
    side: positionSideFor(order.side),
    quantity: order.quantity,
    entryPrice: price,
    leverage: order.leverage,
    margin,
    stopLoss: order.stopLoss,
    takeProfit: order.takeProfit,
    status: 'OPEN',
    exitPrice: null,
    realizedPnl: null,
    fees,
    closeReason: null,
    partial: false,
    openedAt: new Date(time),
    closedAt: null,
    orderType: order.type,
    idea: order.idea ?? null,
    initialStopLoss: order.stopLoss,
    initialTakeProfit: order.takeProfit,
  };
  return { ...state, seq, cash: subtract(subtract(state.cash, margin), fees), positions: [...state.positions, position] };
}

/** Closes all of a position, or `quantity` of it, at `price`. */
function close(
  state: ReplayState,
  position: PaperPositionRecord,
  price: Money,
  reason: CloseReason,
  time: number,
  costs: TradingCosts,
  quantity?: Money,
): { state: ReplayState; closed: PaperPositionRecord } {
  const partial = quantity !== undefined && compare(quantity, position.quantity) < 0;
  const closedQuantity = partial ? quantity : position.quantity;
  // The closed part takes its share of the margin, and of opening's costs, with it.
  const openFees = position.fees ?? ZERO;
  const closedMargin = partial
    ? divide(multiply(position.margin, closedQuantity), position.quantity)
    : position.margin;
  const closedFees = partial ? divide(multiply(openFees, closedQuantity), position.quantity) : openFees;
  const settlement = settlePosition(
    { ...position, quantity: closedQuantity, margin: closedMargin, fees: closedFees },
    price,
    costs,
  );
  const [id, seq] = partial ? nextId(state) : [position.id, state.seq];
  const closed: PaperPositionRecord = {
    ...position,
    id,
    quantity: closedQuantity,
    margin: closedMargin,
    status: 'CLOSED',
    exitPrice: price,
    realizedPnl: settlement.realizedPnl,
    fees: settlement.fees,
    closeReason: reason,
    partial,
    closedAt: new Date(time),
  };
  const positions = partial
    ? state.positions.map((p) =>
        p.id === position.id
          ? {
              ...p,
              quantity: subtract(p.quantity, closedQuantity),
              margin: subtract(p.margin, closedMargin),
              fees: subtract(openFees, closedFees),
            }
          : p,
      )
    : state.positions.filter((p) => p.id !== position.id);
  return {
    state: {
      ...state,
      seq,
      cash: add(state.cash, settlement.cashReturned),
      realizedPnl: add(state.realizedPnl, settlement.realizedPnl),
      positions,
      closed: [closed, ...state.closed],
    },
    closed,
  };
}

/**
 * Places an order, as `placePaperOrder` does for the live account: parsed,
 * risk-sized if asked, validated against the replay price and the cash left
 * after pending orders' reservations; a market order fills at once.
 */
export function placeOrder(state: ReplayState, market: ReplayMarket, input: ReplayOrderInput): EngineResult {
  if (input.side !== 'BUY' && input.side !== 'SELL') return { ok: false, notice: notice('chooseSide') };
  if (!ORDER_TYPES.includes(input.type)) return { ok: false, notice: notice('orderTypeUnsupported') };

  let quantity: Money | { notice: Notice } = input.risk ? ZERO : parseAmount(input.quantity, 'quantity');
  if (typeof quantity !== 'string') return { ok: false, notice: quantity.notice };

  let riskValue: Money | null = null;
  if (input.risk) {
    if (input.risk.unit !== 'percent' && input.risk.unit !== 'amount') {
      return { ok: false, notice: notice('chooseRiskUnit') };
    }
    const parsed = parseAmount(input.risk.value, 'risk');
    if (typeof parsed !== 'string') return { ok: false, notice: parsed.notice };
    if (input.risk.unit === 'percent' && compare(parsed, '100') > 0) {
      return { ok: false, notice: notice('riskOver100') };
    }
    riskValue = parsed;
    if (input.risk.leverage !== undefined && !isLeverage(input.risk.leverage)) {
      return { ok: false, notice: notice('leverageUnavailable') };
    }
  }
  const leverage = input.risk?.leverage ?? 1;

  const parsedLimit = needsLimitPrice(input.type) ? parseAmount(input.limitPrice, 'limitPrice') : null;
  if (parsedLimit !== null && typeof parsedLimit !== 'string') return { ok: false, notice: parsedLimit.notice };
  const parsedStop = needsStopPrice(input.type) ? parseAmount(input.stopPrice, 'stopPrice') : null;
  if (parsedStop !== null && typeof parsedStop !== 'string') return { ok: false, notice: parsedStop.notice };
  const parsedStopLoss = parseOptional(input.stopLoss, 'stopLoss');
  if (parsedStopLoss !== null && typeof parsedStopLoss !== 'string') return { ok: false, notice: parsedStopLoss.notice };
  let limitPrice: Money | null = parsedLimit;
  let stopPrice: Money | null = parsedStop;
  let stopLoss: Money | null = parsedStopLoss;
  const parsedTakeProfit = parseOptional(input.takeProfit, 'takeProfit');
  if (parsedTakeProfit !== null && typeof parsedTakeProfit !== 'string') {
    return { ok: false, notice: parsedTakeProfit.notice };
  }

  // Prices that miss the exchange's steps or band are moved onto them, not
  // refused; the notice says what moved. Before sizing, so a risk-sized
  // order is sized on the prices it will actually use.
  const conformed = conformToMarket(
    market.symbolId,
    { limitPrice, stopPrice, stopLoss, takeProfit: parsedTakeProfit },
    market.reference ?? null,
  );
  const adjustments = [...conformed.adjustments];
  ({ limitPrice, stopPrice, stopLoss } = conformed.values);
  const takeProfit = conformed.values.takeProfit;

  const cash = availableCash(state, market.price, market.costs ?? NO_COSTS);

  if (input.risk && riskValue !== null) {
    if (stopLoss === null) return { ok: false, notice: notice('riskNeedsStop') };
    const entry = entryReferencePrice({ type: input.type, limitPrice, stopPrice }, market.price);
    if (entry === null) return { ok: false, notice: notice('noPrice') };
    const riskAmount =
      input.risk.unit === 'percent'
        ? divide(multiply(equityOf(state, market.price), riskValue), '100')
        : riskValue;
    const sizing = sizeByRisk({ riskAmount, entry, stopLoss, availableCash: cash, leverage });
    if (!sizing.ok) return { ok: false, notice: sizing.notice };
    // Whole lots where the market trades in lots: the risk stays at or under the ask.
    quantity = roundDownToLot(market.symbolId, sizing.quantity);
    if (compare(quantity, ZERO) <= 0) return { ok: false, notice: notice('riskTooSmall') };
  }

  if (!input.risk) {
    const lots = conformToMarket(market.symbolId, { quantity }, null);
    adjustments.push(...lots.adjustments);
    quantity = lots.values.quantity ?? quantity;
  }

  const request = { side: input.side, type: input.type, quantity, limitPrice, stopPrice, stopLoss, takeProfit, leverage };
  const breach = checkMarketRules(market.symbolId, request, market.reference ?? null);
  if (breach) return { ok: false, notice: breach };
  const validation = validateOrder(request, { availableCash: cash, marketPrice: market.price, costs: market.costs });
  if (!validation.ok) return { ok: false, notice: validation.notice };

  if (input.lockStop && stopLoss === null) return { ok: false, notice: notice('riskNeedsStop') };
  const [id, seq] = nextId(state);
  const stopFloors = input.lockStop && stopLoss !== null ? { ...state.stopFloors, [id]: stopLoss } : state.stopFloors;
  const order: PaperOrderRecord = {
    id,
    portfolioId: market.sessionId,
    symbolId: market.symbolId,
    ...request,
    triggeredAt: null,
    status: 'PENDING',
    filledQuantity: ZERO,
    filledPrice: null,
    rejectReason: null,
    createdAt: new Date(market.time),
    filledAt: null,
    idea: cleanIdea(input.idea),
  };

  if (input.type === 'MARKET' && !market.marketAtNextOpen) {
    const filled = fill({ ...state, seq, stopFloors }, order, market.price, market.time, market.sessionId, market.costs ?? NO_COSTS);
    if (!filled) return { ok: false, notice: notice('notEnoughCash') };
    return {
      ok: true,
      state: filled,
      adjustments,
      notice: notice('marketFilled', {
        side: input.side,
        qty: trimQty(quantity),
        asset: market.label,
        price: usd(shownAt(toNumber(market.price), market.priceScale), market.currency),
      }),
    };
  }

  return {
    ok: true,
    state: { ...state, seq, stopFloors, orders: [...state.orders, order] },
    adjustments,
    notice: input.type === 'MARKET' ? notice('marketNextOpen') : notice('orderPlaced', { type: input.type }),
  };
}

export function cancelOrder(state: ReplayState, orderId: string): EngineResult {
  if (!state.orders.some((o) => o.id === orderId)) return { ok: false, notice: notice('orderNotPending') };
  return { ok: true, state: { ...state, orders: state.orders.filter((o) => o.id !== orderId) }, notice: notice('orderCancelled') };
}

export function cancelAllOrders(state: ReplayState): EngineResult {
  const count = state.orders.length;
  if (count === 0) return { ok: false, notice: notice('noPendingOrders') };
  return {
    ok: true,
    state: { ...state, orders: [] },
    notice: notice('cancelledOrders', { count }),
  };
}

/** Moves a pending order's levels; validated like a new order, as `modifyPaperOrder` does. */
export function modifyOrder(
  state: ReplayState,
  market: ReplayMarket,
  orderId: string,
  changes: { limitPrice?: string; stopPrice?: string; stopLoss?: string; takeProfit?: string },
): EngineResult {
  const order = state.orders.find((o) => o.id === orderId);
  if (!order) return { ok: false, notice: notice('orderNotPending') };

  const levels = {
    limitPrice: order.limitPrice,
    stopPrice: order.stopPrice,
    stopLoss: order.stopLoss,
    takeProfit: order.takeProfit,
  };
  if (changes.limitPrice !== undefined) {
    if (!needsLimitPrice(order.type)) return { ok: false, notice: notice('noLimitPrice') };
    const parsed = parseAmount(changes.limitPrice, 'limitPrice');
    if (typeof parsed !== 'string') return { ok: false, notice: parsed.notice };
    levels.limitPrice = parsed;
  }
  if (changes.stopPrice !== undefined) {
    if (!needsStopPrice(order.type)) return { ok: false, notice: notice('noStopPrice') };
    if (order.triggeredAt) return { ok: false, notice: notice('stopAlreadyTriggered') };
    const parsed = parseAmount(changes.stopPrice, 'stopPrice');
    if (typeof parsed !== 'string') return { ok: false, notice: parsed.notice };
    levels.stopPrice = parsed;
  }
  for (const field of ['stopLoss', 'takeProfit'] as const) {
    if (changes[field] === undefined) continue;
    const parsed = parseOptional(changes[field], field);
    if (parsed !== null && typeof parsed !== 'string') return { ok: false, notice: parsed.notice };
    levels[field] = parsed;
  }

  const moved = conformToMarket(market.symbolId, levels, market.reference ?? null);
  Object.assign(levels, moved.values);
  const locked = lockedStopProblem(state.stopFloors[orderId], levels.stopLoss, order.side === 'BUY', market.currency, market.priceScale);
  if (locked) return { ok: false, notice: locked };
  const breach = checkMarketRules(market.symbolId, { ...order, ...levels }, market.reference ?? null, market.priceScale);
  if (breach) return { ok: false, notice: breach };

  const triggered = order.type === 'STOP_LIMIT' && order.triggeredAt !== null;
  const validation = validateOrder(
    {
      side: order.side,
      type: triggered ? 'LIMIT' : order.type,
      quantity: order.quantity,
      leverage: order.leverage,
      ...levels,
      stopPrice: triggered ? null : levels.stopPrice,
    },
    {
      availableCash: availableCash(state, market.price, market.costs ?? NO_COSTS, orderId),
      marketPrice: market.price,
      costs: market.costs,
      priceScale: market.priceScale,
    },
  );
  if (!validation.ok) return { ok: false, notice: validation.notice };

  return {
    ok: true,
    state: { ...state, orders: state.orders.map((o) => (o.id === orderId ? { ...o, ...levels } : o)) },
    adjustments: moved.adjustments,
    notice: notice('orderUpdated'),
  };
}

/** Closes a position at the replay price: all of it, or `quantity`. */
export function closePosition(
  state: ReplayState,
  market: ReplayMarket,
  positionId: string,
  quantity?: string,
): EngineResult {
  const position = state.positions.find((p) => p.id === positionId);
  if (!position) return { ok: false, notice: notice('positionAlreadyClosed') };
  const unsettled = notYetSellable(position, market);
  if (unsettled) return { ok: false, notice: unsettled };
  let amount: Money | undefined;
  if (quantity !== undefined) {
    const parsed = parseAmount(quantity, 'quantityToClose');
    if (typeof parsed !== 'string') return { ok: false, notice: parsed.notice };
    if (compare(parsed, position.quantity) > 0) {
      return { ok: false, notice: notice('closeAtMost', { max: trimQty(position.quantity) }) };
    }
    if (!wholeLots(market.symbolId, parsed)) {
      return { ok: false, notice: notice('wholeLots', { lot: marketRules(market.symbolId).lotSize }) };
    }
    amount = parsed;
  }
  const result = close(state, position, market.price, 'MANUAL', market.time, market.costs ?? NO_COSTS, amount);
  const pnl = toNumber(result.closed.realizedPnl ?? ZERO);
  const values = {
    asset: market.label,
    price: usd(shownAt(toNumber(market.price), market.priceScale), market.currency),
    pnl: signedUsd(pnl, market.currency),
  };
  return {
    ok: true,
    state: result.state,
    notice: result.closed.partial
      ? notice('closedPartial', {
          ...values,
          qty: trimQty(result.closed.quantity),
          total: trimQty(position.quantity),
        })
      : notice('closedPosition', values),
  };
}

/** Closes every position that can be sold; ones still settling stay open. */
export function closeAllPositions(state: ReplayState, market: ReplayMarket): EngineResult {
  if (state.positions.length === 0) return { ok: false, notice: notice('noOpenPositions') };
  let next = state;
  let realized = 0;
  let count = 0;
  let held: Notice | null = null;
  for (const position of state.positions) {
    const unsettled = notYetSellable(position, market);
    if (unsettled) {
      held ??= unsettled;
      continue;
    }
    const result = close(next, position, market.price, 'MANUAL', market.time, market.costs ?? NO_COSTS);
    next = result.state;
    realized += toNumber(result.closed.realizedPnl ?? ZERO);
    count += 1;
  }
  if (count === 0) return { ok: false, notice: held ?? notice('noOpenPositions') };
  return {
    ok: true,
    state: next,
    notice: notice('closedPositions', { count, pnl: signedUsd(realized, market.currency) }),
  };
}

/** Sets or clears a position's SL and TP, checked against the replay price. */
export function updateProtection(
  state: ReplayState,
  market: ReplayMarket,
  positionId: string,
  input: { stopLoss: string; takeProfit: string },
): EngineResult {
  const rawStopLoss = parseOptional(input.stopLoss, 'stopLoss');
  if (rawStopLoss !== null && typeof rawStopLoss !== 'string') return { ok: false, notice: rawStopLoss.notice };
  const rawTakeProfit = parseOptional(input.takeProfit, 'takeProfit');
  if (rawTakeProfit !== null && typeof rawTakeProfit !== 'string') return { ok: false, notice: rawTakeProfit.notice };

  const position = state.positions.find((p) => p.id === positionId);
  if (!position) return { ok: false, notice: notice('positionAlreadyClosed') };
  // Levels off the price step move to the nearest one.
  const moved = conformToMarket(market.symbolId, { stopLoss: rawStopLoss, takeProfit: rawTakeProfit }, null);
  const stopLoss = moved.values.stopLoss ?? null;
  const takeProfit = moved.values.takeProfit ?? null;
  const locked = lockedStopProblem(
    position.orderId ? state.stopFloors[position.orderId] : undefined,
    stopLoss,
    position.side === 'LONG',
    market.currency,
    market.priceScale,
  );
  if (locked) return { ok: false, notice: locked };
  const validation = validateProtection(position.side, market.price, stopLoss, takeProfit, 'current');
  if (!validation.ok) return { ok: false, notice: validation.notice };
  if (stopLoss !== null) {
    const liquidation = liquidationPrice(position.side, position.entryPrice, position.quantity, position.margin);
    const problem = stopBeyondLiquidation(position.side, stopLoss, liquidation, position.leverage, market.priceScale);
    if (problem) return { ok: false, notice: problem };
  }
  return {
    ok: true,
    state: {
      ...state,
      positions: state.positions.map((p) => (p.id === positionId ? { ...p, stopLoss, takeProfit } : p)),
    },
    adjustments: moved.adjustments,
    notice: notice('protectionUpdated'),
  };
}

/** Cash plus every open position valued at `price` (a replay has one market). */
export function equityOf(state: ReplayState, price: Money): Money {
  const prices = new Map(state.positions.map((p) => [p.symbolId, price]));
  return accountEquity(state.cash, state.positions, prices);
}

// ------------------------------------------------------------------ the clock

/** Where a resting order fills in this bar, if it does; or that a stop-limit's stop triggered. */
function orderInBar(
  order: PaperOrderRecord,
  bar: ReplayBar,
): { fill: number } | { trigger: true } | null {
  const buy = order.side === 'BUY';
  const limit = order.limitPrice === null ? null : toNumber(order.limitPrice);
  const stop = order.stopPrice === null ? null : toNumber(order.stopPrice);

  // A limit fills at the open if the bar opened past it (the better price is
  // the user's), else at the limit if the bar reached it.
  const limitFill = (level: number) =>
    buy
      ? bar.open <= level ? bar.open : bar.low <= level ? level : null
      : bar.open >= level ? bar.open : bar.high >= level ? level : null;
  // A stop fills at the open if the bar gapped through it (the slippage is
  // the user's), else at the stop.
  const stopFill = (level: number) =>
    buy
      ? bar.open >= level ? bar.open : bar.high >= level ? level : null
      : bar.open <= level ? bar.open : bar.low <= level ? level : null;

  switch (order.type) {
    case 'MARKET':
      return { fill: bar.open };
    case 'LIMIT': {
      const at = limit === null ? null : limitFill(limit);
      return at === null ? null : { fill: at };
    }
    case 'STOP': {
      const at = stop === null ? null : stopFill(stop);
      return at === null ? null : { fill: at };
    }
    case 'STOP_LIMIT': {
      if (limit === null) return null;
      if (order.triggeredAt) {
        const at = limitFill(limit);
        return at === null ? null : { fill: at };
      }
      if (stop === null) return null;
      const triggeredAt = stopFill(stop);
      if (triggeredAt === null) return null;
      // Triggered at `triggeredAt`; the limit then fills there if it is good
      // enough, or later in the bar if the price comes back to it.
      if (buy ? triggeredAt <= limit : triggeredAt >= limit) return { fill: triggeredAt };
      if (buy ? bar.low <= limit : bar.high >= limit) return { fill: limit };
      return { trigger: true };
    }
  }
}

/**
 * How a position leaves in this bar, if it does. The stop loss and the
 * liquidation price both lie on the losing side; the stop comes first (a stop
 * can never sit past liquidation). The worst case: a bar that reached both a
 * losing level and the take profit took the loss. `fresh`: opened inside this
 * bar, so the bar's open says nothing about it and its take profit waits.
 */
function exitInBar(
  position: PaperPositionRecord,
  bar: ReplayBar,
  fresh: boolean,
): { reason: CloseReason; price: number } | null {
  const long = position.side === 'LONG';
  const sl = position.stopLoss === null ? null : toNumber(position.stopLoss);
  const tp = position.takeProfit === null ? null : toNumber(position.takeProfit);
  const liq = toNumber(liquidationPrice(position.side, position.entryPrice, position.quantity, position.margin));
  const hasLiq = long ? liq > 0 : true;
  const beyond = (level: number, price: number) => (long ? price <= level : price >= level);
  const reached = (level: number) => (long ? bar.low <= level : bar.high >= level);
  const tpReached = (level: number) => (long ? bar.high >= level : bar.low <= level);

  if (!fresh) {
    if (sl !== null && beyond(sl, bar.open)) return { reason: 'STOP_LOSS', price: bar.open };
    if (hasLiq && beyond(liq, bar.open)) return { reason: 'LIQUIDATION', price: bar.open };
    if (tp !== null && (long ? bar.open >= tp : bar.open <= tp)) return { reason: 'TAKE_PROFIT', price: bar.open };
  }
  if (sl !== null && reached(sl)) return { reason: 'STOP_LOSS', price: sl };
  if (hasLiq && reached(liq)) return { reason: 'LIQUIDATION', price: liq };
  if (!fresh && tp !== null && tpReached(tp)) return { reason: 'TAKE_PROFIT', price: tp };
  return null;
}

/**
 * Plays one bar (or part of one) forward: resting orders that the bar reached
 * fill, then positions whose stop loss, take profit or liquidation price it
 * reached close. Returns what happened, for the notifications.
 */
export function advanceBar(
  state: ReplayState,
  bar: ReplayBar,
  market: Pick<ReplayMarket, 'sessionId' | 'label' | 'currency' | 'calendar' | 'costs' | 'priceScale' | 'dayKey'>,
): { state: ReplayState; events: ReplayEvent[] } {
  let next = state;
  const events: ReplayEvent[] = [];
  const fresh = new Set<string>();

  for (const order of state.orders) {
    // A market order waits for the first bar of a later day than the one it was placed in (the last bar seen ended just before its time).
    if (order.type === 'MARKET' && market.dayKey && market.dayKey(bar.time) <= market.dayKey(new Date(order.createdAt).getTime() - 1)) continue;
    const outcome = orderInBar(order, bar);
    if (outcome === null) continue;
    if ('trigger' in outcome) {
      next = {
        ...next,
        orders: next.orders.map((o) => (o.id === order.id ? { ...o, triggeredAt: new Date(bar.time) } : o)),
      };
      events.push({
        kind: 'trigger',
        orderId: order.id,
        notice: notice('stopLimitTriggered', { price: usd(shownAt(toNumber(order.limitPrice!), market.priceScale), market.currency) }),
      });
      continue;
    }
    const withoutOrder = { ...next, orders: next.orders.filter((o) => o.id !== order.id) };
    const price = money(outcome.fill);
    const filled = fill(withoutOrder, order, price, bar.time, market.sessionId, market.costs ?? NO_COSTS);
    if (!filled) {
      next = withoutOrder;
      events.push({ kind: 'reject', orderId: order.id, notice: notice('fillRejected', { type: order.type }) });
      continue;
    }
    next = filled;
    fresh.add(filled.positions.at(-1)!.id);
    events.push({
      kind: 'fill',
      orderId: order.id,
      positionId: filled.positions.at(-1)!.id,
      notice: notice('orderFilled', {
        type: order.type,
        side: order.side,
        qty: trimQty(order.quantity),
        asset: market.label,
        price: usd(shownAt(outcome.fill, market.priceScale), market.currency),
      }),
    });
  }

  for (const position of next.positions) {
    // Shares still settling (Vietnamese T+2) cannot be sold: their stop loss
    // and take profit wait until they arrive.
    if (sellableAt(position, market.calendar) > bar.time) continue;
    const exit = exitInBar(position, bar, fresh.has(position.id));
    if (!exit) continue;
    const result = close(next, position, money(exit.price), exit.reason, bar.time, market.costs ?? NO_COSTS);
    next = result.state;
    const pnl = toNumber(result.closed.realizedPnl ?? ZERO);
    events.push({
      kind: 'close',
      pnl,
      reason: exit.reason,
      positionId: result.closed.id,
      orderId: position.orderId ?? undefined,
      notice: notice('exitClosed', {
        reason: exit.reason,
        asset: market.label,
        side: position.side,
        price: usd(shownAt(exit.price, market.priceScale), market.currency),
        pnl: signedUsd(pnl, market.currency),
      }),
    });
  }
  // Price alerts: any bar whose range holds the price touches it. The alert is spent.
  const touched = next.alerts.filter((alert) => bar.low <= Number(alert.price) && Number(alert.price) <= bar.high);
  if (touched.length > 0) {
    next = { ...next, alerts: next.alerts.filter((alert) => !touched.includes(alert)) };
    for (const alert of touched) {
      events.push({
        kind: 'alert',
        alertId: alert.id,
        price: Number(alert.price),
        notice: notice('priceAlertHit', { asset: market.label, price: usd(shownAt(Number(alert.price), market.priceScale), market.currency) }),
      });
    }
  }
  return { state: next, events };
}

/** The state with a price alert at `price` (a positive number), and the id it was given. */
export function addAlert(state: ReplayState, price: number): { state: ReplayState; id: string } | null {
  if (!Number.isFinite(price) || price <= 0) return null;
  const [id, seq] = nextId(state);
  return { id, state: { ...state, seq, alerts: [...state.alerts, { id, price: String(price) }] } };
}

/** The state with an alert moved to another price; null when there is no such alert or the price is not one. */
export function moveAlert(state: ReplayState, id: string, price: number): ReplayState | null {
  if (!Number.isFinite(price) || price <= 0 || !state.alerts.some((alert) => alert.id === id)) return null;
  return { ...state, alerts: state.alerts.map((alert) => (alert.id === id ? { ...alert, price: String(price) } : alert)) };
}

/** The state without an alert. */
export function removeAlert(state: ReplayState, id: string): ReplayState {
  return { ...state, alerts: state.alerts.filter((alert) => alert.id !== id) };
}

/**
 * Whether a bar, played whole, would pass over the day a pending market order is waiting out: it starts on the day the order was placed
 * (or earlier), so the first bar of the next day is somewhere inside it and only its finer bars can say which. False without a `dayKey`.
 */
export function marketOrderWaitsInside(state: ReplayState, bar: ReplayBar, dayKey?: (time: number) => number): boolean {
  if (!dayKey) return false;
  return state.orders.some((o) => o.type === 'MARKET' && dayKey(bar.time) <= dayKey(new Date(o.createdAt).getTime() - 1));
}

/**
 * Whether a bar could settle differently depending on the order its prices
 * came in: two or more levels (entries, stops, targets, liquidations) inside
 * its range. Only then is it worth replaying its 1m bars.
 */
export function barIsAmbiguous(state: ReplayState, bar: ReplayBar): boolean {
  let levels = 0;
  const inside = (level: Money | null) => {
    if (level === null) return;
    const value = toNumber(level);
    if (value >= bar.low && value <= bar.high) levels += 1;
  };
  for (const order of state.orders) {
    inside(order.limitPrice);
    if (!order.triggeredAt) inside(order.stopPrice);
    inside(order.stopLoss);
    inside(order.takeProfit);
  }
  for (const position of state.positions) {
    inside(position.stopLoss);
    inside(position.takeProfit);
    inside(liquidationPrice(position.side, position.entryPrice, position.quantity, position.margin));
  }
  return levels >= 2;
}

