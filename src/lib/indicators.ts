/**
 * The catalogue of chart indicators: what the "fx" menu offers, which
 * parameters each takes and their limits, and how an instance is labelled.
 *
 * Plain data and pure functions, shared by the server (validating saved
 * settings) and the browser (the menu, the edit dialog and the chart).
 */

import type { Interval } from '@stocky/core';
import { type TimeframeGroup, shownAt } from './visibility';

export type IndicatorKind =
  | 'vnindex'
  | 'sma'
  | 'ema'
  | 'wma'
  | 'bollinger'
  | 'donchian'
  | 'vwap'
  | 'rvwap'
  | 'rsi'
  | 'macd'
  | 'stochastic'
  | 'atr'
  | 'adr'
  | 'adx'
  | 'obv'
  | 'oneilRs'
  | 'vnindexRs'
  | 'sectorRank'
  | 'relativeStrengthRank'
  | 'levels'
  | 'atrStop'
  | 'ichimoku'
  | 'vrvp'
  | 'dailyVp'
  | 'weeklyVp'
  | 'monthlyVp'
  | 'volume'
  | 'strongBar';

/** Parameter keys; each has a translated label under IndicatorParams. */
export type IndicatorParamKey =
  | 'period'
  | 'stdDev'
  | 'fast'
  | 'slow'
  | 'multiplier'
  | 'signal'
  | 'smoothK'
  | 'smoothD'
  | 'strength'
  | 'touches'
  | 'tolerancePct'
  | 'lookback'
  | 'tenkan'
  | 'kijun'
  | 'senkou'
  | 'displacement'
  | 'rows'
  | 'valueArea'
  | 'width'
  | 'opacity'
  | 'showBands'
  | 'showPoc'
  | 'showValueArea'
  | 'side'
  | 'average'
  | 'showAverage'
  | 'unit'
  | 'refLine'
  | 'showAdx'
  | 'showPlusDi'
  | 'showMinusDi'
  | 'mode'
  | 'oversold'
  | 'overbought'
  | 'level'
  | 'bodyPct'
  | 'volumeRatio';

/** Which edge of the chart the visible range profile hangs from: 0 the left, 1 the right. It is the last of its settings so older ones still read. */
export const VRVP_SIDES = ['left', 'right'] as const;

/** The ICB level a sector rank pane shows, by its position: 0 the sector (level 3), 1 the supersector (level 2). The default is the sector. */
/** What the average daily range is read in, by position: 0 the price, 1 per cent of the low. The default is per cent. */
export const ADR_UNITS = ['adrPrice', 'adrPercent'] as const;

export const SECTOR_RANK_LEVELS = ['sector', 'supersector'] as const;

/** Where the volume is drawn: 0 under the candles on the price chart, 1 in a pane of its own. */
export const VOLUME_MODES = ['embedded', 'pane'] as const;

export interface IndicatorParamSpec {
  key: IndicatorParamKey;
  min: number;
  max: number;
  step: number;
  default: number;
  /** Periods are whole bars; a multiplier like Bollinger's width is not. */
  integer: boolean;
  /** A yes/no setting, kept as 1 or 0: the dialog shows a checkbox, not a number. */
  toggle?: boolean;
  /** A pick from a short list, kept as the choice's position in it: the dialog shows one button for each, named under IndicatorDialog. */
  choices?: readonly ('left' | 'right' | 'embedded' | 'pane' | 'sector' | 'supersector' | 'adrPrice' | 'adrPercent')[];
}

/** Names and descriptions are translated, under Indicators.<kind>. */
export interface IndicatorDefinition {
  kind: IndicatorKind;
  /** Prefix for the chip and legend, e.g. "SMA" in "SMA 20". */
  short: string;
  /** Drawn over the price, or in its own pane below the chart. */
  placement: 'overlay' | 'pane';
  params: IndicatorParamSpec[];
}

const length = (fallback: number, max = 500): IndicatorParamSpec => ({
  key: 'period',
  min: 1,
  max,
  step: 1,
  default: fallback,
  integer: true,
});

