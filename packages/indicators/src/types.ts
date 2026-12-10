/**
 * Indicator outputs are always the same length as their input and index-aligned
 * with it, using `null` for bars inside the warm-up period. That invariant is
 * what lets the chart layer zip an indicator straight onto the candle array
 * without tracking offsets — the single most common source of off-by-one bugs in
 * charting code.
 */
export type Series = readonly number[];
export type IndicatorResult = (number | null)[];

export interface OHLCV {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export function assertPeriod(period: number, name: string): void {
  if (!Number.isInteger(period) || period < 1) {
    throw new RangeError(`${name}: period must be a positive integer, got ${period}`);
  }
}

/** Pre-filled null array, the starting point for every aligned result. */
export function nulls(length: number): IndicatorResult {
  return new Array<number | null>(length).fill(null);
}
