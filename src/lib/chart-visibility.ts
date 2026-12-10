/**
 * Which kinds of objects the symbol chart shows: its indicators (the ones on the price chart; panes of their own stay), its drawings
 * (on the price chart and every pane) and its chart patterns. Hiding is only a view: nothing is removed or changed, so showing again
 * brings everything back as it was. The trades (every buy and sell of the symbol, from all portfolios) and the events (its dividend dates)
 * are kinds too, offered only on a chart that has them. Kept in this browser, as the magnetic mode is. All are shown until the reader hides some.
 */

export interface ChartVisibility {
  trades: boolean;
  events: boolean;
  indicators: boolean;
  drawings: boolean;
  patterns: boolean;
}

/** In the order the menu lists them. */
export const CHART_VISIBILITY_KINDS = ['trades', 'events', 'indicators', 'drawings', 'patterns'] as const;
export type ChartVisibilityKind = (typeof CHART_VISIBILITY_KINDS)[number];

export const DEFAULT_CHART_VISIBILITY: ChartVisibility = { trades: true, events: true, indicators: true, drawings: true, patterns: true };

const STORAGE_KEY = 'stocky-chart-visibility';

/** The saved choice back from text: each kind shown unless it was saved as hidden. */
export function parseChartVisibility(text: string | null | undefined): ChartVisibility {
  if (!text) return { ...DEFAULT_CHART_VISIBILITY };
  try {
    const value = JSON.parse(text) as Partial<Record<ChartVisibilityKind, unknown>> | null;
    return {
      trades: value?.trades !== false,
      events: value?.events !== false,
      indicators: value?.indicators !== false,
      drawings: value?.drawings !== false,
      patterns: value?.patterns !== false,
    };
  } catch {
    return { ...DEFAULT_CHART_VISIBILITY };
  }
}

export function readChartVisibility(): ChartVisibility {
  try {
    return parseChartVisibility(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return { ...DEFAULT_CHART_VISIBILITY };
  }
}

export function writeChartVisibility(visibility: ChartVisibility): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(visibility));
  } catch {
    // Storage blocked: the choice is just not remembered.
  }
}

/** Everything shown, some of it, or none of it: what the eye shows (open, half closed, closed). */
export function visibilityState(
  visibility: ChartVisibility,
  kinds: readonly ChartVisibilityKind[] = CHART_VISIBILITY_KINDS,
): 'all' | 'some' | 'none' {
  const shown = kinds.filter((kind) => visibility[kind]).length;
  return shown === kinds.length ? 'all' : shown === 0 ? 'none' : 'some';
}

/** "Show all": everything shown unless it all is already, in which case everything is hidden. */
export function toggleAllVisibility(
  visibility: ChartVisibility,
  kinds: readonly ChartVisibilityKind[] = CHART_VISIBILITY_KINDS,
): ChartVisibility {
  const next = visibilityState(visibility, kinds) !== 'all';
  const result = { ...visibility };
  for (const kind of kinds) result[kind] = next;
  return result;
}
