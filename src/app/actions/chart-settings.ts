import type { ActionResult } from '@/lib/action-helpers';
import { DEFAULT_CHART_SETTINGS, sanitizeChartSettings } from '@/lib/chart-settings';
import { readSetting, writeSetting } from '@/local/settings';

const KEY = 'chartSettings';

/** Keeps the chart settings in this browser. */
export async function saveChartSettingsToAccount(input: unknown): Promise<ActionResult> {
  const settings = sanitizeChartSettings(input);
  if (!settings) return { ok: false, error: 'Those chart settings are not valid.' };
  writeSetting(KEY, settings);
  return { ok: true };
}

/** Keeps how charts are drawn -- the bar style and the indicators -- leaving the interval and the switches as they were. */
export async function saveChartLook(input: { chartType?: unknown; indicators?: unknown; templates?: unknown }): Promise<ActionResult> {
  const current = sanitizeChartSettings(readSetting(KEY)) ?? DEFAULT_CHART_SETTINGS;
  const settings = sanitizeChartSettings({
    ...current,
    chartType: input.chartType ?? current.chartType,
    indicators: input.indicators ?? current.indicators,
    templates: input.templates ?? current.templates,
  });
  if (!settings) return { ok: false, error: 'Those chart settings are not valid.' };
  writeSetting(KEY, settings);
  return { ok: true };
}
