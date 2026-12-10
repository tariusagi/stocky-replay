import type { Interval } from '@stocky/core';

/**
 * Where an indicator or a drawing is shown, by timeframe. Each chart interval belongs to one group, and an object is drawn only on the
 * groups it is ticked for. An object with no list is shown on every timeframe, which is what every object was before this.
 *
 * Monthly candles are the months group.
 */
export const TIMEFRAME_GROUPS = ['minutes', 'hours', 'days', 'weeks', 'months'] as const;
export type TimeframeGroup = (typeof TIMEFRAME_GROUPS)[number];

/** One letter per group, for the cookie: the first letter, but months, which is `M` to tell it from minutes. */
const LETTER: Record<TimeframeGroup, string> = { minutes: 'm', hours: 'h', days: 'd', weeks: 'w', months: 'M' };
const GROUP_OF_LETTER: Record<string, TimeframeGroup> = Object.fromEntries(
  TIMEFRAME_GROUPS.map((group) => [LETTER[group], group]),
) as Record<string, TimeframeGroup>;

/** The group a chart interval belongs to. */
export function groupOf(interval: Interval): TimeframeGroup {
  if (interval === '1m' || interval === '5m' || interval === '15m') return 'minutes';
  if (interval === '1h' || interval === '4h') return 'hours';
  if (interval === '1w') return 'weeks';
  if (interval === '1M') return 'months';
  return 'days';
}

/** Whether an object with this visibility is drawn on a chart at this interval. */
export function shownAt(visible: readonly TimeframeGroup[] | undefined, interval: Interval): boolean {
  return visible === undefined || visible.includes(groupOf(interval));
}

/**
 * A visibility from anywhere untrusted: the groups it names, in the order they are listed. Null when it is not a list of groups.
 * Every group ticked is the same as none saved, so that comes back as undefined.
 */
export function sanitizeVisible(value: unknown): TimeframeGroup[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const groups = TIMEFRAME_GROUPS.filter((group) => value.includes(group));
  return groups.length === TIMEFRAME_GROUPS.length ? undefined : groups;
}

/** The visibility the dialog keeps: what is ticked, or none saved when every group is ticked. */
export function normalizeVisible(groups: readonly TimeframeGroup[]): TimeframeGroup[] | undefined {
  const ordered = TIMEFRAME_GROUPS.filter((group) => groups.includes(group));
  return ordered.length === TIMEFRAME_GROUPS.length ? undefined : ordered;
}

/** A visibility as the cookie's letters: `hd` for hours and days; `-` for none ticked. */
export function visibleLetters(groups: readonly TimeframeGroup[]): string {
  return groups.length === 0 ? '-' : TIMEFRAME_GROUPS.filter((group) => groups.includes(group)).map((group) => LETTER[group]).join('');
}

/** The cookie's letters back into the groups they name, in order; null when the text is not a visibility. */
export function parseVisibleLetters(text: string): TimeframeGroup[] | null {
  if (text === '-') return [];
  if (!/^[mhdwM]+$/.test(text)) return null;
  const named = [...text].map((letter) => GROUP_OF_LETTER[letter]).filter((group): group is TimeframeGroup => group !== undefined);
  return TIMEFRAME_GROUPS.filter((group) => named.includes(group));
}