export const INDICATORS: readonly IndicatorDefinition[] = [
  {
    // VN-Index itself, in a pane of its own: its candles with the volume under them and its 20, 50 and 200 bar averages. No settings.
    // The menu lists it first, apart from the other panes (see `IndicatorMenu`).
    kind: 'vnindex',
    short: 'VNINDEX',
    placement: 'pane',
    params: [],
  },
  {
    kind: 'sma',
    short: 'SMA',
    placement: 'overlay',
    params: [length(20)],
  },
  {
    kind: 'ema',
    short: 'EMA',
    placement: 'overlay',
    params: [length(20)],
  },
  {
    kind: 'wma',
    short: 'WMA',
    placement: 'overlay',
    params: [length(20)],
  },
  {
    kind: 'bollinger',
    short: 'BB',
    placement: 'overlay',
    params: [
      length(20),
      { key: 'stdDev', min: 0.1, max: 10, step: 0.1, default: 2, integer: false },
    ],
  },
  {
    // The highest high and lowest low of the last N bars, with the midpoint between: three lines, as Bollinger's.
    kind: 'donchian',
    short: 'DC',
    placement: 'overlay',
    params: [length(20)],
  },
  {
    kind: 'vwap',
    short: 'VWAP',
    placement: 'overlay',
    params: [],
  },
  {
    // A VWAP over a sliding window of bars: no session to start from, so it reads on any interval.
    kind: 'rvwap',
    short: 'RVWAP',
    placement: 'overlay',
    params: [length(50)],
  },
  {
    kind: 'rsi',
    short: 'RSI',
    placement: 'pane',
    // The oversold and overbought levels are drawn as the thick lines and bound the shaded zones (see `rsiLevels`).
    params: [
      length(14, 200),
      { key: 'oversold', min: 0, max: 100, step: 1, default: 30, integer: true },
      { key: 'overbought', min: 0, max: 100, step: 1, default: 70, integer: true },
    ],
  },
  {
    kind: 'macd',
    short: 'MACD',
    placement: 'pane',
    params: [
      { key: 'fast', min: 1, max: 200, step: 1, default: 12, integer: true },
      { key: 'slow', min: 2, max: 400, step: 1, default: 26, integer: true },
      { key: 'signal', min: 1, max: 200, step: 1, default: 9, integer: true },
    ],
  },
  {
    kind: 'stochastic',
    short: 'Stoch',
    placement: 'pane',
    params: [
      length(14, 200),
      { key: 'smoothK', min: 1, max: 50, step: 1, default: 3, integer: true },
      { key: 'smoothD', min: 1, max: 50, step: 1, default: 3, integer: true },
    ],
  },
  {
    kind: 'atr',
    short: 'ATR',
    placement: 'pane',
    params: [length(14, 200)],
  },
  {
    // The average of each bar's high-low range (on a daily chart, the average daily range), in the price or in per cent of the low.
    kind: 'adr',
    short: 'ADR',
    placement: 'pane',
    params: [
      length(20, 200),
      { key: 'unit', min: 0, max: 1, step: 1, default: 1, integer: true, choices: ADR_UNITS },
      // A dashed line across the pane at this value, in the unit above (1.5% to begin with); 0 draws none.
      { key: 'refLine', min: 0, max: 1000, step: 0.1, default: 1.5, integer: false },
    ],
  },
  {
    // Wilder's directional movement: the ADX (trend strength, 0 to 100) with +DI and -DI (the pull up and the pull down). Guide at 25.
    kind: 'adx',
    short: 'ADX',
    placement: 'pane',
    params: [
      length(14, 200),
      { key: 'showAdx', min: 0, max: 1, step: 1, default: 1, integer: true, toggle: true },
      { key: 'showPlusDi', min: 0, max: 1, step: 1, default: 1, integer: true, toggle: true },
      { key: 'showMinusDi', min: 0, max: 1, step: 1, default: 1, integer: true, toggle: true },
    ],
  },
  {
    kind: 'obv',
    short: 'OBV',
    placement: 'pane',
    params: [],
  },
  {
    // O'Neil's raw relative-strength score, in percent (see `relative-strength.ts`). No settings: its windows are O'Neil's.
    kind: 'oneilRs',
    short: "O'Neil RS",
    placement: 'pane',
    params: [],
  },
  {
    // The stock's return over the period less VN-Index's, in percent points; the index is read on the chart's own interval.
    kind: 'vnindexRs',
    short: 'VN-Index RS',
    placement: 'pane',
    params: [length(126, 504)],
  },
  {
    // The stock's place among its sector's (or its supersector's) stocks on O'Neil's relative strength, 0 to 100. The gateway keeps it
    // after each session's close, so the pane is drawn on daily charts only (see `drawnOn`). Guide lines at 20 and 80, as the stochastic's.
    kind: 'sectorRank',
    short: 'Sector rank',
    placement: 'pane',
    params: [{ key: 'level', min: 0, max: 1, step: 1, default: 0, integer: true, choices: SECTOR_RANK_LEVELS }],
  },
  {
    // The market-wide rank: the stock's place among every scored Vietnamese stock on its O'Neil relative strength, 0 to 100.
    kind: 'relativeStrengthRank',
    short: 'Relative Strength',
    placement: 'pane',
    params: [],
  },
  {
    // The levels the breakout and near-level rules detect, drawn as they stood bar by bar, with the swings they come from.
    kind: 'levels',
    short: 'Levels',
    placement: 'overlay',
    params: [
      { key: 'strength', min: 1, max: 30, step: 1, default: 5, integer: true },
      { key: 'touches', min: 2, max: 12, step: 1, default: 3, integer: true },
      { key: 'tolerancePct', min: 0.1, max: 10, step: 0.1, default: 1, integer: false },
      { key: 'lookback', min: 10, max: 750, step: 1, default: 120, integer: true },
    ],
  },
  {
    // A trailing stop for a long position: the close less a multiple of the ATR, which only ever moves up
    // until the price closes through it. Drawn in red (see `ATR_STOP_COLOR`).
    kind: 'atrStop',
    short: 'ATR Stop',
    placement: 'overlay',
    params: [length(14, 200), { key: 'multiplier', min: 0.1, max: 20, step: 0.1, default: 2, integer: false }],
  },
  {
    // Ichimoku Kinko Hyo: the conversion and base lines, the two leading spans drawn ahead of the price with the cloud between
    // them, and the lagging span drawn behind. Its lines have colours of their own (see `ichimokuColors`).
    kind: 'ichimoku',
    short: 'Ichimoku',
    placement: 'overlay',
    params: [
      { key: 'tenkan', min: 1, max: 200, step: 1, default: 9, integer: true },
      { key: 'kijun', min: 1, max: 400, step: 1, default: 26, integer: true },
      { key: 'senkou', min: 1, max: 600, step: 1, default: 52, integer: true },
      { key: 'displacement', min: 1, max: 200, step: 1, default: 26, integer: true },
    ],
  },
  // Volume profiles: how much traded at each price, as a histogram on the price pane (see `profileKinds`). They have no line, so
  // they are drawn by a primitive of their own and take their colours from the theme.
  {
    // The profile of the bars in view, at the left or the right edge of the chart (the left by default); it follows every pan and zoom.
    kind: 'vrvp',
    short: 'VRVP',
    placement: 'overlay',
    params: [...profileParams(), { key: 'width', min: 5, max: 90, step: 1, default: 25, integer: true }, ...profileLookParams(), vrvpSideParam()],
  },
  {
    // One profile per day, drawn at the day's start. On intraday charts only.
    kind: 'dailyVp',
    short: 'Daily VP',
    placement: 'overlay',
    params: [...profileParams(), ...profileLookParams()],
  },
  {
    // One profile per week. On the daily chart only.
    kind: 'weeklyVp',
    short: 'Weekly VP',
    placement: 'overlay',
    params: [...profileParams(), ...profileLookParams()],
  },
  {
    // One profile per month. On the daily and weekly charts only.
    kind: 'monthlyVp',
    short: 'Monthly VP',
    placement: 'overlay',
    params: [...profileParams(), ...profileLookParams()],
  },
  {
    // The volume of each bar, with its moving average. Hybrid: under the candles on the price chart (the default, with a pill in the
    // row of indicators) or in a pane of its own (see `hasPane`). Every chart has one, which can be hidden but not removed.
    kind: 'volume',
    short: 'Volume',
    placement: 'overlay',
    params: [
      { key: 'average', min: 1, max: 500, step: 1, default: 20, integer: true },
      { key: 'showAverage', min: 0, max: 1, step: 1, default: 1, integer: true, toggle: true },
      { key: 'mode', min: 0, max: 1, step: 1, default: 0, integer: true, choices: VOLUME_MODES },
    ],
  },
  {
    // Paints a bar in a much brighter colour when its close moved far from the previous close and its volume is heavy (see `strong-bar.ts`). It draws nothing of its
    // own: it recolours the candles, in the two colours the reader picks (see `IndicatorStyle.upColor`).
    kind: 'strongBar',
    short: 'Strong bar',
    placement: 'overlay',
    params: [
      { key: 'bodyPct', min: 0.1, max: 50, step: 0.1, default: 5, integer: false },
      { key: 'volumeRatio', min: 10, max: 1000, step: 10, default: 150, integer: true },
      { key: 'average', min: 1, max: 500, step: 1, default: 20, integer: true },
    ],
  },
];

