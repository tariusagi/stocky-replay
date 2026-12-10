import { type DrawingKind, DRAWING_KINDS } from './drawings';

/** The drawing tools in the order the menu lists them. */
export const DRAWING_TOOL_KINDS: readonly DrawingKind[] = DRAWING_KINDS;

/**
 * The tools pinned to the toolbar until the reader changes it: the five the toolbar has always shown, plus the time measure. The shapes added since (rectangle,
 * Fibonacci, note) are in the menu, pinned by their stars when wanted, so the toolbar stays as it was.
 */
export const DEFAULT_PINNED_TOOLS: readonly DrawingKind[] = ['trend', 'level', 'measure', 'timemeasure', 'frvp', 'avwap'];

const STORAGE_KEY = 'stocky-pinned-drawing-tools';

/** The pinned tools back from text: only known tools, in the menu's order; the defaults when the text is missing or unreadable. */
export function parsePinnedTools(text: string | null): DrawingKind[] {
  if (text === null) return [...DEFAULT_PINNED_TOOLS];
  try {
    const raw: unknown = JSON.parse(text);
    if (!Array.isArray(raw)) return [...DEFAULT_PINNED_TOOLS];
    const kept = new Set(raw.filter((kind): kind is DrawingKind => (DRAWING_TOOL_KINDS as readonly unknown[]).includes(kind)));
    return DRAWING_TOOL_KINDS.filter((kind) => kept.has(kind));
  } catch {
    return [...DEFAULT_PINNED_TOOLS];
  }
}

export function readPinnedTools(): DrawingKind[] {
  try {
    return parsePinnedTools(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return [...DEFAULT_PINNED_TOOLS];
  }
}

export function writePinnedTools(pinned: readonly DrawingKind[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pinned));
  } catch {
    // Storage blocked: the pins are just not remembered.
  }
}
