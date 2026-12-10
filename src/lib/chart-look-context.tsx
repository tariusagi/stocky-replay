'use client';

import { createContext, useContext, useState, useSyncExternalStore } from 'react';
import { saveChartLook } from '@/app/actions/chart-settings';
import {
  CHART_SETTINGS_COOKIE,
  type ChartSettings,
  parseChartSettings,
  saveChartSettingsCookie,
} from './chart-settings';
import { type ChartLook, type ChartLookStore, createChartLookStore, toSettings } from './chart-look';
import { type ChartTemplates, emptyTemplates } from './chart-templates';

const ChartLookContext = createContext<ChartLookStore | null>(null);

/**
 * Holds how charts are drawn for every quick chart in the app.
 *
 * The full chart keeps its own copy for the screen it is on; these are the ones
 * that appear many at a time and would otherwise each start from the default. One
 * store per provider, never shared between requests.
 *
 * A change saves only the bar style and the indicators, never the whole settings
 * object. The quick chart has no interval of its own -- its span decides that --
 * so writing a whole object back would carry the interval the page was rendered
 * with, and choosing a bar style in a hover panel could put back an interval the
 * user had since changed on the chart above it.
 */
export function ChartLookProvider({
  initial,
  signedIn,
  children,
}: {
  initial: ChartLook;
  /** Where a change is remembered: the account when signed in, else the cookie. */
  signedIn: boolean;
  children: React.ReactNode;
}) {
  const [store] = useState(() =>
    createChartLookStore(initial, (look) => {
      const settings = { chartType: look.chartType, indicators: toSettings(look), templates: look.templates };
      if (!signedIn) {
        saveToCookie(look);
        return;
      }
      return saveChartLook(settings);
    }),
  );
  return <ChartLookContext.Provider value={store}>{children}</ChartLookContext.Provider>;
}

/** The bar style and indicators every quick chart draws with, and how to change them. */
export function useChartLook(): ChartLook & {
  setChartType(style: ChartLook['chartType']): void;
  addIndicator(kind: Parameters<ChartLookStore['addIndicator']>[0]): void;
  updateIndicator: ChartLookStore['updateIndicator'];
  removeIndicator(id: string): void;
  toggleIndicator(id: string): void;
  rememberIndicator: ChartLookStore['rememberIndicator'];
  rememberDrawing: ChartLookStore['rememberDrawing'];
  /** What a new indicator or drawing starts from. */
  templates: ChartTemplates;
} {
  const store = useContext(ChartLookContext);
  if (!store) throw new Error('useChartLook needs a ChartLookProvider above it');
  // The store's own value object is the snapshot, and it changes identity only
  // when something does, so a re-render here means the look really changed.
  const look = useSyncExternalStore(store.subscribe, store.get, store.get);
  return {
    ...look,
    setChartType: store.setChartType,
    addIndicator: store.addIndicator,
    updateIndicator: store.updateIndicator,
    removeIndicator: store.removeIndicator,
    toggleIndicator: store.toggleIndicator,
    rememberIndicator: store.rememberIndicator,
    rememberDrawing: store.rememberDrawing,
    templates: look.templates ?? emptyTemplates(),
  };
}

/**
 * The visitor's cookie, with this change merged into it.
 *
 * The rest of the settings come from the cookie rather than from the page, so a
 * bar style chosen here cannot put back an interval chosen since the page was
 * rendered.
 */
function saveToCookie(look: ChartLook): void {
  let stored: ChartSettings;
  try {
    const prefix = `${CHART_SETTINGS_COOKIE}=`;
    const entry = document.cookie.split('; ').find((part) => part.startsWith(prefix));
    stored = parseChartSettings(entry ? entry.slice(prefix.length) : null);
  } catch {
    // Cookies blocked: the chart still works, it just will not remember.
    stored = parseChartSettings(null);
  }
  saveChartSettingsCookie({ ...stored, chartType: look.chartType, indicators: toSettings(look), templates: look.templates ?? emptyTemplates() });
}
