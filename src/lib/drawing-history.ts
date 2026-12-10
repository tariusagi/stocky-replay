import type { Drawing } from './drawings';

/** How many steps can be undone (and, once undone, redone). */
export const HISTORY_LEVELS = 10;

/** The drawings as they were before each step, oldest first, and the ones undone steps would bring back. Kept in memory only. */
export interface DrawingHistory {
  past: Drawing[][];
  future: Drawing[][];
}

export const EMPTY_HISTORY: DrawingHistory = { past: [], future: [] };

/** A step was made: `before` is the drawings as they were. A new step ends any redo; the oldest steps beyond the limit are forgotten. */
export function record(history: DrawingHistory, before: Drawing[]): DrawingHistory {
  return { past: [...history.past, before].slice(-HISTORY_LEVELS), future: [] };
}

/** Undoes the last step: the drawings go back to `past`'s last, and `current` can be redone. Null when there is nothing to undo. */
export function undo(history: DrawingHistory, current: Drawing[]): { history: DrawingHistory; drawings: Drawing[] } | null {
  const previous = history.past.at(-1);
  if (!previous) return null;
  return { history: { past: history.past.slice(0, -1), future: [...history.future, current].slice(-HISTORY_LEVELS) }, drawings: previous };
}

/** Redoes the last undone step. Null when there is nothing to redo. */
export function redo(history: DrawingHistory, current: Drawing[]): { history: DrawingHistory; drawings: Drawing[] } | null {
  const next = history.future.at(-1);
  if (!next) return null;
  return { history: { past: [...history.past, current].slice(-HISTORY_LEVELS), future: history.future.slice(0, -1) }, drawings: next };
}
