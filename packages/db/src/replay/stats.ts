/** A closed trade, as the statistics need it. */
export interface StatsTrade {
  realizedPnl: number;
  openedAt: number;
  closedAt: number;
  /** How it left (the stop loss, the take profit, by hand, liquidation) and the order that opened it (market, limit, stop, stop limit), when known. */
  exitReason?: string | null;
  orderType?: string | null;
  /** Closed by closing only part of a position: not a whole trade of its own. */
  partial?: boolean;
  /** Names the position the piece belongs to: the parts of one position closed in steps share it, and make one whole trade. */
  positionKey?: string;
}

export interface TradeStats {
  /** Whole trades: positions closed for good (the parts of one closed in steps make a single trade). */
  trades: number;
  /** Net realized P&L of the closed trades. */
  totalPnl: number;
  wins: number;
  losses: number;
  /** Share of whole trades (a position closed in steps counts once, its parts added up) with a profit, 0–1; null with none. */
  winRate: number | null;
  /** Gross profit ÷ gross loss over whole trades; Infinity with profits and no losses; null with neither. */
  profitFactor: number | null;
  /** Average P&L per trade; null with no trades. */
  expectancy: number | null;
  /** Largest fall of realized equity from a peak, in dollars and as a share of that peak. */
  maxDrawdown: number;
  maxDrawdownPercent: number;
  /** Mean time from open to close, ms; null with no trades. */
  averageHoldingMs: number | null;
  averageWin: number | null;
  averageLoss: number | null;
  largestWin: number | null;
  largestLoss: number | null;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  /** How many trades left each way, and how many were opened by each order type: for the trades that say. */
  byExit: Record<string, number>;
  byOrderType: Record<string, number>;
}

/**
 * Performance statistics over a session's closed trades. A trade is a whole position: the parts of one closed in steps (sharing a
 * `positionKey`) are added up into a single trade, which exists once its last part has closed; a position still partly open is not a trade
 * yet. A trade at exactly zero is neither a win nor a loss and breaks both streaks. The P&L total is of everything realized so far.
 *
 * Drawdown is measured on realized equity (the initial balance plus closed P&L, part by part), so floating losses on open positions are
 * not in it.
 */
export function tradeStats(closed: readonly StatsTrade[], initialBalance: number): TradeStats {
  const parts = [...closed].sort((a, b) => a.closedAt - b.closedAt || a.openedAt - b.openedAt);
  const total = parts.reduce((sum, t) => sum + t.realizedPnl, 0);
  const mean = (values: number[]) => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length);

  const groups = new Map<string, { pnl: number; openedAt: number; closedAt: number; done: boolean; exitReason?: string | null; orderType?: string | null }>();
  parts.forEach((t, index) => {
    const key = t.positionKey ?? `#${index}`;
    const group = groups.get(key) ?? { pnl: 0, openedAt: t.openedAt, closedAt: t.closedAt, done: false };
    group.pnl += t.realizedPnl;
    group.openedAt = Math.min(group.openedAt, t.openedAt);
    group.closedAt = Math.max(group.closedAt, t.closedAt);
    // How it left is how its last part left; the order that opened it is the same for every part.
    if (!t.partial) {
      group.done = true;
      group.exitReason = t.exitReason;
    }
    group.orderType = group.orderType ?? t.orderType;
    groups.set(key, group);
  });
  const trades = [...groups.values()].filter((g) => g.done).sort((a, b) => a.closedAt - b.closedAt || a.openedAt - b.openedAt);
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl < 0);
  const grossProfit = wins.reduce((sum, t) => sum + t.pnl, 0);
  const grossLoss = -losses.reduce((sum, t) => sum + t.pnl, 0);
  const wholePnl = trades.reduce((sum, t) => sum + t.pnl, 0);

  let equity = initialBalance;
  let peak = initialBalance;
  let maxDrawdown = 0;
  let maxDrawdownPercent = 0;
  for (const part of parts) {
    equity += part.realizedPnl;
    peak = Math.max(peak, equity);
    const drawdown = peak - equity;
    if (drawdown > maxDrawdown) {
      maxDrawdown = drawdown;
      maxDrawdownPercent = peak > 0 ? drawdown / peak : 0;
    }
  }
  let winStreak = 0;
  let lossStreak = 0;
  let maxConsecutiveWins = 0;
  let maxConsecutiveLosses = 0;
  for (const trade of trades) {
    winStreak = trade.pnl > 0 ? winStreak + 1 : 0;
    lossStreak = trade.pnl < 0 ? lossStreak + 1 : 0;
    maxConsecutiveWins = Math.max(maxConsecutiveWins, winStreak);
    maxConsecutiveLosses = Math.max(maxConsecutiveLosses, lossStreak);
  }

  return {
    trades: trades.length,
    totalPnl: total,
    wins: wins.length,
    losses: losses.length,
    winRate: trades.length === 0 ? null : wins.length / trades.length,
    profitFactor: grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Number.POSITIVE_INFINITY : null,
    expectancy: trades.length === 0 ? null : wholePnl / trades.length,
    maxDrawdown,
    maxDrawdownPercent,
    averageHoldingMs: mean(trades.map((t) => t.closedAt - t.openedAt)),
    averageWin: mean(wins.map((t) => t.pnl)),
    averageLoss: mean(losses.map((t) => t.pnl)),
    largestWin: wins.length === 0 ? null : Math.max(...wins.map((t) => t.pnl)),
    largestLoss: losses.length === 0 ? null : Math.min(...losses.map((t) => t.pnl)),
    maxConsecutiveWins,
    maxConsecutiveLosses,
    byExit: countBy(trades.map((t) => t.exitReason)),
    byOrderType: countBy(trades.map((t) => t.orderType)),
  };
}

