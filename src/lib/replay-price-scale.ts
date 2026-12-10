import type { Candle } from '@stocky/core';
import { type Money, type ReplayState, money } from '@stocky/db/pure';
import type { PaperOrderRecord, PaperPositionRecord } from '@stocky/db';
import type { Drawing } from '@/lib/drawings';

/**
 * A replay session can hide its real prices. Its prices are shown multiplied by one random factor (its "scale"), drawn when the session
 * is made and kept with it. The engine keeps trading in the real prices, so money (cash, fees, margin, P&L) and share counts are the
 * same as they would be; only the prices on screen and the prices typed in are the scaled ones. A finished session shows its real
 * prices again (its scale is 1), and so does a session that never hid them.
 */
export const PRICE_SCALE_MIN = 0.5;
export const PRICE_SCALE_MAX = 2;
/** The draws: whole steps of 0.0001 from the minimum to the maximum. */
export const PRICE_SCALE_STEPS = 15_000;

/** The factor for a whole-number draw in 0 to PRICE_SCALE_STEPS. */
export function priceScaleFromDraw(draw: number): number {
  const step = Math.min(Math.max(Math.floor(draw), 0), PRICE_SCALE_STEPS);
  return Math.round((PRICE_SCALE_MIN + step / 10_000) * 10_000) / 10_000;
}

/** A session's scale as it is shown: its own while it is unfinished and obscured, 1 otherwise. */
export function shownScale(priceScale: number | undefined, finished: boolean): number {
  return !finished && priceScale !== undefined && priceScale >= PRICE_SCALE_MIN && priceScale <= PRICE_SCALE_MAX ? priceScale : 1;
}

/** A real price as it is shown. */
export function shownPrice(value: number, scale: number): number {
  return scale === 1 ? value : roundPrice(value * scale);
}

/** A price as it is typed or dragged on screen, back in the real prices. */
export function realPrice(value: number, scale: number): number {
  return scale === 1 ? value : roundPrice(value / scale);
}

function roundPrice(value: number): number {
  return Math.round(value * 1e8) / 1e8;
}

/** Plain decimal text for a number, never in exponent form. */
function plainText(value: number): string {
  return value.toFixed(10).replace(/\.?0+$/, '') || '0';
}

function moneyText(value: number): Money {
  return money(plainText(value));
}

/** A price-valued Money field, converted; null and undefined stay as they are. */
function convertMoney(value: Money | null | undefined, convert: (price: number) => number): Money | null | undefined {
  if (value === null || value === undefined) return value;
  return moneyText(convert(Number(value)));
}

/** A position with its prices converted: entry, exit and the stop and take profit it has. Quantity, margin, fees and P&L are money. */
function convertPosition(position: PaperPositionRecord, convert: (price: number) => number): PaperPositionRecord {
  return {
    ...position,
    entryPrice: convertMoney(position.entryPrice, convert) as Money,
    exitPrice: convertMoney(position.exitPrice, convert) ?? null,
    stopLoss: convertMoney(position.stopLoss, convert) ?? null,
    takeProfit: convertMoney(position.takeProfit, convert) ?? null,
    ...(position.initialStopLoss === undefined ? {} : { initialStopLoss: convertMoney(position.initialStopLoss, convert) }),
    ...(position.initialTakeProfit === undefined ? {} : { initialTakeProfit: convertMoney(position.initialTakeProfit, convert) }),
  };
}

function convertOrder(order: PaperOrderRecord, convert: (price: number) => number): PaperOrderRecord {
  return {
    ...order,
    limitPrice: convertMoney(order.limitPrice, convert) ?? null,
    stopPrice: convertMoney(order.stopPrice, convert) ?? null,
    stopLoss: convertMoney(order.stopLoss, convert) ?? null,
    takeProfit: convertMoney(order.takeProfit, convert) ?? null,
    filledPrice: convertMoney(order.filledPrice, convert) ?? null,
  };
}

/** A position as the screen shows it. */
export function shownPosition(position: PaperPositionRecord, scale: number): PaperPositionRecord {
  return scale === 1 ? position : convertPosition(position, (price) => shownPrice(price, scale));
}

