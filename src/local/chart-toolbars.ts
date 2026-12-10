import type { Interval } from '@stocky/core';
import { type ToolbarLayout, sanitizePinnedTimeframes, sanitizeToolbarLayout } from '@/lib/chart-toolbars';
import { readSetting } from './settings';

/** The chart's toolbars as this browser keeps them; a field is absent when it was never set. */
export interface ChartToolbars {
  open?: boolean;
  layout?: ToolbarLayout;
  pinned?: Interval[];
}

export function loadChartToolbars(): ChartToolbars {
  const open = readSetting<unknown>('chartToolbarsOpen');
  return {
    open: typeof open === 'boolean' ? open : undefined,
    layout: sanitizeToolbarLayout(readSetting<unknown>('chartToolbarLayout')) ?? undefined,
    pinned: sanitizePinnedTimeframes(readSetting<unknown>('chartPinnedTimeframes')) ?? undefined,
  };
}