/** The settings every volume profile has: how many price bands, and how much of the volume the value area holds. */
function profileParams(): IndicatorParamSpec[] {
  return [
    { key: 'rows', min: 4, max: 200, step: 1, default: 24, integer: true },
    { key: 'valueArea', min: 10, max: 100, step: 1, default: 70, integer: true },
  ];
}

/**
 * How opaque a profile's bars are, in %: the value area's bands at this, the bands outside it at about half of it (see
 * `profileAlphas`). It comes last among a profile's settings so a cookie saved before it existed still reads the same.
 */
function profileLookParams(): IndicatorParamSpec[] {
  return [
    { key: 'opacity', min: 5, max: 100, step: 1, default: 50, integer: true },
    // Whether the price bands (the histogram), the point of control and the value area's edges are drawn: all are, until switched off.
    { key: 'showBands', min: 0, max: 1, step: 1, default: 1, integer: true, toggle: true },
    { key: 'showPoc', min: 0, max: 1, step: 1, default: 1, integer: true, toggle: true },
    // The value area's two dashed edges.
    { key: 'showValueArea', min: 0, max: 1, step: 1, default: 1, integer: true, toggle: true },
  ];
}

function vrvpSideParam(): IndicatorParamSpec {
  return { key: 'side', min: 0, max: 1, step: 1, default: 0, integer: true, choices: VRVP_SIDES };
}