/** An order as the screen shows it. */
export function shownOrder(order: PaperOrderRecord, scale: number): PaperOrderRecord {
  return scale === 1 ? order : convertOrder(order, (price) => shownPrice(price, scale));
}

/** A position in the real prices, from what the screen shows: the trade screen's money is worked out from these. */
export function realPosition(position: PaperPositionRecord, scale: number): PaperPositionRecord {
  return scale === 1 ? position : convertPosition(position, (price) => realPrice(price, scale));
}

/** An order in the real prices, from what the screen shows. */
export function realOrder(order: PaperOrderRecord, scale: number): PaperOrderRecord {
  return scale === 1 ? order : convertOrder(order, (price) => realPrice(price, scale));
}

/**
 * The trading state as the screen shows it: every price in it multiplied by the scale. Money and quantities are as they are, so the
 * screen's own money figures still add up.
 */
export function shownState(state: ReplayState, scale: number): ReplayState {
  if (scale === 1) return state;
  const convert = (price: number) => shownPrice(price, scale);
  return {
    ...state,
    positions: state.positions.map((position) => convertPosition(position, convert)),
    orders: state.orders.map((order) => convertOrder(order, convert)),
    closed: state.closed.map((position) => convertPosition(position, convert)),
    stopFloors: Object.fromEntries(Object.entries(state.stopFloors).map(([id, floor]) => [id, moneyText(convert(Number(floor)))])),
    alerts: state.alerts.map((alert) => ({ ...alert, price: moneyText(convert(Number(alert.price))) })),
  };
}

/** Typed order amounts, back in the real prices: the prices are changed, the risk and the quantity are not. */
export function realOrderInput<T extends { limitPrice?: string; stopPrice?: string; stopLoss?: string; takeProfit?: string }>(input: T, scale: number): T {
  if (scale === 1) return input;
  return {
    ...input,
    limitPrice: realText(input.limitPrice, scale),
    stopPrice: realText(input.stopPrice, scale),
    stopLoss: realText(input.stopLoss, scale),
    takeProfit: realText(input.takeProfit, scale),
  };
}

/** Typed price amounts of a changed order or protection, back in the real prices. */
export function realLevels<T extends Partial<Record<'limitPrice' | 'stopPrice' | 'stopLoss' | 'takeProfit', string>>>(levels: T, scale: number): T {
  if (scale === 1) return levels;
  const out = { ...levels };
  for (const key of ['limitPrice', 'stopPrice', 'stopLoss', 'takeProfit'] as const) {
    if (out[key] !== undefined) out[key] = realText(out[key], scale) as T[typeof key];
  }
  return out;
}

function realText(text: string | undefined, scale: number): string | undefined {
  if (text === undefined || text.trim() === '') return text;
  const value = Number(text);
  return Number.isFinite(value) ? plainText(realPrice(value, scale)) : text;
}

/** The candles as the chart shows them: prices multiplied; volume is shares, so it stays. */
export function shownCandles(candles: readonly Candle[], scale: number): Candle[] {
  if (scale === 1) return [...candles];
  return candles.map((candle) => ({
    ...candle,
    open: shownPrice(candle.open, scale),
    high: shownPrice(candle.high, scale),
    low: shownPrice(candle.low, scale),
    close: shownPrice(candle.close, scale),
  }));
}

/**
 * A drawing's pane is its indicator's id, which the chart makes `<kind>-<n>`. A drawing's prices move with the scale when it is on the
 * price pane or on the VN-Index pane (whose values are index points, scaled alike); the other panes' values are not prices, and stay.
 */
function onPricePane(pane: string | undefined): boolean {
  return pane === undefined || pane.startsWith('vnindex-');
}

/** Drawings as the chart shows them (`shown`), or as they are stored (`real`). */
export function convertDrawings(drawings: readonly Drawing[], scale: number, direction: 'shown' | 'real'): Drawing[] {
  if (scale === 1) return [...drawings];
  const convert = direction === 'shown' ? (value: number) => shownPrice(value, scale) : (value: number) => realPrice(value, scale);
  return drawings.map((drawing) => {
    if (!onPricePane(drawing.pane)) return drawing;
    return {
      ...drawing,
      a: { ...drawing.a, price: convert(drawing.a.price) },
      b: { ...drawing.b, price: convert(drawing.b.price) },
    };
  });
}
