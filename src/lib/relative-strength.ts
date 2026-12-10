import type { Candle, Interval } from '@stocky/core';
import { barsFor as sharedBarsFor, oneilScoreAt, oneilWindowsFor, sessionsPerBar, vnindexScoreAt } from '@stocky/db/pure';

/**
 * Two measures of how a stock has done against the market, both in percent and both read only from sessions already past, so a
 * reading on a day is what it was on that day. The formulas are the shared ones (`packages/db/src/strategies/relative-strength.ts`), the
 * same the filters and the strategies read: this file only lines them up with the chart's bars.
 *
 * O'Neil's relative strength, as the raw score the rating ranks: the return over the last 63, 126, 189 and 252 sessions, the most
 * recent quarter weighted 40% and each of the three before it 20%. (O'Neil's own rating ranks this against every stock, 1 to 99; a
 * single chart cannot rank, so this is the score before the ranking.)
 *
 * VN-Index relative strength: the stock's return over the last `period` sessions less VN-Index's over the same sessions, so +10 means
 * the stock rose ten points more than the index.
 */

/**
 * How many of a chart's bars a window of `sessions` sessions is: one for a daily chart, five for a weekly one and about twenty-one for a
 * monthly one (`sessionsPerBar`). Intraday keeps its windows in bars.
 */
export function barsFor(sessions: number, interval: Interval): number {
  return sharedBarsFor(sessions, sessionsPerBar(interval));
}

/** The score over closes (oldest first), in percent; null until the longest window has a bar behind it. */
export function oneilRelativeStrength(closes: readonly number[], interval: Interval = '1d'): (number | null)[] {
  const windows = oneilWindowsFor(sessionsPerBar(interval));
  return closes.map((_, i) => oneilScoreAt(closes, i, windows));
}

/**
 * VN-Index's close on each of the stock's bars: the last close on or before that bar's time, as the index's bars come in. Null where the
 * index has no bar that early. `candles` and `indexCandles` are both oldest first.
 */
export function alignedIndexCloses(candles: readonly Candle[], indexCandles: readonly Candle[]): (number | null)[] {
  const out: (number | null)[] = [];
  let at = -1;
  for (const candle of candles) {
    while (at + 1 < indexCandles.length && indexCandles[at + 1]!.time <= candle.time) at++;
    out.push(at >= 0 ? indexCandles[at]!.close : null);
  }
  return out;
}

/** The stock's return over `period` sessions less VN-Index's, in percent points; null until both have a bar that far back. */
export function vnindexRelativeStrength(closes: readonly number[], index: readonly (number | null)[], period: number): (number | null)[] {
  return closes.map((_, i) => vnindexScoreAt(closes, index, i, period));
}
