import { INTERVALS, type Interval } from '@stocky/core';
import {
  type IndicatorSetting,
  LEGACY_INDICATOR_IDS,
  MAX_INDICATORS,
  hasLineStyle,
  indicatorDefinition,
  hasPane,
  isIndicatorKind,
  sanitizeParams,
  sanitizeStyle,
  type IndicatorStyle,
  type LineDash,
} from './indicators';
import { MAX_PATTERNS, MAX_PATTERN_LIBRARY, type PatternSpec, builtinPattern, sanitizePatterns } from './patterns';
import { type ChartTemplates, emptyTemplates, sanitizeTemplates, templatesAreEmpty } from './chart-templates';
import { parseVisibleLetters, sanitizeVisible, visibleLetters } from './visibility';

/**
 * The chart settings a user last chose (interval, chart type and indicators
 * with their parameters), remembered across visits. One set is shared by every
 * chart in the app.
 *
 * A signed-in user's settings live in their account (`user_preferences`), so
 * they follow them to any device. A signed-out visitor has no account, so theirs
 * go in a cookie instead. Both are read on the server, so the page renders its
 * first candles at the remembered interval rather than rendering the default and
 * then visibly refetching.
 */

export const CHART_TYPES = ['candlestick', 'bar', 'line', 'area'] as const;
export type ChartType = (typeof CHART_TYPES)[number];

export interface ChartSettings {
  interval: Interval;
  chartType: ChartType;
  /** In the order they were added. The same indicator may appear twice. */
  indicators: IndicatorSetting[];
  /** Draw closed trades on the trade chart, entry to exit. */
  history: boolean;
  /** Draw open positions' and pending orders' SL and TP lines. */
  sltp: boolean;
  /** On a symbol's page: draw the average cost of what the user's portfolios hold of it. */
  cost: boolean;
  /**
   * The chart patterns drawn on the chart, in the order they were put on. A pattern carries its own settings, so the
   * reader can tighten one without changing the pattern every other chart starts from.
   */
  patterns: PatternSpec[];
  /** The reader's own patterns, kept whether or not one is on a chart, so switching one off does not lose it. */
  patternLibrary: PatternSpec[];
  /** What the reader's own adjustments leave behind: the template a new indicator or drawing of a kind starts from. */
  templates: ChartTemplates;
}

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  interval: '1h',
  chartType: 'candlestick',
  indicators: [
    { kind: 'sma', params: { period: 20 } },
    { kind: 'strongBar', params: { bodyPct: 5, volumeRatio: 150, average: 20 } },
  ],
  history: true,
  sltp: true,
  cost: true,
  // Nothing is detected until the reader asks: a chart crowded with structures nobody chose is worse than a bare one.
  patterns: [],
  patternLibrary: [],
  templates: emptyTemplates(),
};

export const CHART_SETTINGS_COOKIE = 'stocky-chart';
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/**
 * The patterns as one cookie field. Unlike the rest of the settings this cannot be a handful of characters — a pattern
 * carries a name and five numbers — so it is the whole list as JSON, percent-encoded (and with the commas spared, which
 * a cookie value may not hold). Empty when there are none, so a chart with no patterns keeps the short cookie it had.
 */
function serializePatterns(patterns: readonly PatternSpec[], library: readonly PatternSpec[]): string {
  if (patterns.length === 0 && library.length === 0) return '';
  try {
    return encodeURIComponent(JSON.stringify({ p: patterns, l: library })).replace(/,/g, '%2C');
  } catch {
    return '';
  }
}

/** The most a cookie field of templates may be: a cookie holds about four kilobytes, and the rest of the settings need room too. */
const MAX_TEMPLATE_FIELD = 2000;

/** The templates as one cookie field, like the patterns: JSON, percent-encoded with the commas spared; empty when there are none, or they would not fit. */
function serializeTemplates(templates: ChartTemplates): string {
  if (templatesAreEmpty(templates)) return '';
  try {
    const text = encodeURIComponent(JSON.stringify(templates)).replace(/,/g, '%2C');
    return text.length <= MAX_TEMPLATE_FIELD ? text : '';
  } catch {
    return '';
  }
}

