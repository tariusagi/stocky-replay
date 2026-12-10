import Decimal from 'decimal.js';

/**
 * Exact decimal arithmetic for money and quantities.
 *
 * Postgres `numeric` columns arrive as strings, and they must stay strings all the
 * way through. `0.1 + 0.2 !== 0.3` in binary floating point, and a crypto position
 * of 0.00000001 BTC loses meaning entirely once it round-trips through a float.
 * Every value below is a decimal string; `Number` appears only at the very last
 * step, for display.
 */

// 38 significant digits matches the numeric(38, 18) columns in the schema.
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP, toExpNeg: -40, toExpPos: 40 });

export type Money = string;

export const ZERO: Money = '0';

export function toDecimal(value: Money | number): Decimal {
  return new Decimal(value);
}

/** Normalizes to a plain (never exponential) decimal string. */
export function money(value: Decimal | Money | number): Money {
  return new Decimal(value).toFixed();
}

export function add(a: Money, b: Money): Money {
  return money(new Decimal(a).plus(b));
}

export function subtract(a: Money, b: Money): Money {
  return money(new Decimal(a).minus(b));
}

export function multiply(a: Money, b: Money): Money {
  return money(new Decimal(a).times(b));
}

/** @throws RangeError on division by zero, rather than returning Infinity. */
export function divide(a: Money, b: Money): Money {
  const divisor = new Decimal(b);
  if (divisor.isZero()) throw new RangeError('Division by zero');
  return money(new Decimal(a).div(divisor));
}

export function isZero(value: Money): boolean {
  return new Decimal(value).isZero();
}

export function isNegative(value: Money): boolean {
  return new Decimal(value).isNegative();
}

/** -1 if a < b, 0 if equal, 1 if a > b. */
export function compare(a: Money, b: Money): -1 | 0 | 1 {
  return new Decimal(a).comparedTo(b) as -1 | 0 | 1;
}

export function sum(values: readonly Money[]): Money {
  return money(values.reduce<Decimal>((acc, v) => acc.plus(v), new Decimal(0)));
}

export function negate(value: Money): Money {
  return money(new Decimal(value).negated());
}

export function abs(value: Money): Money {
  return money(new Decimal(value).abs());
}

/**
 * Percentage change from `from` to `to`, as a number for display (5.9 means
 * +5.90%). Returns 0 when the base is zero, since "infinite gain" is not a
 * useful thing to render.
 */
export function percentChange(from: Money, to: Money): number {
  const base = new Decimal(from);
  if (base.isZero()) return 0;
  return new Decimal(to).minus(base).div(base).times(100).toNumber();
}

/**
 * Converts to a float for display only. Never feed the result back into a
 * calculation — that is exactly the round-trip this module exists to prevent.
 */
export function toNumber(value: Money): number {
  return new Decimal(value).toNumber();
}

/** Rounds to a fixed number of decimal places, half-up. */
/** Rounds towards zero, e.g. for a quantity that must not exceed a budget. */
export function roundDown(value: Money, decimalPlaces: number): Money {
  return money(new Decimal(value).toDecimalPlaces(decimalPlaces, Decimal.ROUND_DOWN));
}

export function round(value: Money, decimalPlaces: number): Money {
  return new Decimal(value).toFixed(decimalPlaces, Decimal.ROUND_HALF_UP);
}

/**
 * Number of decimal places implied by a venue's tick size, so BTC renders as
 * 76500.01 and a VN equity as 76500. Falls back to 2 when the venue reports none.
 */
export function precisionFromTickSize(tickSize: Money | null): number {
  if (!tickSize) return 2;
  const decimal = new Decimal(tickSize);
  if (decimal.isZero()) return 2;
  return Math.max(0, decimal.decimalPlaces());
}
