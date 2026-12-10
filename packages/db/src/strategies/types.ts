import type { Basket } from './baskets';
/**
 * Trading strategies as data: a list of conditions to buy on, a list to sell
 * on, and the risk rules around them. Pre-defined strategies (SEPA, …) and the
 * ones users build are the same shape, so one engine backtests and replays
 * them all. Everything runs on daily bars.
 */

import type { Market } from '@stocky/core';
import type { PatternDirection, PatternKind, PatternSettings } from '../patterns/types';
import type { PatternRuleStage } from '../patterns/rules';
import type { SectorNodeRef } from '../industries';
import type { SectorRankPoint } from '../sector-rank';

export type Comparison = 'above' | 'below';

/**
 * Which stocks are taken when more signal on a day than there are free places: `list`, the order the run was given
 * them in (the default, and what a strategy made before this had); `traded`, the most traded first (the average of the
 * last 20 days' traded value); `strength`, the strongest first (the return over 63 sessions beyond VN-Index's); `deepest`, the
 * deepest dip first (how far the close is under its highest close of the last 20 sessions): for a strategy that buys a stock after
 * it has fallen, the one that has fallen furthest.
 */
export const ENTRY_PRIORITIES = ['list', 'traded', 'strength', 'deepest'] as const;
export type EntryPriority = (typeof ENTRY_PRIORITIES)[number];

/** Sessions of traded value that `traded` averages, and of return that `strength` compares. */
export const PRIORITY_TRADED_SESSIONS = 20;
export const PRIORITY_STRENGTH_SESSIONS = 63;
/** Sessions of closes whose high `deepest` measures the dip from. */
export const PRIORITY_DIP_SESSIONS = 20;

/** How long ago a crossing was, for the rules that ask: fewer sessions than a number, or more. */
export const CROSS_SPANS = ['less', 'more'] as const;

/** VN-Index: the market a direction or a relative strength is measured against, unless a rule names another. */
export const DEFAULT_INDEX = 'HOSE:VNINDEX';

/** The two sides of an RSI divergence: a lower low (or a higher high) that RSI does not follow. */
export const DIVERGENCE_TYPES = ['bullish', 'bearish'] as const;

/** The kinds of moving average a rule can average with: simple (the default) or exponential. */
export const MOVING_AVERAGE_TYPES = ['sma', 'ema'] as const;
export type MovingAverageType = (typeof MOVING_AVERAGE_TYPES)[number];

/**
 * The average a rule uses, as a stored value says it: simple when none is stored (a rule saved before the choice was offered), null for a
 * value that is neither kind (refused, never guessed at).
 */
export function movingAverageOf(value: unknown): MovingAverageType | null {
  if (value === undefined || value === null) return 'sma';
  return value === 'sma' || value === 'ema' ? value : null;
}

/** The stored part of a rule's average: exponential is written, simple is the default and is left out. */
export function maPart(ma: MovingAverageType): { ma?: 'ema' } {
  return ma === 'ema' ? { ma } : {};
}

