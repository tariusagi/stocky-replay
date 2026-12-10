import type { TradingCosts } from '@stocky/db/pure';
import { INTERVALS, type Interval, alignToInterval, intervalToMs } from '@stocky/core';
import { VIETNAM_OFFSET_MS, VIETNAM_TIME_ZONE } from './vietnam-time';

/** Bars of history kept behind a start, so indicators have something to warm up on. */
export const REPLAY_WARMUP_BARS = 300;

/** The latest a replay may start: this far back from today. */
export const REPLAY_MIN_AGE_MS = 90 * 86_400_000;

export const DEFAULT_REPLAY_BALANCE = '100000';

export type ReplayFillMode = 'WORST_CASE' | 'MINUTE';

/** What the New session and Reset dialogs send. */
export interface ReplaySetup {
  initialBalance: string;
  interval: Interval;
  /** A chosen start (epoch ms), or null for a random one. */
  startTime: number | null;
  hideDates: boolean;
  fillMode: ReplayFillMode;
  /** A new session's fee and sales tax, in %; the market's usual ones if absent. */
  costs?: TradingCosts;
  /** The session's prices are shown multiplied by a random factor until it is finished (see `replay-price-scale`). */
  obscurePrice?: boolean;
  /**
   * Start where RSI(14) is above or below a level (see `replay-rsi-start`): a random start is drawn among such bars, and a chosen one moves
   * on to the first bar from it that is. Absent when the start is not asked to meet one.
   */
  rsiStart?: { op: 'above' | 'below'; value: number };
  /** With a random start: the years of bars that must follow it (2 to 10; 5 when absent). */
  minYears?: number;
}

/** A base a replay can play on (see `archive_bases`), and the span it covers. */
export interface ReplayBase {
  base: Interval;
  firstTime: number;
  lastTime: number;
}

/** A symbol that can be replayed, as the dialogs list it. */
export interface ReplaySymbolOption {
  id: string;
  label: string;
  firstTime: number;
  lastTime: number;
  /**
   * Finest first. Crypto has 1m throughout; Vietnamese stocks 1h for recent
   * years and 1d back to their listing. Absent means 1m over the whole span.
   */
  bases?: ReplayBase[];
}

function basesOf(symbol: Pick<ReplaySymbolOption, 'firstTime' | 'lastTime' | 'bases'>): ReplayBase[] {
  return symbol.bases ?? [{ base: '1m', firstTime: symbol.firstTime, lastTime: symbol.lastTime }];
}

/** The bases a timeframe can be played on: those no coarser than it. */
function usableBases(symbol: Pick<ReplaySymbolOption, 'firstTime' | 'lastTime' | 'bases'>, interval: Interval): ReplayBase[] {
  return basesOf(symbol).filter((b) => intervalToMs(b.base) <= intervalToMs(interval));
}

/**
 * Where a replay on this symbol and timeframe may start: after enough history
 * to warm indicators up, and at least three months before now (and before the
 * archive ends), so there is room to trade forward. Null if there is no room,
 * e.g. a minute timeframe on a stock that only has hourly bars.
 */
export function replayStartRange(
  symbol: Pick<ReplaySymbolOption, 'firstTime' | 'lastTime' | 'bases'>,
  interval: Interval,
  now = Date.now(),
): { min: number; max: number } | null {
  const bases = usableBases(symbol, interval);
  if (bases.length === 0) return null;
  const step = intervalToMs(interval);
  const first = Math.min(...bases.map((b) => b.firstTime));
  const last = Math.max(...bases.map((b) => b.lastTime));
  const min = alignToInterval(first, interval) + (REPLAY_WARMUP_BARS + 1) * step;
  const max = alignToInterval(Math.min(now - REPLAY_MIN_AGE_MS, last), interval);
  return max >= min ? { min, max } : null;
}

/**
 * The bars a replay starting at `start` plays on: the finest base no coarser
 * than the timeframe that covers the start (with a bar to spare), else the
 * coarsest usable one.
 */
export function replayBase(
  symbol: Pick<ReplaySymbolOption, 'firstTime' | 'lastTime' | 'bases'>,
  interval: Interval,
  start: number,
): Interval {
  const bases = usableBases(symbol, interval);
  const covering = bases.find((b) => b.firstTime <= start && start <= b.lastTime);
  return (covering ?? bases.at(-1) ?? { base: '1m' as Interval }).base;
}

