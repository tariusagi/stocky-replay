import {
  DEFAULT_DIVERGENCE_SWING_BARS,
  DEFAULT_PATTERN_SETTINGS,
  PATTERN_KINDS,
  type PatternKind,
  type PatternSettings,
  isShapedPattern,
  sanitizePatternSettings,
} from '@stocky/db/pure';

/**
 * The chart patterns a reader can put on a chart: which ones there are, and what one of them carries — its own name (the
 * reader's, for a pattern they made) and its own five settings, which is how an adjusted pattern is kept without the
 * built-in one changing.
 *
 * The catalogue and the settings live in the detector's module (`@stocky/db`), because what each pattern means is what
 * the detector reads; everything here is the model around it: the list the menu shows, the ids the store checks, and the
 * names a clone gets.
 */

export { DEFAULT_PATTERN_SETTINGS, PATTERN_KINDS, type PatternKind, type PatternSettings, isShapedPattern, sanitizePatternSettings };

/**
 * The RSI divergence: not a formation but a drawing of the chart (a thin arrow between two lows the price made lower on a
 * higher RSI, or two highs it made higher on a lower one). It is a chart pattern for the reader, who finds it in the same menu
 * with the same pill and settings, but it has no break, no direction and no rule behind it, so filters, strategies and Explore
 * never see it: they are written against `PATTERN_KINDS`, the seven formations.
 */
export const DIVERGENCE_KIND = 'rsiDivergence' as const;

/**
 * The divergence's swing size when none is given: 3 bars each side, fewer than the formations' 5, so it reads the shorter swings
 * a divergence is made of. Only its default differs; the formations keep the bot's 5.
 */
export const DIVERGENCE_SWING_BARS = DEFAULT_DIVERGENCE_SWING_BARS;

/** Every pattern the chart can draw, in the order its menu lists them: the seven formations, then the divergence. */
export const CHART_PATTERN_KINDS = [...PATTERN_KINDS, DIVERGENCE_KIND] as const;

export type ChartPatternKind = PatternKind | typeof DIVERGENCE_KIND;

/** Whether this chart pattern is the RSI divergence rather than one of the seven formations. */
export function isDivergenceKind(kind: ChartPatternKind): kind is typeof DIVERGENCE_KIND {
  return kind === DIVERGENCE_KIND;
}

/** The settings a pattern of this kind starts with, and falls back to when a saved value makes no sense. */
export function defaultSettingsFor(kind: ChartPatternKind): PatternSettings {
  return isDivergenceKind(kind) ? { ...DEFAULT_PATTERN_SETTINGS, minSwingBars: DIVERGENCE_SWING_BARS } : { ...DEFAULT_PATTERN_SETTINGS };
}

/** A pattern's saved settings made safe, a value that makes no sense falling back to the default of its own kind. */
export function sanitizeSettingsFor(kind: ChartPatternKind, value: unknown): PatternSettings {
  return sanitizePatternSettings(value, defaultSettingsFor(kind));
}

/**
 * One pattern on a chart. `id` tells two of the same kind apart (a built-in head and shoulders and a tightened copy of
 * it are both `headShoulders`); `name` is only meaningful for a custom one, since a built-in one is named by its kind,
 * in the reader's own language.
 */
export interface PatternSpec {
  id: string;
  kind: ChartPatternKind;
  name: string;
  settings: PatternSettings;
  /** True for a pattern the reader made or cloned, which they can rename and delete. */
  custom?: boolean;
  /**
   * On the chart but not drawn, the way a hidden indicator is kept in the row: a click on its pill stops drawing it and
   * another click draws it again, so a pattern can be put aside without losing its settings.
   */
  hidden?: boolean;
}

/** The most patterns one chart carries: each is another scan of the bars and another set of lines over the candles. */
export const MAX_PATTERNS = 6;

/** The most patterns a reader may keep saved, whether or not they are on a chart. */
export const MAX_PATTERN_LIBRARY = 20;

/** How long a pattern's name may be. */
export const MAX_PATTERN_NAME = 40;