/** The templates back from that field, made safe; empty when it is missing or unreadable. */
function parseTemplates(field: string | undefined): ChartTemplates {
  if (!field) return emptyTemplates();
  try {
    return sanitizeTemplates(JSON.parse(decodeURIComponent(field)));
  } catch {
    return emptyTemplates();
  }
}

/** The patterns back from that field, made safe; empty when it is missing or unreadable. */
function parsePatterns(field: string | undefined): { patterns: PatternSpec[]; patternLibrary: PatternSpec[] } {
  if (!field) return { patterns: [], patternLibrary: [] };
  try {
    const raw = JSON.parse(decodeURIComponent(field)) as { p?: unknown; l?: unknown };
    return { patterns: sanitizePatterns(raw.p, MAX_PATTERNS), patternLibrary: sanitizePatterns(raw.l, MAX_PATTERN_LIBRARY) };
  } catch {
    return { patterns: [], patternLibrary: [] };
  }
}

const DASH_LETTER: Record<LineDash, string> = { solid: 's', dashed: 'd', dotted: 't' };
const LETTER_DASH: Record<string, LineDash> = { s: 'solid', d: 'dashed', t: 'dotted' };

/**
 * The VN-Index pane's averages as a cookie field: each average as `period:type:colour:width:h` (`s` or `e` for the type, `h` when
 * hidden, `-` for a part at its default), the three joined by `|`, e.g. `50:e:06b6d4:2:h|-|-`.
 */
function serializeAverages(averages: NonNullable<IndicatorStyle['averages']>): string {
  return averages
    .map((a) =>
      [
        a.period ?? '-',
        a.type === undefined ? '-' : a.type === 'sma' ? 's' : 'e',
        a.color ? a.color.slice(1) : '-',
        a.width ?? '-',
        a.hidden ? 'h' : '-',
      ].join(':'),
    )
    .join('|');
}

function parseAverages(field: string): NonNullable<IndicatorStyle['averages']> {
  return field.split('|').map((part) => {
    const [period, type, color, width, hidden] = part.split(':');
    const out: Record<string, unknown> = {};
    if (period && period !== '-') out.period = Number(period);
    if (type === 's') out.type = 'sma';
    else if (type === 'e') out.type = 'ema';
    if (color && color !== '-') out.color = `#${color}`;
    if (width && width !== '-') out.width = Number(width);
    if (hidden === 'h') out.hidden = true;
    return out;
  });
}

/**
 * A style as a cookie suffix: `8b5cf6.2.d` for a colour, a thickness and a dash; `-` for a part not chosen. The RSI's levels and zone
 * colours follow, and then the VN-Index pane's averages, each only when there are some (see `serializeAverages`).
 */
function serializeStyle(style: IndicatorStyle): string {
  const base = [style.color ? style.color.slice(1) : '-', style.width ?? '-', style.dash ? DASH_LETTER[style.dash] : '-'];
  if (style.levels || style.lowColor || style.highColor || style.averages || style.upColor || style.downColor) {
    base.push(
      style.levels ? style.levels.join('-') || 'x' : '-',
      style.lowColor ? style.lowColor.slice(1) : '-',
      style.highColor ? style.highColor.slice(1) : '-',
      style.averages ? serializeAverages(style.averages) : '-',
    );
    // The strong bar's two colours come last, so a style saved without them still reads.
    if (style.upColor || style.downColor) base.push(style.upColor ? style.upColor.slice(1) : '-', style.downColor ? style.downColor.slice(1) : '-');
  }
  return base.join('.');
}

function parseStyle(field: string | undefined): IndicatorStyle | undefined {
  if (!field) return undefined;
  const [color, width, dash, levels, low, high, averages, up, down] = field.split('.');
  return sanitizeStyle({
    color: color && color !== '-' ? `#${color}` : undefined,
    width: width && width !== '-' ? Number(width) : undefined,
    dash: dash ? LETTER_DASH[dash] : undefined,
    levels: levels && levels !== '-' ? (levels === 'x' ? [] : levels.split('-').map(Number)) : undefined,
    lowColor: low && low !== '-' ? `#${low}` : undefined,
    highColor: high && high !== '-' ? `#${high}` : undefined,
    averages: averages && averages !== '-' ? parseAverages(averages) : undefined,
    upColor: up && up !== '-' ? `#${up}` : undefined,
    downColor: down && down !== '-' ? `#${down}` : undefined,
  });
}