/**
 * The settings that are how a profile looks, not what it measures, and the sector rank's level (which its readout names, as the
 * pane's own label would otherwise show it as a bare number): the label leaves them out.
 */
const LOOK_PARAM_KEYS: readonly IndicatorParamKey[] = ['opacity', 'showBands', 'showPoc', 'showValueArea', 'side', 'showAverage', 'refLine', 'showAdx', 'showPlusDi', 'showMinusDi', 'mode', 'oversold', 'overbought', 'level'];

/** The ICB level a sector rank pane reads: 2 the supersector, else 3 the sector. */
export function sectorRankLevel(params: Record<string, number>): 2 | 3 {
  return params.level === 1 ? 2 : 3;
}

/**
 * Whether an indicator is drawn on a chart at this interval. The sector rank is worked out once a session, after its close, so it is
 * drawn on daily charts only, and an intraday or weekly chart leaves its pane out rather than drawing another interval's ranks.
 */
export function drawnOn(kind: IndicatorKind, interval: Interval): boolean {
  // The sector ranks are kept for each session: a daily bar is one, and a weekly or monthly bar is read at its last one.
  return (kind !== 'sectorRank' && kind !== 'relativeStrengthRank') || interval === '1d' || interval === '1w' || interval === '1M';
}

/** The indicators drawn as a volume profile, not as lines. */
export const PROFILE_KINDS = ['vrvp', 'dailyVp', 'weeklyVp', 'monthlyVp'] as const satisfies readonly IndicatorKind[];
export type ProfileKind = (typeof PROFILE_KINDS)[number];

export function isProfileKind(kind: IndicatorKind): kind is ProfileKind {
  return (PROFILE_KINDS as readonly string[]).includes(kind);
}

/**
 * Whether VWAP means anything on bars this long. It restarts each session, so on a daily or longer bar it would be the one bar's
 * typical price, and the chart draws nothing rather than a line that looks like an average and is not. `barMs` is the bar's length.
 */
export function vwapShownOn(barMs: number): boolean {
  return barMs > 0 && barMs < 86_400_000;
}

/** The point of control's line on every volume profile: red, whatever the theme. */
export const POC_COLOR = '#ef4444';

/** The ATR Stop's line: red, whatever its place among the overlays, since it marks where to get out. */
export const ATR_STOP_COLOR = '#ef4444';

/** Keeps the chart readable and the saved settings small. */
export const MAX_INDICATORS = 10;

const BY_KIND = new Map(INDICATORS.map((d) => [d.kind, d]));

export function indicatorDefinition(kind: IndicatorKind): IndicatorDefinition {
  return BY_KIND.get(kind)!;
}

export function isIndicatorKind(value: unknown): value is IndicatorKind {
  return typeof value === 'string' && BY_KIND.has(value as IndicatorKind);
}

// ------------------------------------------------------------------ how a line looks

export const LINE_DASHES = ['solid', 'dashed', 'dotted'] as const;
export type LineDash = (typeof LINE_DASHES)[number];
export const LINE_WIDTHS = [1, 2, 3, 4] as const;

/** Every line-based indicator is thin and solid until the reader says otherwise. */
export const DEFAULT_LINE_WIDTH = 1;
export const DEFAULT_LINE_DASH: LineDash = 'solid';

/** The VN-Index pane's three averages: their default bar counts, in order. Their settings are kept in `IndicatorStyle.averages`. */
export const VN_AVERAGE_PERIODS = [20, 50, 200] as const;
/** The longest average a reader can set, in bars: the same limit as the other moving averages'. */
export const VN_AVERAGE_MAX_PERIOD = 500;
export const VN_AVERAGE_TYPES = ['sma', 'ema'] as const;
export type VnAverageType = (typeof VN_AVERAGE_TYPES)[number];
/** Each average's colour until the reader picks one: amber, cyan, violet. */
export const VN_AVERAGE_COLORS = ['#f59e0b', '#06b6d4', '#8b5cf6'] as const;
/** The averages are exponential unless the reader picks simple ones. */
export const VN_AVERAGE_DEFAULT_TYPE: VnAverageType = 'ema';

/** One of the VN-Index pane's averages, as the reader set it. Any part that is absent is the default. */
export interface VnAverageStyle {
  /** Bars averaged: a whole number from 1 to `VN_AVERAGE_MAX_PERIOD`. */
  period?: number;
  type?: VnAverageType;
  color?: string;
  width?: number;
  /** Not drawn; kept on the pane, so it can be shown again. */
  hidden?: boolean;
}

/** One of the VN-Index pane's averages with every part filled in. */
export interface ResolvedVnAverage {
  period: number;
  type: VnAverageType;
  color: string;
  width: number;
  hidden: boolean;
}

