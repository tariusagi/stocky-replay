/**
 * How tall the chart's panes are, where the reader has dragged them: the price chart ('price') and each indicator pane by its kind.
 * Kept in the browser (a viewing convenience, like the width of a column), as plain numbers a stored value cannot make absurd.
 */

export const PRICE_PANE = 'price';

/** What the price chart is tall unless the page asks for another height or it has been dragged. */
export const PRICE_DEFAULT_HEIGHT = 460;

/** What an indicator pane is tall unless it has been dragged. */
export const PANE_DEFAULT_HEIGHT = 130;
const PANE_MIN = 60;
const PRICE_MIN = 200;
const MAX = 900;

export type PaneHeights = Record<string, number>;

/** A height kept to what the pane can be: the price chart needs more room than an indicator pane, and none is taller than the screen. */
export function clampPaneHeight(key: string, height: number): number {
  const min = key === PRICE_PANE ? PRICE_MIN : PANE_MIN;
  return Math.round(Math.min(MAX, Math.max(min, height)));
}

/** The stored heights back from text: only numbers, each kept to its limits; nothing for anything else. */
export function parsePaneHeights(text: string | null): PaneHeights {
  if (!text) return {};
  try {
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
    const heights: PaneHeights = {};
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === 'number' && Number.isFinite(value)) heights[key] = clampPaneHeight(key, value);
    }
    return heights;
  } catch {
    return {};
  }
}

const STORAGE_KEY = 'stocky-pane-heights';

export function readPaneHeights(): PaneHeights {
  try {
    return parsePaneHeights(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return {};
  }
}

export function writePaneHeights(heights: PaneHeights): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(heights));
  } catch {
    // Storage blocked: the heights just are not remembered.
  }
}