/** One condition, checked on a stock at a day's close. */
type ConditionSettings =
  /** Close above (or below) its N-day simple moving average. */
  | { kind: 'priceVsMa'; period: number; op: Comparison; ma?: MovingAverageType }
  /** One moving average above (or below) another. */
  | { kind: 'maVsMa'; fast: number; slow: number; op: Comparison; ma?: MovingAverageType }
  /** The fast average crossed above (or below) the slow one within the last `bars` sessions. */
  | { kind: 'maCross'; fast: number; slow: number; op: Comparison; bars: number; ma?: MovingAverageType }
  /** The close's change on the previous close, in %, above, below or between values. */
  | { kind: 'changePct'; op: 'above' | 'below' | 'between'; value: number; value2?: number }
  /** The close crossed above (or below) its N-day average within the last `bars` sessions. */
  | { kind: 'priceMaCross'; period: number; op: Comparison; bars: number; ma?: MovingAverageType }
  /** A moving average higher than it was `bars` sessions ago. */
  | { kind: 'maRising'; period: number; bars: number; ma?: MovingAverageType }
  /** A moving average lower than it was `bars` sessions ago. */
  | { kind: 'maFalling'; period: number; bars: number; ma?: MovingAverageType }
  /** Close at least `minPct`% above the lowest low of the last `bars` sessions. */
  | { kind: 'aboveLow'; bars: number; minPct: number }
  /**
   * Close within `maxPct`% of the highest high of the last `bars` sessions (today's included, so never
   * above it); with `minPct`, and at least that far below it: in a band under the high, not at it.
   */
  | { kind: 'nearHigh'; bars: number; maxPct: number; minPct?: number }
  /** Close above the highest high of the `bars` sessions before today. */
  | { kind: 'breakout'; bars: number }
  /**
   * A breakout from a volatility contraction pattern (Minervini's VCP): in the
   * `bars` sessions before today, at least `contractions` pullbacks, each
   * shallower than the one before, the last at most `maxLastPct`% deep on
   * volume below the base's average; and today a close above the last
   * pullback's high, the pivot.
   */
  | { kind: 'vcp'; bars: number; contractions: number; maxLastPct: number }
  /** Close below the lowest low of the `bars` sessions before today. */
  | { kind: 'breakdown'; bars: number }
  /** Today's volume at least `multiple` × its N-day average. */
  | { kind: 'volumeSurge'; period: number; multiple: number }
  /** The day's volume, in shares (coins for crypto), above or below a value. */
  | { kind: 'dayVolume'; op: Comparison; value: number }
  /**
   * The day's volume as a % of its average over the `period` sessions before today, above or below `avgPct`: 150 is one
   * and a half times the average. The average is of the closed sessions before the day, as `volumeSurge` reads it.
   */
  | { kind: 'volumeVsAvg'; period: number; op: Comparison; avgPct: number }
  /** RSI above (or below) a value. */
  | { kind: 'rsi'; period: number; op: Comparison; value: number }
  /** RSI crossed above (or below) `value` within the last `bars` sessions. */
  | { kind: 'rsiCross'; period: number; op: Comparison; value: number; bars: number }
  /**
   * RSI diverging from the price within the last `bars` sessions, out of its extreme
   * zone: bullish (a lower low while RSI makes a higher low, the first at or under
   * `level`, oversold) or bearish (a higher high on a lower RSI high, the first at or
   * over `level`, overbought). One signal, on the bar that confirms the latest swing,
   * decided by the same reading as the filter rule of the same name.
   */
  | { kind: 'rsiDivergence'; period: number; bars: number; type: (typeof DIVERGENCE_TYPES)[number]; level: number }
  /**
   * The market's direction: an index (VN-Index unless `index` names another symbol, e.g. BTC) above (or below) its
   * N-day simple moving average.
   */
  | { kind: 'indexVsMa'; period: number; op: Comparison; index?: string; ma?: MovingAverageType }
  /**
   * VN-Index crossed above (or below) its N-day average, and the crossing was fewer (`span` 'less') or more ('more') than
   * `bars` sessions ago. Today's close on that side, with the crossing session counted as 0 sessions ago: crossed today
   * is less than 1 session ago, and crossed exactly `bars` sessions ago is neither less nor more. A fresh market signal,
   * or a late one: "the market's uptrend is young" is above, less than 5.
   */
  | { kind: 'indexMaCross'; period: number; op: Comparison; span: (typeof CROSS_SPANS)[number]; bars: number; ma?: MovingAverageType }
  /**
   * VN-Index crossed above (or below) its N-day average at least `minBars` sessions ago, and is still on that side. Counted like
   * `indexMaCross`: the crossing session is 0 sessions ago, so with 0 the rule holds from the crossing session on. For a trend
   * that has lasted, or, with `indexMaCross`'s "less than", a crossing between two ages.
   */
  | { kind: 'indexMaCrossAtLeast'; period: number; op: Comparison; minBars: number; ma?: MovingAverageType }
  /**
   * The market's drawdown: an index (VN-Index unless `index` names another symbol) closed at least `minPct`% under its highest close of
   * the last `bars` sessions, today's included. A selloff, not a trend: "VN-Index 4% under its 10-day high" reads a market that has just
   * fallen fast, which an average (a slow line a falling market takes a while to cross) does not.
   */
  | { kind: 'indexDrawdown'; bars: number; minPct: number; index?: string }
  /** Return over `bars` sessions beating the index's (VN-Index's unless `index` names another) by at least `minExcessPct` points. */
  | { kind: 'relativeStrength'; bars: number; minExcessPct: number; index?: string }
  /**
   * The symbol trades on one of these markets. The way a strategy is limited to the markets it was made for:
   * it never buys a symbol outside them, and a run that includes one is refused.
   */
  | { kind: 'marketIs'; markets: Market[]; baskets?: Basket[] }
  /**
   * The symbol belongs to ANY of these ICB sectors (a node at any level; a stock is in a node when its code at the node's level
   * equals the node's code, so a supersector holds every sector under it). A strategy's limit to the industries it was made for:
   * it never buys a stock outside them. Judged on the stock's CURRENT classification for the whole run, history included, so a
   * backtest is exposed to survivorship and re-classification bias. A stock whose classification is not known is in no sector.
   */
  | { kind: 'sectorIs'; sectors: SectorNodeRef[] }
  /**
   * The average traded value (close times volume) over the last `period` sessions, today's included, at least `minValue`
   * billion dong: a floor on how liquid the stock is, which says whether a position of the strategy's size can be bought
   * and sold without moving it. A strategy's rule only: a filter has the same in its average volume rules.
   */
  | { kind: 'liquidity'; period: number; minValue: number }
  /** Latest reported quarter's net profit up at least `minPct`% on a year earlier. */
  | { kind: 'profitGrowth'; minPct: number }
  /** Latest reported quarter's revenue up at least `minPct`% on a year earlier. */
  | { kind: 'revenueGrowth'; minPct: number }
  /**
   * The valuation score (0 the cheapest of the stock's industry peers, 100 the dearest) above or below `value`, or between `value`
   * and `value2`. The score as it stood on the day, which a backtest reads from the scores kept for each day.
   */
  | { kind: 'valuation'; op: Comparison | 'between'; value: number; value2?: number }
  /**
   * The stock's sector rank on the day, at its ICB sector (`level` 3) or its supersector (`level` 2): its O'Neil relative-strength
   * percentile among the stocks of that node (0 the weakest, 100 the strongest), above or below `value`, or between `value` and `value2`.
   * A node with fewer than five stocks with a score that day ranks no stock in it, and such a day is not met. Judged on the stock's
   * CURRENT classification for the whole history, so a backtest is exposed to survivorship and re-classification bias (see `sector-rank.ts`).
   */
  /**
   * A stock's rank, 0 to 100: its place among its sector (3), its supersector (2), or every scored stock (`market`, the "Relative Strength" rank).
   */
  | { kind: 'sectorRank'; level: 2 | 3 | 'market'; op: Comparison | 'between'; value: number; value2?: number }
  /**
   * The last swing high (or low) against the one before it: `higher` or
   * `lower` by more than `tolerancePct`, or `similar` (within it). A swing
   * high tops the `strength` bars either side of it.
   */
  | { kind: 'swingCompare'; swing: 'high' | 'low'; compare: 'higher' | 'lower' | 'similar'; tolerancePct: number; strength: number }
  /** The last swing high (or low) formed within the last `bars` sessions. */
  | { kind: 'swingRecent'; swing: 'high' | 'low'; bars: number; strength: number }
  /**
   * The close is between `minPct` and `maxPct` percent below (or above) the
   * last (or the previous) swing high (or low).
   */
  | { kind: 'priceVsSwing'; swing: 'high' | 'low'; which: 'last' | 'previous'; side: 'below' | 'above'; minPct: number; maxPct: number; strength: number }
  /** The range between the last swing high and low, above (or below) `pct`% of the range before it: widening, or narrowing. */
  | { kind: 'swingRange'; op: Comparison; pct: number; strength: number }
  /** The last `swings` swing highs and lows each higher than the one before (`up`), or each lower (`down`). */
  | { kind: 'swingTrend'; trend: 'up' | 'down'; swings: number; strength: number }
  /**
   * The close within `withinPct`% of a horizontal level: a group of at least
   * `touches` swing highs and lows within `tolerancePct`% of each other, in
   * the last `bars` sessions; a `resistance` level is over the close, a `support` one under it.
   */
  | { kind: 'nearLevel'; levels: 'any' | 'resistance' | 'support'; touches: number; tolerancePct: number; bars: number; withinPct: number; strength: number }
  /** The close crossed a level (as it stood `since` sessions ago) `above` it, or `below`, since then. */
  | { kind: 'brokeLevel'; breaks: 'above' | 'below'; touches: number; tolerancePct: number; bars: number; since: number; strength: number }
  /**
   * A chart formation, read by the chart's own detector (`patterns/detect.ts`, which follows the author's MT5 pattern bot):
   * `pattern` one of the seven the chart draws, with the settings the reader tunes on the chart, and what is asked of it:
   *
   *  - `stage: 'break'`: the day the price broke out of — or fell out of — the formation, `direction` the way it leaves it:
   *    up through the level above (plus the bot's 10% of the height), down through the one below. The pairs the two make
   *    are the named rules: a break out of a rectangle or a fall out of one, a break out of an ascending triangle, a fall
   *    out of a descending triangle, a fall out of a head and shoulders, a break out of an inverted one, and the two
   *    doubles. A break is an event on one bar, which is what makes it an entry rather than a reason to keep buying while
   *    the price stays outside.
   *  - `stage: 'forming'`: the formation is recognised and its break has not come, nor its order's time run out: a state,
   *    true on every bar the chart draws it as forming. `direction` plays no part in it.
   *
   * One reading with the chart and with a real-time filter's rule of the same name (`patterns/rules.ts`): this condition
   * reads no geometry of its own, so the rectangle a strategy buys on is the rectangle the chart draws and the filter fires
   * on. Only the bars up to the day are handed to it, as every condition is judged, so a backtest cannot see a break
   * before the day it happened.
   */
  | { kind: 'chartPattern'; pattern: PatternKind; direction: PatternDirection; stage: PatternRuleStage; settings: PatternSettings }
  /** O'Neil's relative-strength score (percent, see `relative-strength.ts`) above (or below) a value. */
  | { kind: 'oneilRs'; op: Comparison; value: number }
  /** The stock's return over `period` sessions less VN-Index's, in percentage points, above (or below) a value. */
  | { kind: 'vnindexRs'; period: number; op: Comparison; value: number }
  /**
   * A rule written in the AI Builder's language (`dsl/`): `expr` is its full text, with every name expanded, as it was compiled. It
   * holds on a day whose value is yes; the day's values are read from the bars up to and including it, as the other conditions are.
   */
  | { kind: 'dsl'; expr: string };