/**
 * The timeframes a session on `base` can show: the base and every coarser one. Not the monthly one: the archive a replay reads derives
 * its timeframes up to the weekly one.
 */
export function intervalsFrom(base: Interval): Interval[] {
  return INTERVALS.filter((interval) => interval !== '1M' && intervalToMs(interval) >= intervalToMs(base));
}

/** A random start leaves at least this many years of history to play forward, unless the reader sets another (within the limits). */
export const DEFAULT_MIN_REPLAY_YEARS = 5;
export const MIN_REPLAY_YEARS = 2;
export const MAX_REPLAY_YEARS = 10;

/** The years to play forward from anywhere untrusted: a whole number within the limits, the default when it is none. */
export function sanitizeMinReplayYears(value: unknown): number {
  const years = Math.round(Number(value));
  if (value == null || value === '' || !Number.isFinite(years)) return DEFAULT_MIN_REPLAY_YEARS;
  return Math.min(MAX_REPLAY_YEARS, Math.max(MIN_REPLAY_YEARS, years));
}

/**
 * Where a random start may fall: the start range, cut back so that at least `years` (five by default) years of bars follow it (before now, and before the
 * archive ends). Null when the history is too short for that.
 */
export function randomStartRange(
  symbol: Pick<ReplaySymbolOption, 'firstTime' | 'lastTime' | 'bases'>,
  interval: Interval,
  now = Date.now(),
  years = DEFAULT_MIN_REPLAY_YEARS,
): { min: number; max: number } | null {
  const range = replayStartRange(symbol, interval, now);
  if (!range) return null;
  const last = Math.max(...usableBases(symbol, interval).map((b) => b.lastTime));
  const max = Math.min(range.max, alignToInterval(Math.min(now, last) - years * 365.25 * 86_400_000, interval));
  return max >= range.min ? { min: range.min, max } : null;
}

/** A random start in the range, on a bar boundary of the timeframe. */
export function randomReplayStart(range: { min: number; max: number }, interval: Interval): number {
  const step = intervalToMs(interval);
  const bars = Math.floor((range.max - range.min) / step);
  return range.min + Math.floor(Math.random() * (bars + 1)) * step;
}

export function isInterval(value: unknown): value is Interval {
  return typeof value === 'string' && (INTERVALS as readonly string[]).includes(value);
}

const DATE_TIME_OPTIONS: Intl.DateTimeFormatOptions = {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: VIETNAM_TIME_ZONE,
};

const DATE_TIME = new Intl.DateTimeFormat('en-GB', DATE_TIME_OPTIONS);

const LOCALE_DATE_TIME = new Map<string, Intl.DateTimeFormat>();

/**
 * "12 Mar 2023, 09:00" in Vietnam time: the replay clock runs on it. With `locale`
 * ('en' or 'vi'), in that interface language.
 */
export function formatReplayTime(time: number, locale?: string): string {
  if (!locale || locale === 'en') return DATE_TIME.format(time);
  let format = LOCALE_DATE_TIME.get(locale);
  if (!format) {
    format = new Intl.DateTimeFormat(locale === 'vi' ? 'vi-VN' : locale, DATE_TIME_OPTIONS);
    LOCALE_DATE_TIME.set(locale, format);
  }
  return format.format(time);
}

/** `YYYY-MM-DDTHH:mm` for a datetime-local input, read in Vietnam time. */
export function toDateTimeInput(time: number): string {
  return new Date(time + VIETNAM_OFFSET_MS).toISOString().slice(0, 16);
}

export function fromDateTimeInput(value: string): number | null {
  const time = Date.parse(`${value}:00+07:00`);
  return Number.isFinite(time) ? time : null;
}

/** Bars replayed so far, counted on the session's starting timeframe. */
export function barsReplayed(session: { startTime: number; cursorTime: number; initialInterval: Interval }): number {
  return Math.max(0, Math.floor((session.cursorTime - session.startTime) / intervalToMs(session.initialInterval)));
}

/** The most bars a replay chart holds. */
export const MAX_REPLAY_BARS = 3_000;

/**
 * How many bars before the clock to load for a session: the usual history, plus every bar played since the start, so resuming (or changing the
 * timeframe) shows the chart as it was, not only its last stretch.
 */
export function replayHistoryBars(base: number, cursor: number, startTime: number, interval: Interval): number {
  const played = Math.max(0, Math.ceil((cursor - startTime) / intervalToMs(interval)));
  return Math.min(MAX_REPLAY_BARS, base + played);
}
