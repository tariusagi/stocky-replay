/**
 * The sector rank: where a Vietnamese stock stands among the stocks of its ICB sector (level 3) and of its supersector (level 2) on a
 * session, by its O'Neil relative-strength score (`strategies/relative-strength.ts`), as a percentile from 0 to 100. Browser-safe (no
 * database client): the types and the pure function that ranks one session. The gateway works the scores out from the stored daily bars,
 * stores each session's ranks (`sector_ranks`), and the filters and strategies read them, a backtest reading the ranks of each day.
 *
 * Peers are the stocks of the same node that have a score that session, the stock itself included. A stock is ranked at a level only when
 * its node has at least MIN_SECTOR_PEERS of them that session: a node of three or four stocks says nothing about where one of them stands,
 * so the stock has no rank there. The percentile is the share of the OTHER peers its score beats, a tie counted as half (`percentRank`), so
 * the strongest of ten is 100 and the weakest 0, and a stock level with the rest of its node reads 50.
 *
 * Membership is the stock's ICB classification as it is today, for all of history, the same as the sector limit of a strategy (`sectorIs`):
 * a backtest is exposed to survivorship bias (a stock delisted since is not among the peers of the years it was traded) and to
 * re-classification bias (a stock that moved sector is ranked among its present sector for the years before the move).
 */
import { percentRank } from './valuation/stats';

/** The fewest stocks with a score that a node needs on a session for its members to be ranked there (the stock itself counted). */
export const MIN_SECTOR_PEERS = 5;

/** The levels a stock is ranked at: 3 its sector, 2 its supersector. */
export type SectorRankLevel = 2 | 3;

/**
 * A level a rank is read at: the sector (3), the supersector (2), or the whole market (`market`): the "Relative Strength" rank, the
 * stock's place among every scored Vietnamese stock on the session.
 */
export type RankLevel = SectorRankLevel | 'market';

/** The fewest stocks with a score on a session for the market-wide rank: fewer, and a percentile of them says nothing. */
export const MIN_MARKET_PEERS = 20;

/** One stock on one session: its O'Neil score (null when it has none), and its ICB codes at the ranked levels. */
export interface SectorRankInput {
  symbolId: string;
  score: number | null;
  icb: Partial<Record<SectorRankLevel, string>>;
}

/** A stock's ranks on one session: each 0 to 100 or null, and the stocks with a score that session in each node it is in. */
export interface SectorRankReading {
  rank2: number | null;
  rank3: number | null;
  /** Its place among every scored stock that session, 0 to 100; null when fewer than MIN_MARKET_PEERS are scored. Absent on a point kept before it was worked out. */
  rankMarket?: number | null;
  /** The scored stocks that session in the whole market, itself included. Absent on a point kept before the market rank was worked out. */
  peersMarket?: number;
  /** The stocks with a score that session in its supersector, itself included (0 when it has no supersector code). */
  peers2: number;
  /** The stocks with a score that session in its sector, itself included (0 when it has no sector code). */
  peers3: number;
}

/** A stock's ranks on one session, by the session's open time (as a candle's), as the table keeps them. */
export interface SectorRankPoint extends SectorRankReading {
  time: number;
}

/** A sector rank older than this is not the day's. The ranks are kept every session, so a fortnight without one is a stock with none. */
export const SECTOR_RANK_MAX_AGE_MS = 14 * 86_400_000;

/**
 * The latest point at or before `time` that is no older than `maxAgeMs`, of points sorted oldest first; null when there is none. Shared by
 * the valuation scores and the sector ranks, which both hold one point a session (or a week) for each stock.
 */
export function pointAtOrBefore<T extends { time: number }>(points: readonly T[], time: number, maxAgeMs: number): T | null {
  let lo = 0;
  let hi = points.length - 1;
  if (hi < 0 || points[0]!.time > time) return null;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (points[mid]!.time <= time) lo = mid;
    else hi = mid - 1;
  }
  return time - points[lo]!.time <= maxAgeMs ? points[lo]! : null;
}

