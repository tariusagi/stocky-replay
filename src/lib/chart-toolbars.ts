import { type Interval, INTERVALS } from '@stocky/core';

/**
 * Whether a chart's toolbars are open, as this browser remembers it when nobody is signed in. A signed-in reader's choice is kept in
 * their account instead (see `saveChartToolbarsOpen`); both fall back to "open" on a wide screen and "closed" on a narrow one.
 */

const STORAGE_KEY = 'stocky-chart-toolbars';

/** The remembered choice: true for open, false for closed, null when none was made here. */
export function readToolbarsPreference(): boolean | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === 'open' ? true : value === 'closed' ? false : null;
  } catch {
    return null;
  }
}

export function writeToolbarsPreference(open: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, open ? 'open' : 'closed');
  } catch {
    // Storage blocked: the choice is just not remembered.
  }
}

/** The narrow-screen width the toolbars start closed at, the same breakpoint the rest of the app uses for a phone. */
export const NARROW_SCREEN_QUERY = '(max-width: 767px)';

/*
 * Where each toolbar sits. The reader drags a toolbar by its grip: beside another toolbar it shares that toolbar's row, between
 * two rows it starts a row of its own. The layout is the rows in order, each row its toolbars in order.
 */

/** Every toolbar on a chart, by what it holds. */
export const TOOLBAR_IDS = ['undo', 'timeframes', 'tradesEvents', 'barStyles', 'indicators', 'patterns', 'drawing', 'chartOptions'] as const;
export type ToolbarId = (typeof TOOLBAR_IDS)[number];
export type ToolbarLayout = ToolbarId[][];

/** Where the toolbars were before they could be moved: the timeframes, trades and bar styles on one row, then one row each. */
export const DEFAULT_TOOLBAR_LAYOUT: ToolbarLayout = [['undo', 'timeframes', 'tradesEvents', 'barStyles'], ['indicators'], ['patterns'], ['drawing', 'chartOptions']];

/** Where a dragged toolbar is dropped: beside `target` (before it, or after it), at the end of row `row`, or as a new row at `gap`
 * (0 above the first row, the number of rows below the last). */
export type ToolbarDrop =
  | { kind: 'beside'; target: ToolbarId; after: boolean }
  | { kind: 'row'; row: number }
  | { kind: 'gap'; gap: number };

function isToolbarId(value: unknown): value is ToolbarId {
  return typeof value === 'string' && (TOOLBAR_IDS as readonly string[]).includes(value);
}

/**
 * A layout kept to what the toolbars can be: each known toolbar once, in rows, empty rows dropped. A toolbar the layout leaves out
 * (one added since it was saved) joins the end as a row of its own. Nothing usable gives null.
 */
export function sanitizeToolbarLayout(value: unknown): ToolbarLayout | null {
  if (!Array.isArray(value)) return null;
  const seen = new Set<ToolbarId>();
  const rows: ToolbarLayout = [];
  for (const row of value) {
    if (!Array.isArray(row)) return null;
    const kept: ToolbarId[] = [];
    for (const id of row) {
      if (isToolbarId(id) && !seen.has(id)) {
        seen.add(id);
        kept.push(id);
      }
    }
    if (kept.length > 0) rows.push(kept);
  }
  // The undo toolbar, added after layouts were saved, goes in front of the timeframes toolbar; any other newcomer is a row of its own.
  if (!seen.has('undo')) {
    const row = rows.find((r) => r.includes('timeframes'));
    if (row) {
      row.splice(row.indexOf('timeframes'), 0, 'undo');
      seen.add('undo');
    }
  }
  const missing = TOOLBAR_IDS.filter((id) => !seen.has(id));
  if (missing.length > 0) rows.push(missing);
  return rows;
}

/** The layout a stored text means, or null when it means none. */
export function parseToolbarLayout(text: string | null | undefined): ToolbarLayout | null {
  if (!text) return null;
  try {
    return sanitizeToolbarLayout(JSON.parse(text));
  } catch {
    return null;
  }
}

const LAYOUT_STORAGE_KEY = 'stocky-chart-toolbar-layout';

export function readToolbarLayout(): ToolbarLayout | null {
  try {
    return parseToolbarLayout(window.localStorage.getItem(LAYOUT_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function writeToolbarLayout(layout: ToolbarLayout): void {
  try {
    window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Storage blocked: the layout is just not remembered.
  }
}

/**
 * The layout with `id` taken out of its row and dropped where `drop` says. A row it leaves empty goes; the drop's row and gap numbers
 * count the rows as they were before the toolbar was taken out, so they still mean the place the reader pointed at.
 */
export function moveToolbar(layout: ToolbarLayout, id: ToolbarId, drop: ToolbarDrop): ToolbarLayout {
  if (drop.kind === 'beside' && drop.target === id) return layout;
  const rows = layout.map((row) => row.filter((one) => one !== id));
  if (drop.kind === 'gap') {
    rows.splice(drop.gap, 0, [id]);
  } else if (drop.kind === 'row') {
    rows[drop.row]!.push(id);
  } else {
    const row = rows.findIndex((one) => one.includes(drop.target));
    rows[row]!.splice(rows[row]!.indexOf(drop.target) + (drop.after ? 1 : 0), 0, id);
  }
  return rows.filter((row) => row.length > 0);
}

/*
 * The timeframes pinned to the timeframe toolbar. The current timeframe is always on the toolbar, pinned or not; the rest of the
 * timeframes are in the dropdown, and a star there pins one. Only the daily timeframe is pinned until the reader changes it.
 */

/** What the toolbar holds until the reader pins others: the daily timeframe. */
export const DEFAULT_PINNED_TIMEFRAMES: readonly Interval[] = ['1d'];

/** The pinned timeframes kept to known ones, in the timeframes' own order; null when the value is not a list at all. */
export function sanitizePinnedTimeframes(value: unknown): Interval[] | null {
  if (!Array.isArray(value)) return null;
  return INTERVALS.filter((interval) => value.includes(interval));
}

/** The pinned timeframes a stored text means, or null when it means none. */
export function parsePinnedTimeframes(text: string | null | undefined): Interval[] | null {
  if (!text) return null;
  try {
    return sanitizePinnedTimeframes(JSON.parse(text));
  } catch {
    return null;
  }
}

const PINNED_STORAGE_KEY = 'stocky-pinned-timeframes';

export function readPinnedTimeframes(): Interval[] {
  try {
    return parsePinnedTimeframes(window.localStorage.getItem(PINNED_STORAGE_KEY)) ?? [...DEFAULT_PINNED_TIMEFRAMES];
  } catch {
    return [...DEFAULT_PINNED_TIMEFRAMES];
  }
}

export function writePinnedTimeframes(pinned: readonly Interval[]): void {
  try {
    window.localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(pinned));
  } catch {
    // Storage blocked: the pins are just not remembered.
  }
}

/** The pinned list with `interval` pinned if it was not, unpinned if it was, in the timeframes' order. */
export function togglePinnedTimeframe(pinned: readonly Interval[], interval: Interval): Interval[] {
  const next = pinned.includes(interval) ? pinned.filter((one) => one !== interval) : [...pinned, interval];
  return INTERVALS.filter((one) => next.includes(one));
}