/** How many times each value occurs; a trade that does not say is not counted. */
function countBy(values: ReadonlyArray<string | null | undefined>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) {
    if (value) counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}

const YEAR_MS = 365 * 86_400_000;

/**
 * The compound yearly return over the largest fall of realized equity, as in a backtest's Calmar, for a session that has replayed
 * `elapsedMs` of market time. Null when there is under a day replayed, nothing lost beyond recovery, or no return to speak of;
 * Infinity with a gain and no fall.
 */
export function calmarRatio(totalPnl: number, initialBalance: number, maxDrawdownPercent: number, elapsedMs: number): number | null {
  const cagr = replayCagr(totalPnl, initialBalance, elapsedMs);
  if (cagr === null) return null;
  if (maxDrawdownPercent > 0) return cagr / maxDrawdownPercent;
  return cagr > 0 ? Number.POSITIVE_INFINITY : null;
}

/** The compound yearly return (0.1 = 10 %) of a session that made `totalPnl` over `elapsedMs`; null under a day replayed or with the balance wiped out. */
export function replayCagr(totalPnl: number, initialBalance: number, elapsedMs: number): number | null {
  if (!(initialBalance > 0) || elapsedMs < 86_400_000) return null;
  const growth = (initialBalance + totalPnl) / initialBalance;
  if (growth <= 0) return null;
  const cagr = Math.pow(growth, YEAR_MS / elapsedMs) - 1;
  return Number.isFinite(cagr) ? cagr : null;
}

/** A span as "1y2m3d4h" (years of 365 days, months of 30, down to the hour); the units above the largest one in use are left out, and under an hour reads "0h". */
export function formatElapsed(ms: number): string {
  let hours = Math.max(0, Math.floor(ms / 3_600_000));
  const years = Math.floor(hours / (365 * 24));
  hours -= years * 365 * 24;
  const months = Math.floor(hours / (30 * 24));
  hours -= months * 30 * 24;
  const days = Math.floor(hours / 24);
  hours -= days * 24;
  const parts: Array<[number, string]> = [[years, 'y'], [months, 'm'], [days, 'd'], [hours, 'h']];
  const first = parts.findIndex(([n]) => n > 0);
  if (first === -1) return '0h';
  return parts.slice(first).map(([n, u]) => `${n}${u}`).join('');
}

/** A position as the exposure figures need it; a part closed early is a lot of its own, as the equity curve counts them. */
export interface ExposureLot {
  symbolId: string;
  quantity: number;
  entryPrice: number;
  /** The cash it locked (its cost, less what leverage covers). */
  margin: number;
  openedAt: number;
  closedAt: number | null;
  realizedPnl: number | null;
}

/**
 * The most positions held at once (the parts of one position closed in steps count as one), and the largest share of the
 * capital they tied up: the cash they locked (never more than the cash there was, as the engine refuses an order the cash
 * cannot cover) over the capital, the initial balance plus the profit realized by then; floating gains are not capital.
 */
export function exposureStats(lots: readonly ExposureLot[], initialBalance: number): { maxPositions: number; maxCapitalUse: number } {
  let maxPositions = 0;
  let maxCapitalUse = 0;
  for (const at of new Set(lots.map((l) => l.openedAt))) {
    const live = lots.filter((l) => l.openedAt <= at && (l.closedAt === null || l.closedAt > at));
    maxPositions = Math.max(maxPositions, new Set(live.map((l) => `${l.symbolId}:${l.openedAt}:${l.entryPrice}`)).size);
    const equity =
      initialBalance + lots.reduce((sum, l) => (l.closedAt !== null && l.closedAt <= at ? sum + (l.realizedPnl ?? 0) : sum), 0);
    const locked = live.reduce((sum, l) => sum + l.margin, 0);
    if (equity > 0) maxCapitalUse = Math.max(maxCapitalUse, locked / equity);
  }
  return { maxPositions, maxCapitalUse };
}

/** The deepest fall of an equity curve from its highest point (the initial balance counting as the first one), in money and as a share of that point. */
export function drawdownOf(equity: readonly number[], initialBalance: number): { maxDrawdown: number; maxDrawdownPercent: number } {
  let peak = initialBalance;
  let maxDrawdown = 0;
  let maxDrawdownPercent = 0;
  for (const value of equity) {
    peak = Math.max(peak, value);
    const fall = peak - value;
    if (fall > maxDrawdown) {
      maxDrawdown = fall;
      maxDrawdownPercent = peak > 0 ? fall / peak : 0;
    }
  }
  return { maxDrawdown, maxDrawdownPercent };
}