/**
 * One indicator in the cookie: its kind, then its parameters in catalogue
 * order, e.g. `bollinger:20:2`. A leading `!` marks one toggled off (a collapsed
 * pane), a `^` after it a pane above the price chart, and a style the reader chose
 * follows after an `@`, e.g. `sma:20@8b5cf6.2.d`.
 */
function serializeIndicator(setting: IndicatorSetting): string {
  const values = indicatorDefinition(setting.kind).params.map((p) => setting.params[p.key]);
  const style = setting.style && Object.keys(setting.style).length > 0 ? `@${serializeStyle(setting.style)}` : '';
  // The timeframes it is drawn on follow the style, as `#` and the groups' letters, and only when it is not on them all.
  const visible = setting.visible ? `#${visibleLetters(setting.visible)}` : '';
  return `${setting.hidden ? '!' : ''}${setting.above ? '^' : ''}${[setting.kind, ...values].join(':')}${style}${visible}`;
}

/**
 * Serialised as `interval_type_indicator~indicator`, e.g.
 * `4h_bar_sma:20~bollinger:20:2~rsi:14`. Every character is legal in a cookie
 * as-is, so there is no encoding step for the server and the browser to
 * disagree about. Also serves as a cheap equality key for the settings.
 */
export function serializeChartSettings(settings: ChartSettings): string {
  const base = [
    settings.interval,
    settings.chartType,
    settings.indicators.map(serializeIndicator).join('~'),
    settings.history ? 'h1' : 'h0',
    settings.sltp ? 's1' : 's0',
    settings.cost ? 'c1' : 'c0',
  ].join('_');
  // The patterns ride after the rest, and only when there are some: a chart with no patterns keeps the string — and the
  // cookie — it had before patterns existed.
  const patterns = serializePatterns(settings.patterns, settings.patternLibrary);
  // The templates ride after the patterns, in the same way, and only when there are some; a cookie that could not hold them keeps none.
  const templates = serializeTemplates(settings.templates);
  if (templates.length > 0) return `${base}_${patterns}_${templates}`;
  return patterns.length > 0 ? `${base}_${patterns}` : base;
}