/** The three averages of the VN-Index pane, each part its setting or the default (20, 50 and 200 bars). */
export function vnAverages(style: IndicatorStyle | undefined): ResolvedVnAverage[] {
  return VN_AVERAGE_PERIODS.map((defaultPeriod, i) => {
    const set = style?.averages?.[i];
    return {
      period: set?.period ?? defaultPeriod,
      type: set?.type ?? VN_AVERAGE_DEFAULT_TYPE,
      color: set?.color ?? VN_AVERAGE_COLORS[i]!,
      width: set?.width ?? DEFAULT_LINE_WIDTH,
      hidden: set?.hidden ?? false,
    };
  });
}

/**
 * The style to keep for the VN-Index pane's averages: undefined when every one is at its default, so a reset leaves nothing behind.
 */
export function vnAverageStyle(averages: readonly ResolvedVnAverage[]): IndicatorStyle | undefined {
  // Only the parts that differ from the defaults are kept, so a colour the chart picks is not frozen into the settings.
  const set = averages.map((a, i): VnAverageStyle => {
    const out: VnAverageStyle = {};
    if (a.period !== VN_AVERAGE_PERIODS[i]) out.period = a.period;
    if (a.type !== VN_AVERAGE_DEFAULT_TYPE) out.type = a.type;
    if (a.color !== VN_AVERAGE_COLORS[i]) out.color = a.color;
    if (a.width !== DEFAULT_LINE_WIDTH) out.width = a.width;
    if (a.hidden) out.hidden = true;
    return out;
  });
  if (set.every((a) => Object.keys(a).length === 0)) return undefined;
  return sanitizeStyle({ averages: set });
}

/**
 * How an indicator's line looks, where the reader has chosen. Any part that is absent is the default: the colour the chart picks,
 * a thin line, a solid one. Only the single-colour line indicators have one (see `hasLineStyle`).
 */
export interface IndicatorStyle {
  /** `#rrggbb`, lower case. */
  color?: string;
  width?: number;
  dash?: LineDash;
  /** RSI only: the levels drawn across its pane, whole numbers 0 to 100. Absent means the oversold level, 50 and the overbought level. */
  levels?: number[];
  /** RSI only: the shading of the oversold zone and of the overbought zone, `#rrggbb`. */
  lowColor?: string;
  highColor?: string;
  /** VN-Index pane only: its 20, 50 and 200 bar averages, in that order. Absent or missing entries mean the defaults. */
  averages?: VnAverageStyle[];
  /** Strong bar only: the colour of a strong rising bar and of a strong falling one, `#rrggbb`. */
  upColor?: string;
  downColor?: string;
}

/**
 * The colours a new line on the price chart is picked from, in order: the five the chart has always used first, then five more
 * that stay apart from them and from the red the ATR Stop keeps for itself.
 */
export const LINE_PALETTE = [
  '#8b5cf6',
  '#f59e0b',
  '#06b6d4',
  '#ec4899',
  '#84cc16',
  '#3b82f6',
  '#f97316',
  '#14b8a6',
  '#a855f7',
  '#eab308',
] as const;

/** The colours an overlay was given by its place among the overlays, before a colour could be chosen: the first five. */
const POSITIONAL_PALETTE = LINE_PALETTE.slice(0, 5);

/** The indicators drawn as a single line of one colour: the ones a colour, a thickness and a line style can be chosen for. */
const LINE_KINDS: readonly IndicatorKind[] = ['sma', 'ema', 'wma', 'bollinger', 'donchian', 'vwap', 'rvwap', 'atrStop', 'rsi', 'macd', 'stochastic', 'atr', 'adr', 'adx', 'obv', 'oneilRs', 'relativeStrengthRank', 'vnindexRs', 'sectorRank'];

export function hasLineStyle(kind: IndicatorKind): boolean {
  return LINE_KINDS.includes(kind);
}

/** An overlay line the price chart colours itself: the ones whose colours have to stand apart from each other. */
export function isColoredOverlay(kind: IndicatorKind): boolean {
  return hasLineStyle(kind) && indicatorDefinition(kind).placement === 'overlay';
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** A style from anywhere untrusted, kept to what is valid; undefined when nothing is set. */
export function sanitizeStyle(raw: unknown): IndicatorStyle | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { color, width, dash } = raw as Record<string, unknown>;
  const style: IndicatorStyle = {};
  if (typeof color === 'string' && HEX_COLOR.test(color)) style.color = color.toLowerCase();
  if (typeof width === 'number' && Number.isInteger(width) && width >= 1 && width <= 4) style.width = width;
  if (typeof dash === 'string' && (LINE_DASHES as readonly string[]).includes(dash)) style.dash = dash as LineDash;
  const { levels, lowColor, highColor, averages } = raw as Record<string, unknown>;
  if (Array.isArray(levels)) style.levels = cleanLevels(levels);
  if (typeof lowColor === 'string' && HEX_COLOR.test(lowColor)) style.lowColor = lowColor.toLowerCase();
  if (typeof highColor === 'string' && HEX_COLOR.test(highColor)) style.highColor = highColor.toLowerCase();
  const { upColor, downColor } = raw as Record<string, unknown>;
  if (typeof upColor === 'string' && HEX_COLOR.test(upColor)) style.upColor = upColor.toLowerCase();
  if (typeof downColor === 'string' && HEX_COLOR.test(downColor)) style.downColor = downColor.toLowerCase();
  if (Array.isArray(averages)) {
    const list = VN_AVERAGE_PERIODS.map((_, i) => sanitizeVnAverage(averages[i]));
    if (list.some((a) => Object.keys(a).length > 0)) style.averages = list;
  }
  return Object.keys(style).length > 0 ? style : undefined;
}