/**
 * A condition's settings, and whether the editor has it switched on.
 *
 * `enabled: false` keeps the condition in the strategy's list -- so it can be turned back
 * on without being typed in again -- while a run reads past it as though it were not
 * there. Absent means on, so rules saved before the switch was offered are unchanged.
 */
export type Condition = ConditionSettings & { enabled?: boolean };

/**
 * The conditions a run reads: those not switched off. Everywhere a list of conditions is
 * used -- entry, exit, the chart's indicators, the wording -- this is what to read, so a
 * switched-off condition changes nothing but what the editor shows.
 */
export function activeConditions<T extends { enabled?: boolean }>(conditions: readonly T[]): T[] {
  return conditions.filter((condition) => condition.enabled !== false);
}

export type ConditionKind = Condition['kind'];

export interface StrategyRules {
  /** Every one must hold at a close to buy at the next open. */
  entry: Condition[];
  /** Any one holding at a close sells at the next open. */
  exit: Condition[];
  /**
   * Selling short, used only when a run allows it: every entry condition
   * holding at a close sells short at the next open; any exit condition
   * holding buys it back. The risk rules apply mirrored (a stop above the
   * entry, a target below). Null for a strategy that only buys.
   */
  short: { entry: Condition[]; exit: Condition[] } | null;
  /** Sell if the price falls this % below the entry (e.g. 7); unused while `stopAtr` is set. */
  stopLossPct: number;
  /**
   * Stop this many N below the entry instead, N being the 20-day average true
   * range (Wilder's): a stop, and so a position size, that follows how much
   * the stock moves. Null for the % stop.
   */
  stopAtr: number | null;
  /**
   * Adding to a winner, as the Turtles did: another unit each time the price
   * rises `everyAtr` N above the last one bought, up to `maxUnits` in all,
   * every unit's stop moved up to the newest's. Null for one buy a stock.
   *
   * `sizeFactor` is each unit's size as a share of the one before it: 1 (the default, and when absent) makes every
   * unit as big as the first; 0.7 makes them 100%, 70%, 49%, 34%: smaller as the price gets further from where the
   * trade began.
   */
  pyramid: {
    everyAtr: number;
    maxUnits: number;
    sizeFactor?: number;
    /**
     * The spacing of the first unit added, in N, when it is wider than `everyAtr` for the ones after it: the first add
     * comes while a breakout is still proving itself, so it asks for more. Absent is `everyAtr`.
     */
    firstEveryAtr?: number;
    /** No unit is added before the first has settled (T+2 for a Vietnamese stock): until then it cannot be sold, so an add only doubles the exposure. */
    waitSettle?: boolean;
  } | null;
  /** Sell if the price rises this % above the entry; null for none. */
  takeProfitPct: number | null;
  /** Once in profit, sell if the price falls this % from its highest close; null for none. */
  trailingStopPct: number | null;
  /**
   * Once in profit, sell if the price falls this many N (the 20-day average true range now) below its highest close; null or
   * absent for none. Together with `trailingStopPct`, whichever stop is higher.
   */
  trailingAtr?: number | null;
  /**
   * Sell `fraction` of a position (each unit on its own) when the price reaches `atR` times what that unit risked
   * (entry less its initial stop) above its entry, once; the rest rides on. Null or absent for none.
   */
  partialProfit?: { atR: number; fraction: number } | null;
  /**
   * At most `max` stocks held of one ICB industry (`level` 2, the supersector, or 3, the sector): a signal in an industry
   * that is full waits for a place. A stock whose industry is not known is never held back. Absent for no limit.
   */
  sectorLimit?: { max: number; level: 2 | 3 } | null;
  /**
   * Equity put at risk per trade is `riskPct` while VN-Index closes above its `period`-day average and `riskPct` here when it
   * is under it (as of the bar before the entry): a smaller risk in a weak market. Absent for the same risk always.
   */
  regimeRisk?: { period: number; riskPct: number } | null;
  /**
   * A new position is bought only if the day's volume (or a cap on shares) lets it be at least this % of the size the rules
   * want (by risk, by the cap on a stock's holding and by the cash): a buy that the volume would cut to a sliver is not made,
   * and the place stays free for a stock that can be bought. Units added to a holding are not held to it. Absent or null for
   * none: every buy is made at whatever size the volume allows.
   */
  minFillPct?: number | null;
  /** Equity put at risk per trade, to the stop loss (e.g. 1.25 for 1.25%). */
  riskPct: number;
  /** A stock's holding (every unit of it) is at most this % of equity. */
  maxPositionPct: number;
  /** At most this many stocks held at once. */
  maxPositions: number;
  /**
   * Which of the stocks that signal on a day fill the free places, when there are more than places: the order of the
   * run's list when absent or `list`. The list's order is up to whoever set the run up, and over hundreds of stocks,
   * most of them thin, it decides how much of what the strategy finds can be traded at all.
   */
  entryPriority?: EntryPriority;
}

