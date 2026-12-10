import type { PaperOrderRecord, PaperPositionRecord } from '@stocky/db';
import { toNumber } from '@stocky/db/pure';
import type { ChartPriceLine } from '@/components/price-chart';

/**
 * The lines of a trade that has just closed, drawn solid and thin where they were while the notice about it is on screen: its entry (blue),
 * its stop loss (red) and its take profit (green). The levels are not draggable: there is nothing left to move.
 */
export function closedTradeLines(position: PaperPositionRecord): ChartPriceLine[] {
  const line = (field: string, price: string | null, title: string, tone: ChartPriceLine['tone']): ChartPriceLine[] =>
    price === null ? [] : [{ id: `hit:${position.id}:${field}`, price: toNumber(price), title, tone, style: 'solid' }];
  return [
    ...line('entry', position.entryPrice, 'Entry', 'primary'),
    ...line('sl', position.stopLoss, 'SL', 'down'),
    ...line('tp', position.takeProfit, 'TP', 'up'),
  ];
}

/** The stop of a stop-limit order that has just triggered, drawn solid: it has been reached. */
export function triggeredStopLine(order: PaperOrderRecord): ChartPriceLine[] {
  return order.stopPrice === null ? [] : [{ id: `hit:${order.id}:stop`, price: toNumber(order.stopPrice), title: 'Stop', tone: 'primary', style: 'solid' }];
}