/** One VN-Index average from anywhere untrusted: each part kept if valid, the rest left to the default. */
function sanitizeVnAverage(raw: unknown): VnAverageStyle {
  if (typeof raw !== 'object' || raw === null) return {};
  const { period, type, color, width, hidden } = raw as Record<string, unknown>;
  const out: VnAverageStyle = {};
  if (typeof period === 'number' && Number.isInteger(period) && period >= 1 && period <= VN_AVERAGE_MAX_PERIOD) out.period = period;
  if (typeof type === 'string' && (VN_AVERAGE_TYPES as readonly string[]).includes(type)) out.type = type as VnAverageType;
  if (typeof color === 'string' && HEX_COLOR.test(color)) out.color = color.toLowerCase();
  if (typeof width === 'number' && Number.isInteger(width) && width >= 1 && width <= 4) out.width = width;
  if (hidden === true) out.hidden = true;
  return out;
}

const MAX_LEVELS = 8;

/** Levels kept to whole numbers 0 to 100, each once, in order, and no more than a pane can hold. */
function cleanLevels(raw: readonly unknown[]): number[] {
  const levels = raw.filter((v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100);
  return [...new Set(levels)].sort((a, b) => a - b).slice(0, MAX_LEVELS);
}

/** "30, 50, 70" as levels; null when something in it is not a whole number 0 to 100, or there are too many. */
export function parseLevels(text: string): number[] | null {
  const parts = text.split(/[,;\s]+/).filter((part) => part !== '');
  if (parts.length > MAX_LEVELS) return null;
  const numbers = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN));
  if (numbers.some((n) => !(n >= 0 && n <= 100))) return null;
  return cleanLevels(numbers);
}

export function formatLevels(levels: readonly number[]): string {
  return levels.join(',');
}

/** The shading of the RSI's oversold zone (below the oversold level) and overbought zone (above the overbought level) unless changed. */
export const RSI_ZONE_COLORS = { low: '#ef4444', high: '#22c55e' } as const;

/** The levels an RSI is drawn with when none are listed: the oversold level, the middle, the overbought level. */
export function defaultRsiLevels(params: Record<string, number>): number[] {
  return [params.oversold ?? 30, 50, params.overbought ?? 70];
}

/**
 * The lines drawn across an RSI pane: the listed levels plus the oversold and overbought levels, in order, each once. The oversold
 * and overbought ones are the thick ones, the rest thin.
 */
export function rsiLevels(params: Record<string, number>, style: IndicatorStyle | undefined): { value: number; thick: boolean }[] {
  const oversold = params.oversold ?? 30;
  const overbought = params.overbought ?? 70;
  const all = [...new Set([...(style?.levels ?? defaultRsiLevels(params)), oversold, overbought])].sort((a, b) => a - b);
  return all.map((value) => ({ value, thick: value === oversold || value === overbought }));
}

/** The shaded zones of an RSI pane as price ranges: 0 up to the oversold level, the overbought level up to 100. */
export function rsiZones(params: Record<string, number>, style: IndicatorStyle | undefined): { from: number; to: number; color: string }[] {
  return [
    { from: 0, to: params.oversold ?? 30, color: style?.lowColor ?? RSI_ZONE_COLORS.low },
    { from: params.overbought ?? 70, to: 100, color: style?.highColor ?? RSI_ZONE_COLORS.high },
  ];
}

/** lightweight-charts' LineStyle numbers: Solid 0, Dotted 1, Dashed 2. */
export function lineStyleNumber(dash: LineDash | undefined): 0 | 1 | 2 {
  return dash === 'dotted' ? 1 : dash === 'dashed' ? 2 : 0;
}

/** The options a line series is drawn with: the reader's colour, thickness and style, else the defaults and `fallbackColor`. */
export function lineOptions(style: IndicatorStyle | undefined, fallbackColor: string): { color: string; lineWidth: 1 | 2 | 3 | 4; lineStyle: 0 | 1 | 2 } {
  return {
    color: style?.color ?? fallbackColor,
    lineWidth: (style?.width ?? DEFAULT_LINE_WIDTH) as 1 | 2 | 3 | 4,
    lineStyle: lineStyleNumber(style?.dash ?? DEFAULT_LINE_DASH),
  };
}