export interface StrategyDefinition {
  /** `sepa` for a pre-defined one; a UUID for a user's own. */
  id: string;
  name: string;
  /** A built-in strategy: the code's own (copied into the administrators' built-in list on first use), or a user's own when false. */
  builtIn: boolean;
  rules: StrategyRules;
}

/** A daily bar, prices in dong. */
export interface StrategyBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** A quarter's results as a backtest may know them: only from when they were published. */
export interface FundamentalPoint {
  /** When the report was out (quarter end + 45 days, Vietnam's deadline for consolidated reports). */
  availableAt: number;
  profitYoY: number | null;
  revenueYoY: number | null;
}

/** A stock's valuation score on a day (a session's open time): 0 the cheapest of its industry peers, 100 the dearest. */
export interface ValuationPoint {
  time: number;
  score: number;
}

export interface SymbolSeries {
  symbolId: string;
  /** Oldest first, with enough history before the start to warm the indicators up. */
  bars: StrategyBar[];
  /** Oldest first. */
  fundamentals: FundamentalPoint[];
  /** Its valuation score on the days it was worked out, oldest first; absent when the rules do not read it. */
  valuations?: ValuationPoint[];
  /** Its ICB industry codes, for a strategy's limit on one industry; absent when not known. */
  icb?: { 1?: string; 2?: string; 3?: string; 4?: string };
  /** The baskets (VN30, DOW30 and the rest) it is a member of, for a Market-is condition that names one; absent when none is known. */
  baskets?: Basket[];
  /** Its sector ranks on the days they were worked out, oldest first; absent when the rules do not read them. */
  sectorRanks?: SectorRankPoint[];
}

export interface StrategyMarket {
  symbols: SymbolSeries[];
  /** VN-Index's daily bars, for relative strength and the market's direction. */
  index: StrategyBar[];
  /** Other indexes' daily bars by symbol id, for the rules that name one (`index` on a rule). */
  indexes?: Record<string, StrategyBar[]>;
}
