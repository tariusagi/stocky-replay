import { type Interval, alignToInterval, intervalToMs } from '@stocky/core';
import { type EquityLot, buildEquityCurve, drawdownOf, money, openingCost, toNumber } from '@stocky/db/pure';
import type { TradingCosts } from '@stocky/db/pure';
import { replayRepository } from '@/local/repository';

/** The finest of these (never finer than the session's bars) that keeps the curve within `MAX_POINTS`. */
const CANDIDATES: Interval[] = ['1h', '4h', '1d'];
const MAX_POINTS = 4_000;

export interface FloatingDrawdown {
  maxDrawdown: number;
  maxDrawdownPercent: number;
}

/**
 * The deepest fall of a replay session's equity with its open positions marked at the market, from its start to the replay clock: the
 * drawdown the closed trades alone do not show. Worked out on the equity curve at the finest bars that keep it to a few thousand points;
 * only bars that had closed by the clock are used, so nothing from the future is read.
 */
export async function floatingDrawdown(input: {
  symbolId: string;
  initialBalance: number;
  startTime: number;
  cursor: number;
  baseInterval: Interval;
  costs: TradingCosts;
  lots: readonly EquityLot[];
}): Promise<FloatingDrawdown> {
  const { symbolId, initialBalance, startTime, cursor, lots } = input;
  const floor = intervalToMs(input.baseInterval);
  const usable = CANDIDATES.filter((interval) => intervalToMs(interval) >= floor);
  const interval = usable.find((i) => (cursor - startTime) / intervalToMs(i) <= MAX_POINTS) ?? usable.at(-1) ?? '1d';
  const closedBars = async (iv: Interval) => ({
    step: intervalToMs(iv),
    bars: (await replayRepository.bars(symbolId, iv, alignToInterval(startTime, iv), cursor)).filter((bar) => bar.time + intervalToMs(iv) <= cursor),
  });
  // Daily bars when the finer ones are not stored for this market.
  let { bars, step } = await closedBars(interval);
  if (bars.length === 0 && interval !== '1d') ({ bars, step } = await closedBars('1d'));
  if (bars.length === 0) return { maxDrawdown: 0, maxDrawdownPercent: 0 };
  const times = bars.map((bar) => bar.time);
  const withFees = lots.map((lot) => ({
    ...lot,
    fees: toNumber(openingCost(input.costs, lot.side, money(String(lot.quantity)), money(String(lot.entryPrice)))),
  }));
  const curve = buildEquityCurve({
    initialBalance,
    times,
    intervalMs: step,
    now: cursor,
    lots: withFees,
    closes: new Map([[symbolId, new Map(bars.map((bar) => [bar.time, bar.close]))]]),
  });
  return drawdownOf(curve.total, initialBalance);
}
