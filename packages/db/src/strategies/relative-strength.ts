/**
 * O'Neil's relative-strength weighting, shared by the rule language (`dsl/`, its `oneil_rs()`) and the chart's O'Neil RS pane. The score
 * is in percent: the return over each window, weighted, less one, times a hundred.
 */

/** The windows, in sessions, with their weights. The latest quarter counts for 40%, each earlier one for 20%. */
export const ONEIL_WINDOWS: ReadonlyArray<readonly [number, number]> = [
  [63, 0.4],
  [126, 0.2],
  [189, 0.2],
  [252, 0.2],
];

/**
 * How many sessions one bar of a chart holds, for the windows counted in sessions: a week is five, a month about twenty-one. Intraday
 * and daily keep one bar a session (intraday's windows stay in bars, as they always have).
 */
export function sessionsPerBar(interval: string): number {
  return interval === '1w' ? 5 : interval === '1M' ? 21 : 1;
}

/** A window of sessions as the bars of a chart, at least one: 252 sessions are 50 weekly bars, 126 are 6 monthly ones. */
export function barsFor(sessions: number, perBar: number): number {
  return Math.max(1, Math.round(sessions / perBar));
}

/** The O'Neil windows in the bars of a chart that holds `perBar` sessions a bar (`barsFor`), with the same weights. */
export function oneilWindowsFor(perBar: number): ReadonlyArray<readonly [number, number]> {
  return ONEIL_WINDOWS.map(([sessions, weight]) => [barsFor(sessions, perBar), weight] as const);
}

/**
 * O'Neil's raw score on the bar at `i`, in percent: each window's return from the bar `sessions` back to it, weighted, less one, times a
 * hundred. Null while the longest window has no bar behind it, or when a bar it reads is not a price (zero or less). The one place the
 * formula is: the rule language's `oneil_rs()`, the sector and market ranks, and the chart's O'Neil RS pane (with its own windows).
 */
export function oneilScoreAt(
  close: ArrayLike<number>,
  i: number,
  windows: ReadonlyArray<readonly [number, number]> = ONEIL_WINDOWS,
): number | null {
  const longest = Math.max(...windows.map(([bars]) => bars));
  if (i < longest) return null;
  let weighted = 0;
  for (const [bars, weight] of windows) {
    const past = close[i - bars]!;
    if (!(past > 0)) return null;
    weighted += weight * (close[i]! / past);
  }
  return (weighted - 1) * 100;
}

/**
 * VN-Index relative strength on the bar at `i`, in percentage points: the stock's return over `period` bars less the index's over the same
 * bars. Null until both have a bar that far back, or where the index has no value (a missing or non-price one).
 */
export function vnindexScoreAt(close: ArrayLike<number>, index: ArrayLike<number | null | undefined>, i: number, period: number): number | null {
  if (i < period) return null;
  const stockNow = close[i];
  const stockPast = close[i - period];
  const indexNow = index[i];
  const indexPast = index[i - period];
  if (!(stockNow !== undefined && stockPast !== undefined && stockPast > 0)) return null;
  if (indexNow == null || indexPast == null || !(indexNow > 0) || !(indexPast > 0)) return null;
  return (stockNow / stockPast - indexNow / indexPast) * 100;
}

/** A plain number as the rule language reads it: no exponent, at most six decimals. */
function numberText(value: number): string {
  if (value < 0) return `(0 - ${numberText(-value)})`;
  return Number.isInteger(value) ? String(value) : value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * A relative-strength condition as a rule-language expression: `oneil_rs() > 10`, or `vnindex_rs(126) < -5`. It is evaluated by the
 * same code as the AI Builder's own rules.
 */
export function relativeStrengthExpr(condition: { kind: 'oneilRs'; op: 'above' | 'below'; value: number } | { kind: 'vnindexRs'; period: number; op: 'above' | 'below'; value: number }): string {
  const measure = condition.kind === 'oneilRs' ? 'oneil_rs()' : `vnindex_rs(${condition.period})`;
  return `${measure} ${condition.op === 'above' ? '>' : '<'} ${numberText(condition.value)}`;
}