/** The rank at a level of a reading (null when there is none, or no reading). */
export function rankOf(reading: SectorRankReading | null | undefined, level: RankLevel): number | null {
  if (!reading) return null;
  if (level === 'market') return reading.rankMarket ?? null;
  return level === 2 ? reading.rank2 : reading.rank3;
}

/** The peers at a level of a reading (0 when there is no reading). */
export function peersOf(reading: SectorRankReading | null | undefined, level: RankLevel): number {
  if (!reading) return 0;
  if (level === 'market') return reading.peersMarket ?? 0;
  return level === 2 ? reading.peers2 : reading.peers3;
}

const LEVELS: readonly SectorRankLevel[] = [2, 3];

/**
 * Every stock's ranks on one session, from the day's scores. Only the stocks given are ranked, and a stock with no score (or a score
 * that is not a number) is in no node's peers and has no rank. Returns one reading for each stock given, keyed by symbol id.
 */
/** How many of the sorted values are below `value`, or below it and equal to it (`orEqual`). */
function countBelow(sorted: readonly number[], value: number, orEqual: boolean): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]! < value || (orEqual && sorted[mid]! === value)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Each scored stock's place among every scored stock of the session, as a percentile: the share of the others its score beats, a tie
 * counted as half (as `percentRank` does), so the strongest is 100 and the weakest 0. Sorted once, so a session takes n log n.
 */
function marketRanks(scored: ReadonlyMap<string, number>): Map<string, { rank: number | null; peers: number }> {
  const sorted = [...scored.values()].sort((a, b) => a - b);
  const n = sorted.length;
  const out = new Map<string, { rank: number | null; peers: number }>();
  for (const [symbolId, score] of scored) {
    if (n < MIN_MARKET_PEERS) {
      out.set(symbolId, { rank: null, peers: n });
      continue;
    }
    const below = countBelow(sorted, score, false);
    // The stock itself is one of the equal ones, so it is left out of them: the others are n - 1.
    const equal = countBelow(sorted, score, true) - below - 1;
    out.set(symbolId, { rank: ((below + equal / 2) / (n - 1)) * 100, peers: n });
  }
  return out;
}

export function sectorRanks(day: readonly SectorRankInput[]): Map<string, SectorRankReading> {
  const scored = new Map<string, number>();
  for (const stock of day) if (stock.score !== null && Number.isFinite(stock.score)) scored.set(stock.symbolId, stock.score);
  const market = marketRanks(scored);

  // The scored stocks of each node, by level and code.
  const nodes = new Map<string, Array<{ symbolId: string; score: number }>>();
  for (const stock of day) {
    const score = scored.get(stock.symbolId);
    if (score === undefined) continue;
    for (const level of LEVELS) {
      const code = stock.icb[level];
      if (!code) continue;
      const key = `${level}:${code}`;
      const members = nodes.get(key);
      if (members) members.push({ symbolId: stock.symbolId, score });
      else nodes.set(key, [{ symbolId: stock.symbolId, score }]);
    }
  }

  const out = new Map<string, SectorRankReading>();
  for (const stock of day) {
    const reading: SectorRankReading = { rank2: null, rank3: null, peers2: 0, peers3: 0, rankMarket: market.get(stock.symbolId)?.rank ?? null, peersMarket: market.get(stock.symbolId)?.peers ?? 0 };
    for (const level of LEVELS) {
      const code = stock.icb[level];
      const members = code ? nodes.get(`${level}:${code}`) : undefined;
      if (!members) continue;
      if (level === 2) reading.peers2 = members.length;
      else reading.peers3 = members.length;
      const own = scored.get(stock.symbolId);
      if (own === undefined || members.length < MIN_SECTOR_PEERS) continue;
      // The other scored stocks of the node: the stock itself is taken out, so `percentRank` reads them alone.
      const others = members.filter((m) => m.symbolId !== stock.symbolId).map((m) => m.score);
      const rank = percentRank(own, others);
      if (level === 2) reading.rank2 = rank;
      else reading.rank3 = rank;
    }
    out.set(stock.symbolId, reading);
  }
  return out;
}
