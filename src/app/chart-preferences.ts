import { sanitizePinnedTimeframes, sanitizeToolbarLayout } from '@/lib/chart-toolbars';
import { isChartSpan } from '@/lib/watchlist-chart';
import { writeSetting } from '@/local/settings';

export type ChartSpanResult = { ok: true } | { ok: false; error: string };

const FAILED = { ok: false, error: 'Not saved.' } as const;

export async function saveChartSpan(span: string): Promise<ChartSpanResult> {
  if (!isChartSpan(span)) return FAILED;
  writeSetting('chartSpan', span);
  return { ok: true };
}

/** Whether the chart toolbars are open. */
export async function saveChartToolbarsOpen(open: boolean): Promise<ChartSpanResult> {
  writeSetting('chartToolbarsOpen', open === true);
  return { ok: true };
}

/** Where the chart toolbars sit. */
export async function saveChartToolbarLayout(layout: unknown): Promise<ChartSpanResult> {
  const sanitized = sanitizeToolbarLayout(layout);
  if (!sanitized) return FAILED;
  writeSetting('chartToolbarLayout', sanitized);
  return { ok: true };
}

/** Which timeframes are pinned to the timeframe toolbar. */
export async function saveChartPinnedTimeframes(pinned: unknown): Promise<ChartSpanResult> {
  const sanitized = sanitizePinnedTimeframes(pinned);
  if (!sanitized) return FAILED;
  writeSetting('chartPinnedTimeframes', sanitized);
  return { ok: true };
}
