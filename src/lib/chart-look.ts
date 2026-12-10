import type { ChartSettings, ChartType } from './chart-settings';
import { type ChartTemplates, emptyTemplates, newIndicatorSetting, withDrawingTemplate, withIndicatorTemplate } from './chart-templates';
import type { DrawingKind, DrawingStyle } from './drawings';
import type { TimeframeGroup } from './visibility';
import { type IndicatorInstance, type IndicatorKind, type IndicatorStyle, MAX_INDICATORS, countAddable, defaultParams, withVolume } from './indicators';

/**
 * How a chart is drawn: its bar style and the indicators on it.
 *
 * One value for every chart, the full one and the quick one alike, because it is
 * a habit rather than a property of a screen: somebody who reads Bollinger bands
 * on candles reads them that way in a hover panel too, and setting it there is
 * how they expect to set it everywhere.
 *
 * Deliberately without the interval: a quick chart's timeframe is its span's
 * business (a day is minutes, a year is days), so there is nothing for a hover
 * panel to choose there and nothing for it to write back over the chart above it.
 */
export interface ChartLook {
  chartType: ChartType;
  indicators: IndicatorInstance[];
  /** What the reader's adjustments left behind: what a new indicator or drawing starts from. Absent means none yet. */
  templates?: ChartTemplates;
}

export interface ChartLookStore {
  get(): ChartLook;
  /** Calls `listener` after every change; returns the function that stops it. */
  subscribe(listener: () => void): () => void;
  setChartType(next: ChartType): void;
  addIndicator(kind: IndicatorKind): void;
  /** New parameters and a new line style (or none, for the defaults) for one indicator: what the settings dialog applies. */
  updateIndicator(id: string, params: Record<string, number>, style: IndicatorStyle | undefined, visible?: TimeframeGroup[]): void;
  removeIndicator(id: string): void;
  /** Shown or hidden, keeping it on the list: the same control the full chart has. */
  toggleIndicator(id: string): void;
  /** Remembers an indicator's look as its kind's template, without changing any indicator on the chart. */
  rememberIndicator(kind: IndicatorKind, params: Record<string, number>, style: IndicatorStyle | undefined): void;
  /** Remembers a drawing's look as its kind's template. */
  rememberDrawing(kind: DrawingKind, style: DrawingStyle | undefined): void;
}

/**
 * Not React, so it can be tested without a browser: the provider in
 * `chart-look-context.tsx` makes one per page load and every quick chart reads
 * from it.
 *
 * `save` is told each change once it has been made on screen. Its failure, or a
 * user who is signed out, never undoes the change the reader just made.
 */
export function createChartLookStore(initial: ChartLook, save: (look: ChartLook) => unknown): ChartLookStore {
  let current: ChartLook = { ...initial, templates: initial.templates ?? emptyTemplates() };
  const templatesNow = (): ChartTemplates => current.templates ?? emptyTemplates();
  let ids = 0;
  const listeners = new Set<() => void>();

  const commit = (next: ChartLook): void => {
    current = next;
    for (const listener of [...listeners]) listener();
    try {
      void Promise.resolve(save(next)).catch(() => undefined);
    } catch {
      // A save that throws is no more reason to undo the change than one that rejects.
    }
  };

  return {
    get: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setChartType(next) {
      if (next === current.chartType) return;
      commit({ ...current, chartType: next });
    },
    addIndicator(kind) {
      if (countAddable(current.indicators) >= MAX_INDICATORS) return;
      ids += 1;
      // An id of its own per instance, so the same indicator twice is two chips
      // and removing one leaves the other: the saved settings allow it.
      // It starts from the reader's template for its kind, else the defaults; a line keeps a colour no other line has.
      const setting = newIndicatorSetting(kind, templatesNow(), current.indicators);
      commit({ ...current, indicators: [...current.indicators, { id: `${kind}-${ids}`, ...setting }] });
    },
    updateIndicator(id, params, style, visible) {
      const target = current.indicators.find((indicator) => indicator.id === id);
      if (!target) return;
      // The adjustment is what the next indicator of its kind starts with, too.
      commit({
        ...current,
        templates: withIndicatorTemplate(templatesNow(), target.kind, params, style),
        indicators: current.indicators.map((indicator) => {
          if (indicator.id !== id) return indicator;
          const { style: _old, visible: _oldVisible, ...rest } = indicator;
          return { ...rest, params, ...(style ? { style } : {}), ...(visible ? { visible } : {}) };
        }),
      });
    },
    rememberIndicator(kind, params, style) {
      commit({ ...current, templates: withIndicatorTemplate(templatesNow(), kind, params, style) });
    },
    rememberDrawing(kind, style) {
      commit({ ...current, templates: withDrawingTemplate(templatesNow(), kind, style) });
    },
    removeIndicator(id) {
      if (!current.indicators.some((indicator) => indicator.id === id)) return;
      commit({ ...current, indicators: current.indicators.filter((indicator) => indicator.id !== id) });
    },
    toggleIndicator(id) {
      commit({
        ...current,
        indicators: current.indicators.map((indicator) => {
          if (indicator.id !== id) return indicator;
          // Shown again by dropping the flag rather than setting it false, which
          // is how the saved form says "shown" and keeps the settings small.
          const { hidden, ...shown } = indicator;
          return hidden ? shown : { ...indicator, hidden: true };
        }),
      });
    },
  };
}

/**
 * A saved indicator list as instances, giving each a stable id.
 *
 * Ids are derived from the position, so the same saved settings produce the same
 * ids on every render and React does not remount a chip under the pointer.
 */
export function toInstances(settings: readonly Omit<IndicatorInstance, 'id'>[]): IndicatorInstance[] {
  return settings.map((setting, index) => ({ id: `saved-${index}`, ...setting }));
}

/** The settings form: what the account or the cookie holds, without the ids. */
export function toSettings(look: ChartLook): Omit<IndicatorInstance, 'id'>[] {
  return look.indicators.map(({ id: _id, kind, params, hidden, style, above, visible }) => ({
    kind,
    params,
    ...(style ? { style } : {}),
    ...(hidden ? { hidden } : {}),
    ...(above ? { above } : {}),
    ...(visible ? { visible } : {}),
  }));
}

/**
 * The settings a page has rendered with, as a store's starting value.
 *
 * Here rather than beside the provider, which is a client module: a server
 * component may import a value from one only as a reference to the browser, and
 * calling it while rendering the page throws. This is plain data shaping, so it
 * belongs with the rest of it.
 */
export function initialChartLook(settings: Pick<ChartSettings, 'chartType' | 'indicators'> & { templates?: ChartTemplates }): ChartLook {
  // Every chart has a volume, which an account that saved its indicators before there was one does not list yet.
  const indicators = withVolume(settings.indicators, () => ({ kind: 'volume', params: defaultParams('volume') }));
  return { chartType: settings.chartType, indicators: toInstances(indicators), templates: settings.templates ?? emptyTemplates() };
}
