import { atr } from '@stocky/indicators';

interface Bar {
  high: number;
  low: number;
  close: number;
}

/**
 * The ATR trailing stop of a long position, bar by bar: the close less `multiplier` times the ATR(`period`),
 * which only ever moves up while the price stays above it, and starts again below the price at the first
 * close that goes through it. Null until the ATR has a value (its first `period` bars).
 *
 * At each bar the stop is made from what is known at that bar's close; it is the level the next bar's
 * low would have to hold above.
 */
export function atrStop(bars: readonly Bar[], period: number, multiplier: number): (number | null)[] {
  const range = atr(bars as never, period);
  const out: (number | null)[] = new Array(bars.length).fill(null);
  let stop: number | null = null;
  for (let i = 0; i < bars.length; i++) {
    const value = range[i];
    if (value === null || value === undefined) continue;
    const level = bars[i]!.close - multiplier * value;
    // Held up by the stop before it, until the close goes through it: then it starts again from the price.
    stop = stop !== null && bars[i]!.close > stop ? Math.max(stop, level) : level;
    out[i] = stop;
  }
  return out;
}
