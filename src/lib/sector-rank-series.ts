/**
 * The sector rank of each bar of a chart, for the sector rank pane: the rank the stock had on the latest session at or before the bar's
 * end, as the sector ranks are kept (one point a session), and nothing where it has none that recent. A daily bar ends with its session;
 * a weekly or monthly bar ends with its last session, so the rank it shows is the one the week or month closed on. Pure; the points come
 * from the route `/api/sector-rank`, oldest first.
 */
import { type RankLevel, type SectorRankPoint, SECTOR_RANK_MAX_AGE_MS, pointAtOrBefore, rankOf } from '@stocky/db/pure';

/** When a bar's span ends: just before the next bar opens. The last bar is taken to span as long as the one before it. */
export function barEnd(candles: readonly { time: number }[], index: number): number {
  const time = candles[index]!.time;
  const next = candles[index + 1];
  if (next) return next.time - 1;
  const previous = candles[index - 1];
  return previous ? time + (time - previous.time) - 1 : time;
}

/**
 * The latest rank point at or before a bar's end, if it is no older than two weeks counted from the bar's start: a bar's span is part of
 * the wait, so a weekly bar's rank may be a fortnight old at its end. Null when there is none.
 */
export function pointOfBar(candles: readonly { time: number }[], points: readonly SectorRankPoint[], index: number): SectorRankPoint | null {
  const end = barEnd(candles, index);
  return pointAtOrBefore(points, end, SECTOR_RANK_MAX_AGE_MS + (end - candles[index]!.time));
}

/** The rank at each bar's end, aligned to the bars (null where there is none). Times are epoch milliseconds, as candles' are. */
export function sectorRankSeries(candles: readonly { time: number }[], points: readonly SectorRankPoint[], level: RankLevel): (number | null)[] {
  return candles.map((_, index) => rankOf(pointOfBar(candles, points, index), level));
}
