import type { ChartPriceLine } from '@/components/price-chart';

/** Alert lines' owners are `alert:<id>`, which a drag on the chart reports. */
const OWNER = 'alert:';

/**
 * Waiting alerts as chart lines: dashed, and draggable straight away (without
 * selecting them first) to move the alert. With `removeLabel`, a right click or
 * a press and hold on a line offers to remove its alert.
 */
export function alertLines(alerts: ReadonlyArray<{ id: string; price: number }>, title: string, removeLabel?: string, tone: ChartPriceLine['tone'] = 'primary'): ChartPriceLine[] {
  return alerts.map((alert) => ({
    id: `alert-${alert.id}`,
    price: alert.price,
    title,
    tone,
    style: 'largeDashed',
    ownerId: `${OWNER}${alert.id}`,
    draggable: true,
    alwaysDraggable: true,
    removeLabel,
  }));
}

/** The alert a chart line stands for, or null for any other line. */
export function alertOfLine(line: Pick<ChartPriceLine, 'ownerId'>): string | null {
  return line.ownerId?.startsWith(OWNER) ? line.ownerId.slice(OWNER.length) : null;
}