/** The colour an overlay is drawn in when its style names none: red for the ATR Stop, else by its place among the overlays. */
export function overlayDefaultColor(kind: IndicatorKind, position: number): string {
  return kind === 'atrStop' ? ATR_STOP_COLOR : POSITIONAL_PALETTE[position % POSITIONAL_PALETTE.length]!;
}

/**
 * The colour a line indicator's pill is written in: the one its line is drawn in on the price chart (the reader's, else the one its
 * place among the overlays gives it), so the pill and its line are told apart from the others by the same colour. Undefined for
 * the indicators with no single line colour (Ichimoku, the key levels, the profiles, the volume) and for those in a pane.
 */
export function pillTextColor(list: readonly IndicatorSetting[], indicator: IndicatorSetting): string | undefined {
  if (!isColoredOverlay(indicator.kind)) return undefined;
  const position = list.filter((i) => isOverlay(i.kind)).indexOf(indicator);
  return indicator.style?.color ?? (position >= 0 ? overlayDefaultColor(indicator.kind, position) : undefined);
}

/**
 * The colour for a line indicator being added: the first in the palette that no coloured overlay already on the chart is drawn in,
 * so a new line stands out from the others. The colours in use are the ones chosen and the ones the overlays are given by position.
 * With every colour taken it is the one used least, so the colours spread evenly.
 */
export function pickIndicatorColor(existing: readonly IndicatorSetting[]): string {
  const used = new Map<string, number>();
  existing
    .filter((i) => isColoredOverlay(i.kind))
    .forEach((indicator, position) => {
      const color = indicator.style?.color ?? overlayDefaultColor(indicator.kind, position);
      used.set(color, (used.get(color) ?? 0) + 1);
    });
  const free = LINE_PALETTE.find((color) => !used.has(color));
  if (free) return free;
  return [...LINE_PALETTE].sort((a, b) => (used.get(a) ?? 0) - (used.get(b) ?? 0))[0]!;
}

/** An indicator as saved: what it is, how it is set, how its line looks, and whether it is shown. */
export interface IndicatorSetting {
  kind: IndicatorKind;
  params: Record<string, number>;
  /** The reader's colour, thickness and line style; absent when they have chosen none. */
  style?: IndicatorStyle;
  /** Toggled off: kept on the chart's list, but not drawn. Absent means shown. */
  hidden?: boolean;
  /**
   * A pane indicator drawn above the price chart rather than below it. Absent means below. Only the indicators with a pane of their
   * own have it; where one sits among the others of its side is the order of the list.
   */
  above?: boolean;
  /** The timeframe groups it is drawn on. Absent means every timeframe. */
  visible?: TimeframeGroup[];
}

/** An indicator on a chart: a setting plus an id that is stable while it is shown. */
export interface IndicatorInstance extends IndicatorSetting {
  id: string;
}

export function defaultParams(kind: IndicatorKind): Record<string, number> {
  return Object.fromEntries(indicatorDefinition(kind).params.map((p) => [p.key, p.default]));
}

/**
 * Why a set of parameters cannot be used, or null if it can. Used by the edit
 * dialog, so a bad value is explained instead of silently corrected.
 */
/** What is wrong with a set of parameters; the UI words it in the user's language. */
export type ParamsProblem =
  | { code: 'notNumber' | 'notInteger'; param: IndicatorParamKey }
  | { code: 'outOfRange'; param: IndicatorParamKey; min: number; max: number }
  | { code: 'fastNotShorter' }
  | { code: 'oversoldNotBelow' }
  | { code: 'badLevels' };

export function paramsError(kind: IndicatorKind, params: Record<string, number>): ParamsProblem | null {
  for (const spec of indicatorDefinition(kind).params) {
    const value = params[spec.key];
    if (value === undefined || !Number.isFinite(value)) return { code: 'notNumber', param: spec.key };
    if (spec.integer && !Number.isInteger(value)) return { code: 'notInteger', param: spec.key };
    if (value < spec.min || value > spec.max) {
      return { code: 'outOfRange', param: spec.key, min: spec.min, max: spec.max };
    }
  }
  if (kind === 'macd' && params.fast! >= params.slow!) return { code: 'fastNotShorter' };
  if (kind === 'rsi' && params.oversold! >= params.overbought!) return { code: 'oversoldNotBelow' };
  return null;
}

/**
 * Parameters from anywhere untrusted (saved settings, a cookie), made safe:
 * each value falls back to its default when missing or out of range. A set
 * that is still invalid as a whole goes back to the defaults entirely.
 */
export function sanitizeParams(kind: IndicatorKind, raw: unknown): Record<string, number> {
  const input = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const params: Record<string, number> = {};
  for (const spec of indicatorDefinition(kind).params) {
    const value = typeof input[spec.key] === 'number' ? (input[spec.key] as number) : Number.NaN;
    const ok =
      Number.isFinite(value) &&
      value >= spec.min &&
      value <= spec.max &&
      (!spec.integer || Number.isInteger(value));
    params[spec.key] = ok ? value : spec.default;
  }
  return paramsError(kind, params) === null ? params : defaultParams(kind);
}

