import type { CloseReason } from '../paper-trading';

/** How a trade left: what closed it, with a stop loss that had been moved past the entry, into profit, told apart as a trailing stop. */
export type ExitKind = CloseReason | 'TRAIL_PROFIT';

/** True for a stop loss lying past the entry, on the side that locks a profit in (above it for a long, below it for a short). */
export function stopLocksProfit(side: 'LONG' | 'SHORT', entryPrice: number | string, stopLoss: number | string): boolean {
  const entry = Number(entryPrice);
  const stop = Number(stopLoss);
  return side === 'LONG' ? stop > entry : stop < entry;
}

/** The way a closed position left: its close reason, but `TRAIL_PROFIT` for a stop loss that closed it above its entry (below, for a short). Null when unknown. */
export function exitKind(position: {
  closeReason: CloseReason | null;
  side: 'LONG' | 'SHORT';
  entryPrice: string;
  exitPrice: string | null;
}): ExitKind | null {
  if (position.closeReason !== 'STOP_LOSS' || position.exitPrice === null) return position.closeReason;
  return stopLocksProfit(position.side, position.entryPrice, position.exitPrice) ? 'TRAIL_PROFIT' : 'STOP_LOSS';
}