/** One saved indicator, current or legacy, made safe. Null if unrecognisable. */
function sanitizeIndicator(value: unknown): IndicatorSetting | null {
  if (typeof value === 'string') {
    // Settings saved before indicators took parameters hold fixed ids. A bare
    // kind (a lone parameterless `obv` in a cookie looks the same) gets defaults.
    if (LEGACY_INDICATOR_IDS[value]) return LEGACY_INDICATOR_IDS[value];
    return isIndicatorKind(value) ? { kind: value, params: sanitizeParams(value, {}) } : null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { kind, params, hidden, style, above, visible } = value as Record<string, unknown>;
  if (!isIndicatorKind(kind)) return null;
  const setting: IndicatorSetting = { kind, params: sanitizeParams(kind, params) };
  const timeframes = sanitizeVisible(visible);
  if (timeframes) setting.visible = timeframes;
  const looks = sanitizeStyle(style);
  // The VN-Index pane keeps its averages' settings; the other indicators keep their line style (one line, one colour).
  if (looks && kind === 'vnindex') {
    if (looks.averages) setting.style = { averages: looks.averages };
  } else if (looks && kind === 'strongBar') {
    // The strong bar keeps its two colours.
    const colours: IndicatorStyle = {};
    if (looks.upColor) colours.upColor = looks.upColor;
    if (looks.downColor) colours.downColor = looks.downColor;
    if (Object.keys(colours).length > 0) setting.style = colours;
  } else if (looks && hasLineStyle(kind)) {
    // The levels and the zone colours are the RSI's alone; the averages are the VN-Index pane's alone.
    if (kind !== 'rsi') {
      delete looks.levels;
      delete looks.lowColor;
      delete looks.highColor;
    }
    delete looks.averages;
    if (Object.keys(looks).length > 0) setting.style = looks;
  }
  if (hidden === true) setting.hidden = true;
  // Only an indicator with a pane of its own can be above the price chart.
  if (above === true && hasPane(setting)) setting.above = true;
  return setting;
}

/**
 * Checks settings from anywhere untrusted (the account row, a cookie, a server
 * action's argument), falling back field by field to the defaults. Anything
 * unrecognised is dropped rather than trusted. Null if it is not settings at all.
 */
export function sanitizeChartSettings(value: unknown): ChartSettings | null {
  if (typeof value !== 'object' || value === null) return null;
  const { interval, chartType, indicators, history, sltp, cost, patterns, patternLibrary, templates } = value as Record<string, unknown>;

  return {
    // Settings saved before this option existed show history, the default.
    history: typeof history === 'boolean' ? history : DEFAULT_CHART_SETTINGS.history,
    sltp: typeof sltp === 'boolean' ? sltp : DEFAULT_CHART_SETTINGS.sltp,
    // Settings saved before this option existed show the cost, the default.
    cost: typeof cost === 'boolean' ? cost : DEFAULT_CHART_SETTINGS.cost,
    // Settings saved before patterns existed have none, which is also the default.
    patterns: sanitizePatterns(patterns, MAX_PATTERNS),
    patternLibrary: sanitizePatterns(patternLibrary, MAX_PATTERN_LIBRARY),
    // Settings saved before templates existed have none.
    templates: sanitizeTemplates(templates),
    interval:
      typeof interval === 'string' && (INTERVALS as readonly string[]).includes(interval)
        ? (interval as Interval)
        : DEFAULT_CHART_SETTINGS.interval,
    chartType:
      typeof chartType === 'string' && (CHART_TYPES as readonly string[]).includes(chartType)
        ? (chartType as ChartType)
        : DEFAULT_CHART_SETTINGS.chartType,
    indicators: Array.isArray(indicators)
      ? indicators
          .map(sanitizeIndicator)
          .filter((s): s is IndicatorSetting => s !== null)
          // The volume every chart has is not counted toward the limit.
          .slice(0, MAX_INDICATORS + 1)
      : DEFAULT_CHART_SETTINGS.indicators,
  };
}

/** Reads a signed-out visitor's cookie back. */
export function parseChartSettings(raw: string | undefined | null): ChartSettings {
  if (!raw) return DEFAULT_CHART_SETTINGS;
  const [interval, chartType, list = '', historyFlag, sltpFlag, costFlag, patternsField, templatesField] = raw.split('_');

  let indicators: unknown[];
  if (list === '') {
    indicators = [];
  } else if (list.includes(':') || list.includes('~') || list.includes('@') || list.includes('#') || list.startsWith('!') || list.startsWith('^')) {
    indicators = list.split('~').map((token) => {
      const hidden = token.startsWith('!');
      const afterHidden = hidden ? token.slice(1) : token;
      const above = afterHidden.startsWith('^');
      // The timeframes come last, after `#`; the style before them, after `@`.
      const [main = '', timeframes] = (above ? afterHidden.slice(1) : afterHidden).split('#');
      const [body = '', styleField] = main.split('@');
      const [kind, ...values] = body.split(':');
      if (!isIndicatorKind(kind)) return null;
      const specs = indicatorDefinition(kind).params;
      const visible = timeframes === undefined ? null : parseVisibleLetters(timeframes);
      return {
        kind,
        hidden,
        above,
        params: Object.fromEntries(specs.map((spec, i) => [spec.key, Number(values[i])])),
        style: parseStyle(styleField),
        visible: visible ?? undefined,
      };
    });
  } else {
    // The older cookie format: fixed ids joined by dots, e.g. `sma-20.rsi`.
    indicators = list.split('.');
  }

  return (
    sanitizeChartSettings({
      interval,
      chartType,
      indicators,
      history: historyFlag === undefined ? undefined : historyFlag !== 'h0',
      sltp: sltpFlag === undefined ? undefined : sltpFlag !== 's0',
      cost: costFlag === undefined ? undefined : costFlag !== 'c0',
      ...parsePatterns(patternsField),
      templates: parseTemplates(templatesField),
    }) ?? DEFAULT_CHART_SETTINGS
  );
}

/**
 * Saves a signed-out visitor's settings in a cookie. Failure only costs the
 * memory. Signed-in users save to their account instead.
 */
export function saveChartSettingsCookie(settings: ChartSettings): void {
  try {
    document.cookie = `${CHART_SETTINGS_COOKIE}=${serializeChartSettings(settings)}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
  } catch {
    // Cookies blocked: the chart still works, it just will not remember.
  }
}