/**
 * The detector's settings, in the order the dialog and a rule editor offer them. A rule holds them as one object — the
 * detector reads them whole — while the editor shows a field each, so the two have to agree on what is in it.
 */
export const PATTERN_SETTING_KEYS = [
  'minSwingBars',
  'flatTolerancePct',
  'shoulderTolerancePct',
  'doubleTolerancePct',
  'minHeightPct',
  'entryOffsetPct',
  'expiryBars',
  'lookbackBars',
] as const satisfies readonly (keyof PatternSettings)[];

export type PatternSettingKey = (typeof PATTERN_SETTING_KEYS)[number];

/** What the divergence reads: the swing size (5 bars by default) and how far back to look. The rest belong to the shapes. */
const DIVERGENCE_SETTING_KEYS = ['minSwingBars', 'lookbackBars'] as const satisfies readonly PatternSettingKey[];

/** The settings a pattern of this kind has, in the order its dialog offers them. */
export function settingKeysFor(kind: ChartPatternKind): readonly PatternSettingKey[] {
  return isDivergenceKind(kind) ? DIVERGENCE_SETTING_KEYS : PATTERN_SETTING_KEYS;
}

/** Whether a rule's field is one of the detector's settings rather than one of the rule's own. */
export function isPatternSetting(key: string): key is PatternSettingKey {
  return (PATTERN_SETTING_KEYS as readonly string[]).includes(key);
}

/** A built-in pattern, ready to put on a chart or to change. `id` is free-form: a custom pattern built from this kind
 * gets an id of its own, since two patterns of one kind can be on the same chart. */
export function builtinPattern<K extends ChartPatternKind>(kind: K, id: string = kind): PatternSpec & { kind: K } {
  return { id, kind, name: '', settings: defaultSettingsFor(kind) };
}

/**
 * One stored pattern made safe, or null when it is not one: the kind has to be a pattern this app draws, and the rest
 * falls back field by field — a settings value that makes no sense is the default, a name is trimmed and cut.
 */
export function sanitizePatternSpec(value: unknown, at = 0): PatternSpec | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Record<string, unknown>;
  if (!(CHART_PATTERN_KINDS as readonly unknown[]).includes(raw.kind)) return null;
  const id = typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : `${String(raw.kind)}-${at}`;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, MAX_PATTERN_NAME) : '';
  const kind = raw.kind as ChartPatternKind;
  const spec: PatternSpec = { id, kind, name, settings: sanitizeSettingsFor(kind, raw.settings) };
  // A built-in pattern has no name of its own; one the reader made always does, or it cannot be told from another.
  if (raw.custom === true && name.length > 0) spec.custom = true;
  // Kept even when it is hidden, which is how a pattern is put aside without losing its settings.
  if (raw.hidden === true) spec.hidden = true;
  return spec;
}

/** Stored patterns made safe, in order, with repeated ids dropped so two entries cannot fight over one selection. */
export function sanitizePatterns(value: unknown, limit = MAX_PATTERNS): PatternSpec[] {
  if (!Array.isArray(value)) return [];
  const out: PatternSpec[] = [];
  const used = new Set<string>();
  for (const entry of value) {
    const spec = sanitizePatternSpec(entry, out.length);
    if (!spec || used.has(spec.id)) continue;
    used.add(spec.id);
    out.push(spec);
    if (out.length >= limit) break;
  }
  return out;
}

/** What a clone is called: the original's name with a suffix, and a number when even that is taken. */
export function cloneName(kind: ChartPatternKind, base: string, taken: readonly string[], suffix: string): string {
  const stem = (base.trim() || kind).slice(0, MAX_PATTERN_NAME - suffix.length);
  const wanted = `${stem}${suffix}`;
  if (!taken.includes(wanted)) return wanted;
  for (let n = 2; n < 100; n++) {
    const numbered = `${stem} ${n}`.slice(0, MAX_PATTERN_NAME - suffix.length) + suffix;
    if (!taken.includes(numbered)) return numbered;
  }
  return wanted;
}
