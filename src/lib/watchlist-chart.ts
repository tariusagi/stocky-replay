import { type Candle, type Interval, isAlwaysOpen, marketOf, vietnamDay } from '@stocky/core';

/** The watchlist chart's spans, shortest first; 3 months unless the user picks another. */
export const CHART_SPANS = ['1D', '1W', '1M', '3M', '6M', '1Y', '3Y', '5Y'] as const;
export type ChartSpan = (typeof CHART_SPANS)[number];
export const DEFAULT_CHART_SPAN: ChartSpan = '3M';

/** Where the span is remembered, among the account's UI settings. */
export const CHART_SPAN_SETTING = 'watchlistChartSpan';

const DAY = 86_400_000;

/**
 * The bars each span draws, by the shape the span is asked about rather than by
 * how many bars fit: a day is read tick by tick, a week to a year day by day, and
 * a multi-year span in weeks, where a daily bar would be a hairline.
 *
 * 1D is therefore minutes -- one session from open to close for a Vietnamese
 * stock, the last 24 hours for a market that never closes -- and it is the only
 * span that asks for a finer interval than a day. `bars` asks for enough to
 * cover the span in either a round-the-clock or a sessions market: a Vietnamese
 * session is about 270 minutes, so 1D's 1,500 covers a full crypto day and is
 * then cut to the last session for a stock.
 */
export const SPAN_SPECS: Record<ChartSpan, { interval: Interval; bars: number; ms: number }> = {
  '1D': { interval: '1m', bars: 1_500, ms: DAY },
  '1W': { interval: '1d', bars: 60, ms: 7 * DAY },
  '1M': { interval: '1d', bars: 60, ms: 31 * DAY },
  '3M': { interval: '1d', bars: 120, ms: 92 * DAY },
  '6M': { interval: '1d', bars: 220, ms: 183 * DAY },
  '1Y': { interval: '1d', bars: 400, ms: 366 * DAY },
  '3Y': { interval: '1w', bars: 170, ms: 3 * 366 * DAY },
  '5Y': { interval: '1w', bars: 275, ms: 5 * 366 * DAY },
};

export function isChartSpan(value: unknown): value is ChartSpan {
  return (CHART_SPANS as readonly unknown[]).includes(value);
}

/**
 * The bars a span means, from a series that reaches further back than it.
 *
 * Every span but one is the tail of the window it names. **1D is the exception**:
 * for a market with sessions it is the last *session*, not the last twenty-four
 * hours. A rolling day looks right after the close and wrong all through the
 * session -- at the lunch break it reaches back into the previous afternoon and
 * draws a session and a half, which is not what "1 day" means to anyone. So the
 * day is cut on the exchange's own calendar, and a market that never closes,
 * having no session to cut on, keeps the plain day.
 *
 * A chart does not throw away what falls outside this: it opens on these bars and
 * keeps the rest behind them, which is what there is to zoom out into.
 */
export function barsInSpan(symbolId: string, span: ChartSpan, bars: readonly Candle[]): Candle[] {
  const spec = SPAN_SPECS[span];
  const last = bars[bars.length - 1];
  if (!last) return [];
  if (spec.interval === '1m' && !isAlwaysOpen(marketOf(symbolId))) {
    const day = vietnamDay(last.time);
    return bars.filter((bar) => vietnamDay(bar.time) === day);
  }
  return bars.filter((bar) => bar.time > last.time - spec.ms);
}

/**
 * Where a span opens, as a logical range over the bars a chart holds: the last
 * `barsInSpan` of them, never past the end.
 *
 * Kept apart from the bars themselves because the two answer different
 * questions. Which bars a span *means* is about time -- one session, a year,
 * five years. Where the chart *starts* is about the series it actually has,
 * which may reach back further (what there is to zoom out into) or not as far
 * (a stock listed last year).
 */
export function spanWindow(
  symbolId: string,
  span: ChartSpan,
  bars: readonly Candle[],
): { from: number; to: number } {
  if (bars.length === 0) return { from: 0, to: 0 };
  // At least one bar, so a span whose window came out empty still opens on
  // something rather than on nothing.
  const width = Math.max(1, barsInSpan(symbolId, span, bars).length);
  return { from: bars.length - width, to: bars.length };
}