/** "SMA 20", "BB 20 2", "MACD 12 26 9", "VWAP". */
export function indicatorLabel(setting: IndicatorSetting): string {
  const definition = indicatorDefinition(setting.kind);
  // How a profile looks (its opacity, whether its bands and point of control show) is not what it measures: the label leaves it out.
  const values = definition.params.filter((p) => !LOOK_PARAM_KEYS.includes(p.key)).map((p) => setting.params[p.key] ?? p.default);
  return [definition.short, ...values].join(' ');
}

/**
 * The fixed indicator ids saved before indicators took parameters. Settings
 * saved then are translated on read, so nobody loses their chart setup.
 */
export const LEGACY_INDICATOR_IDS: Record<string, IndicatorSetting> = {
  'sma-20': { kind: 'sma', params: { period: 20 } },
  'sma-50': { kind: 'sma', params: { period: 50 } },
  'ema-20': { kind: 'ema', params: { period: 20 } },
  'bollinger-20': { kind: 'bollinger', params: { period: 20, stdDev: 2 } },
  vwap: { kind: 'vwap', params: {} },
  rsi: { kind: 'rsi', params: { period: 14, oversold: 30, overbought: 70 } },
  macd: { kind: 'macd', params: { fast: 12, slow: 26, signal: 9 } },
};

/**
 * Whether an indicator has a pane of its own (RSI, MACD, …) rather than being drawn over the price. The volume is the one that
 * can be either: embedded under the candles unless its mode says a pane.
 */
export function hasPane(indicator: { kind: IndicatorKind; params: Record<string, number> }): boolean {
  if (indicator.kind === 'volume') return indicator.params.mode === 1;
  return indicatorDefinition(indicator.kind).placement === 'pane';
}

/** An indicator drawn over the price as lines or bands, named by a pill: not a pane, and not the volume, which has no line to colour. */
export function isOverlay(kind: IndicatorKind): boolean {
  return kind !== 'volume' && indicatorDefinition(kind).placement === 'overlay';
}

/** The indicators a reader adds and counts toward the limit: every one but the volume, which each chart has. */
export function countAddable(list: readonly { kind: IndicatorKind }[]): number {
  return list.filter((i) => i.kind !== 'volume').length;
}

/** The list with exactly one volume indicator: the first one it had, else the default one in front (shown, embedded, 20-bar average). */
export function withVolume<T extends IndicatorSetting>(list: readonly T[], make: () => T): T[] {
  const first = list.find((i) => i.kind === 'volume');
  const others = list.filter((i) => i.kind !== 'volume');
  if (!first) return [make(), ...others];
  const at = list.indexOf(first);
  return [...list.slice(0, at).filter((i) => i.kind !== 'volume'), first, ...list.slice(at + 1).filter((i) => i.kind !== 'volume')];
}

/** What the price chart draws of the volume: whether the bars sit under the candles, and the average's length if it is drawn there. */
export function embeddedVolume(list: readonly IndicatorSetting[], interval?: Interval): { bars: boolean; average: number | null } {
  const volume = list.find((i) => i.kind === 'volume');
  // A chart that does not list the volume (the diary's, a trade's) shows its bars, as every chart did.
  if (!volume) return { bars: true, average: null };
  // Off at this timeframe, the volume is not drawn at all.
  if (volume.hidden || hasPane(volume) || (interval !== undefined && !shownAt(volume.visible, interval))) return { bars: false, average: null };
  return { bars: true, average: volume.params.showAverage === 0 ? null : (volume.params.average ?? 20) };
}

/**
 * Moves a pane one place up or down among the panes and the price chart. The panes above the price chart, in the list's order, then
 * the price chart, then the panes below it make one column; a pane swaps places with its neighbour in it, and so can step over the
 * price chart, from the first below to the last above and back. The list comes back with the indicators that are not panes where
 * they were, the panes in their new order, and the `above` flags to match; the same list when the pane cannot move that way.
 */
export function movePane<T extends IndicatorSetting & { id: string }>(list: readonly T[], id: string, direction: 'up' | 'down'): T[] {
  const panes = list.filter(hasPane);
  const column: (T | null)[] = [...panes.filter((i) => i.above), null, ...panes.filter((i) => !i.above)];
  const from = column.findIndex((entry) => entry?.id === id);
  const to = direction === 'up' ? from - 1 : from + 1;
  if (from < 0 || to < 0 || to >= column.length) return [...list];
  [column[from], column[to]] = [column[to]!, column[from]!];
  const priceAt = column.indexOf(null);
  const moved = column.flatMap((entry, position) => {
    if (!entry) return [];
    const { above: _old, ...rest } = entry;
    return [(position < priceAt ? { ...rest, above: true } : rest) as T];
  });
  let next = 0;
  return list.map((entry) => (hasPane(entry) ? moved[next++]! : entry));
}
