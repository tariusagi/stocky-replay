import { getTranslations, randomInt } from '@/lib/local-i18n';
import { type ExitKind, MAX_REPLAY_SESSIONS, defaultCosts, exitKind, initialReplayState, parseReplayState, sanitizeCosts, serializeReplayState } from '@stocky/db';
import { HIDDEN_SYMBOL_LABEL } from '@/lib/hidden-symbol';
import type { ClosedTradeValues } from '@/lib/closed-positions-text';
import { replayRepository } from '@/local/repository';
import { type ActionResult, parseAmount, withUser } from '@/lib/action-helpers';
import {
  type ReplayFillMode,
  type ReplaySetup,
  isInterval,
  randomReplayStart,
  randomStartRange,
  sanitizeMinReplayYears,
  replayBase,
  replayStartRange,
} from '@/lib/replay';
import { type Interval, alignToInterval, intervalToMs } from '@stocky/core';
import { type RsiStart, RSI_START_MAX_BARS, RSI_START_WARMUP_BARS, rsiStarts, sanitizeRsiStart } from '@/lib/replay-rsi-start';
import { displayTicker, priceCurrency } from '@/lib/format';
import { PRICE_SCALE_STEPS, priceScaleFromDraw, shownScale, shownState } from '@/lib/replay-price-scale';
import {
  type RandomExchange,
  isExcludedSymbol,
  parseExcludedSymbols,
  parseMinAverageVolume,
  parseRandomExchanges,
} from '@/lib/replay-exclude';

/** The most a session may start with: in dollars, or in dong for Vietnamese stocks. */
const MAX_BALANCE = { USD: 1_000_000_000, VND: 1_000_000_000_000_000 } as const;

/** A bar replay message in the user's language. */
async function say(key: string, values?: Record<string, string | number>): Promise<string> {
  return (await getTranslations('ReplayErrors'))(key as never, values);
}

/**
 * A start in `range` where RSI meets the rule: a random one among them (`picked` null), or the first from `picked` on. Null when there is
 * none. A range longer than `RSI_START_MAX_BARS` bars is read in a window of that many (a random one, or the one from `picked`), so a
 * minute timeframe over years is not read whole.
 */
async function rsiStartFor(
  symbolId: string,
  interval: Interval,
  range: { min: number; max: number },
  picked: number | null,
  rule: RsiStart,
): Promise<number | null> {
  const step = intervalToMs(interval);
  const from = picked === null ? range.min : Math.max(picked, range.min);
  const span = Math.floor((range.max - from) / step);
  if (span < 0) return null;
  let first = from;
  let last = range.max;
  if (span > RSI_START_MAX_BARS) {
    if (picked === null) first = from + randomInt(span - RSI_START_MAX_BARS + 1) * step;
    last = first + RSI_START_MAX_BARS * step;
  }
  const bars = await replayRepository.bars(symbolId, interval, first - (RSI_START_WARMUP_BARS + 1) * step, last);
  const starts = rsiStarts(bars, step, { min: first, max: last }, rule);
  if (starts.length === 0) return null;
  return picked === null ? starts[randomInt(starts.length)]! : starts[0]!;
}

/**
 * Checks a New session / Reset form and works out its start: the chosen one,
 * if it is on the allowed range, or a random one on it. With an RSI rule the
 * start is one where RSI meets it: a random one among them, or the first from
 * the chosen date on.
 */
async function resolveSetup(
  symbolId: string,
  setup: ReplaySetup,
  /** A start already drawn at random (with the symbol): used as it is, and the session still counts as a random start. */
  drawnStart?: number,
): Promise<
  | {
      ok: true;
      initialBalance: string;
      startTime: number;
      randomStart: boolean;
      baseInterval: Interval;
      fillMode: ReplayFillMode;
    }
  | { ok: false; error: string }
> {
  if (!isInterval(setup.interval)) return { ok: false, error: await say('pickTimeframe') };
  if (setup.fillMode !== 'WORST_CASE' && setup.fillMode !== 'MINUTE') {
    return { ok: false, error: await say('pickFillMode') };
  }
  const balance = await parseAmount(setup.initialBalance, 'initialBalance');
  if (typeof balance !== 'string') return { ok: false, error: balance.error };
  if (Number(balance) > MAX_BALANCE[priceCurrency(symbolId) === 'VND' ? 'VND' : 'USD']) {
    return { ok: false, error: await say('balanceTooBig') };
  }

  const archive = await replayRepository.archiveRange(symbolId);
  if (!archive) return { ok: false, error: await say('noArchive') };
  const range = replayStartRange(archive, setup.interval);
  if (!range) return { ok: false, error: await say('noHistory') };

  const rsiRule = setup.rsiStart == null ? null : sanitizeRsiStart(setup.rsiStart);
  if (setup.rsiStart != null && !rsiRule) return { ok: false, error: await say('badRsiStart') };

  let startTime: number;
  if (drawnStart !== undefined) {
    startTime = drawnStart;
  } else if (rsiRule) {
    let found: number | null;
    if (setup.startTime === null) {
      const random = randomStartRange(archive, setup.interval, Date.now(), sanitizeMinReplayYears(setup.minYears));
      if (!random) return { ok: false, error: await say('noRandomRoom') };
      found = await rsiStartFor(symbolId, setup.interval, random, null, rsiRule);
    } else if (!Number.isFinite(setup.startTime) || setup.startTime < range.min || setup.startTime > range.max) {
      return { ok: false, error: await say('startOutOfRange') };
    } else {
      found = await rsiStartFor(symbolId, setup.interval, range, setup.startTime, rsiRule);
    }
    if (found === null) return { ok: false, error: await say('noRsiStart') };
    startTime = found;
  } else if (setup.startTime === null) {
    // A random start leaves at least the years asked (five by default) to play forward.
    const random = randomStartRange(archive, setup.interval, Date.now(), sanitizeMinReplayYears(setup.minYears));
    if (!random) return { ok: false, error: await say('noRandomRoom') };
    startTime = randomReplayStart(random, setup.interval);
  } else if (!Number.isFinite(setup.startTime) || setup.startTime < range.min || setup.startTime > range.max) {
    return { ok: false, error: await say('startOutOfRange') };
  } else {
    startTime = setup.startTime;
  }
  // The finest bars covering the start; settling bar by bar through them only
  // means something when they are finer than the timeframe.
  const baseInterval = replayBase(archive, setup.interval, startTime);
  const fillMode = baseInterval === setup.interval ? 'WORST_CASE' : setup.fillMode;
  return { ok: true, initialBalance: balance, startTime, randomStart: setup.startTime === null || drawnStart !== undefined || rsiRule !== null, baseInterval, fillMode };
}

/** A session's price scale, drawn now when its setup hides the prices (see `replay-price-scale`); undefined when it shows them. */
function drawPriceScale(setup: { obscurePrice?: boolean }): number | undefined {
  return setup.obscurePrice === true ? priceScaleFromDraw(randomInt(PRICE_SCALE_STEPS + 1)) : undefined;
}

/** How many symbols an RSI-rule draw looks into before giving up: finding the start is the costly part. */
const MAX_RSI_SYMBOLS = 80;

/** How many starts of one symbol are tried, when the volume at the first is not what the list of qualifying starts said. */
const START_TRIES = 5;

/** What a draw found, stage by stage, so a failed one can say which filter left nothing. */
export interface DrawCounts {
  /** Stocks of the ticked exchanges in the archive. */
  onExchanges: number;
  /** Of those, the ones the typed list and the finished sessions leave. */
  afterExclusions: number;
  /** Of those, the ones with history for the timeframe, the start and the years to play forward. */
  withHistory: number;
}

function shuffled<T>(items: readonly T[]): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

/**
 * A symbol, and a start date for it, drawn at random for a hidden-symbol session: from every stock of the chosen exchanges (HOSE, HNX, UPCOM; HOSE by default) in the archive
 * (the reader's plan covering it), with history for the timeframe, an average daily volume over the 20 sessions before the start of more than the
 * chosen minimum (100,000 shares by default),
 * and, when the start is left to chance too, at least five years of bars after it. When the start was picked, it must be one the symbol has
 * history for. Drawn here, on the server, so the browser is never told which one it is. The symbols are tried in random order and, for a random
 * start, the start is drawn among those the volume allows, so a draw fails only when no stock can fit: it then says how many were left at each
 * stage. Null `pick` when nothing qualifies.
 */
async function pickRandomSymbol(
  interval: Interval,
  startTime: number | null,
  /** Tickers the reader asked to leave out ("Exclude these symbols"). */
  excluded: ReadonlySet<string> = new Set(),
  exchanges: readonly RandomExchange[] = ['HOSE'],
  minAverageVolume = 100_000,
  /** The start must be where RSI meets this: the draw looks for a symbol and a start that do. */
  rsi: RsiStart | null = null,
  /** Years of bars a random start must leave to play forward. */
  years = 5,
  /** A symbol that no exclusion applies to: the one a session being reset is on. */
  keep: string | null = null,
): Promise<{ pick: { symbolId: string; startTime: number | null } | null; counts: DrawCounts }> {
  const ranges = await replayRepository.archiveRanges();
  const counts: DrawCounts = { onExchanges: 0, afterExclusions: 0, withHistory: 0 };
  const candidates: Array<{ symbolId: string; range: { min: number; max: number } }> = [];
  for (const range of ranges) {
    if (!exchanges.some((exchange) => range.symbolId.startsWith(`${exchange}:`))) continue;
    counts.onExchanges += 1;
    if (range.symbolId !== keep && isExcludedSymbol(range.symbolId, excluded)) continue;
    counts.afterExclusions += 1;
    // With a random start, only markets with five years of history after the earliest start qualify.
    const allowed = startTime === null ? randomStartRange(range, interval, Date.now(), years) : replayStartRange(range, interval);
    if (allowed === null) continue;
    if (startTime !== null && (!Number.isFinite(startTime) || startTime < allowed.min || startTime > allowed.max)) continue;
    candidates.push({ symbolId: range.symbolId, range: allowed });
  }
  counts.withHistory = candidates.length;
  const looked = rsi ? MAX_RSI_SYMBOLS : candidates.length;
  for (const candidate of shuffled(candidates).slice(0, looked)) {
    // The starts to try for this symbol, in the order drawn: the one asked for, the one RSI finds, or random ones the volume allows.
    let starts: number[];
    if (rsi) {
      const found = await rsiStartFor(candidate.symbolId, interval, candidate.range, startTime, rsi);
      starts = found === null ? [] : [found];
    } else if (startTime !== null) {
      starts = [startTime];
    } else {
      const days = await replayRepository.startsWithVolume(candidate.symbolId, candidate.range.min, candidate.range.max, minAverageVolume);
      starts = shuffled(days)
        .slice(0, START_TRIES)
        .map((day) => Math.min(candidate.range.max, Math.max(candidate.range.min, alignToInterval(day, interval))));
    }
    for (const start of starts) {
      const volume = await replayRepository.averageDailyVolume(candidate.symbolId, start);
      if (volume === null || volume <= minAverageVolume) continue;
      return { pick: { symbolId: candidate.symbolId, startTime: startTime === null || rsi ? start : null }, counts };
    }
  }
  return { pick: null, counts };
}

/** Why a draw found nothing, in words: the first stage that left no stock, with how many each stage left. */
async function noRandomSymbolText(counts: DrawCounts): Promise<string> {
  const stage = counts.onExchanges === 0 ? 'exchanges' : counts.afterExclusions === 0 ? 'excluded' : counts.withHistory === 0 ? 'history' : 'volume';
  return (await getTranslations('ReplayErrors'))('noRandomSymbol' as never, { stage, ...counts });
}

/** The tickers a draw leaves out: those typed, and with `replayed` every ticker of the reader's finished sessions. */
async function excludedSet(userId: string, typed: string | undefined, replayed: boolean | undefined): Promise<Set<string>> {
  const set = new Set(parseExcludedSymbols(typed));
  if (replayed === true) {
    for (const id of await replayRepository.finishedSymbols(userId)) set.add(id.slice(id.indexOf(':') + 1).toUpperCase());
  }
  return set;
}

async function cleanName(raw: string): Promise<string | { error: string }> {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length === 0) return { error: await say('nameEmpty') };
  if (name.length > 60) return { error: await say('nameTooLong') };
  return name;
}

export async function createReplaySession(input: {
  name: string;
  /** What the user plans to do in this session; optional, up to 1000 characters. */
  description?: string;
  symbolId: string;
  setup: ReplaySetup;
  /** Draw a symbol at random from `symbolId`'s market and keep it hidden (N/A) until the session is finished. */
  randomSymbol?: boolean;
  /** With `randomSymbol`: tickers the draw leaves out, as typed (comma separated). */
  excludeSymbols?: string;
  /** With `randomSymbol`: also leave out every symbol of the reader's finished sessions. */
  excludeReplayed?: boolean;
  /** With `randomSymbol`: the exchanges the draw picks from (default HOSE). */
  exchanges?: string[];
  /** With `randomSymbol`: the least average daily volume in shares (default 100,000). */
  minAverageVolume?: number;
  /** The session has no Reset: it can only be played on and finished. */
  disableReset?: boolean;
}): Promise<ActionResult> {
  return withUser(async (userId) => {
    const name = await cleanName(String(input.name ?? ''));
    if (typeof name !== 'string') return { ok: false, error: name.error };
    const description = String(input.description ?? '').trim();
    if (description.length > 1000) return { ok: false, error: await say('descriptionTooLong') };
    if ((await replayRepository.count(userId)) >= MAX_REPLAY_SESSIONS) {
      return { ok: false, error: await say('tooMany', { max: MAX_REPLAY_SESSIONS }) };
    }
    const hideSymbol = input.randomSymbol === true;
    let symbolId = String(input.symbolId ?? '');
    const setup = input.setup;
    // A hidden symbol is drawn below, among the ones the plan covers; the one in the dropdown does not count then.
        let drawnStart: number | undefined;
    if (hideSymbol) {
      if (!isInterval(setup.interval)) return { ok: false, error: await say('pickTimeframe') };
      const rsi = setup.rsiStart == null ? null : sanitizeRsiStart(setup.rsiStart);
      if (setup.rsiStart != null && !rsi) return { ok: false, error: await say('badRsiStart') };
      const excluded = await excludedSet(userId, input.excludeSymbols, input.excludeReplayed);
      const { pick: picked, counts } = await pickRandomSymbol(
        setup.interval,
        setup.startTime,
        excluded,
        parseRandomExchanges(input.exchanges),
        parseMinAverageVolume(input.minAverageVolume),
        rsi,
        sanitizeMinReplayYears(setup.minYears),
      );
      if (!picked) return { ok: false, error: await noRandomSymbolText(counts) };
      symbolId = picked.symbolId;
      drawnStart = picked.startTime ?? undefined;
    }
    const resolved = await resolveSetup(symbolId, setup, drawnStart);
    if (!resolved.ok) return resolved;
    const costs = setup.costs === undefined ? defaultCosts(priceCurrency(symbolId)) : sanitizeCosts(setup.costs);
    if (!costs) return { ok: false, error: await say('badCosts') };

    const id = await replayRepository.create(userId, {
      name,
      description,
      symbolId,
      initialBalance: resolved.initialBalance,
      startTime: resolved.startTime,
      initialInterval: setup.interval,
      baseInterval: resolved.baseInterval,
      randomStart: resolved.randomStart,
      hideDates: setup.hideDates === true,
      hideSymbol,
      disableReset: input.disableReset === true,
      fillMode: resolved.fillMode,
      costs,
      state: serializeReplayState(initialReplayState(resolved.initialBalance, drawPriceScale(setup))),
    });
    return { ok: true, id };
  });
}

export async function renameReplaySession(id: string, rawName: string): Promise<ActionResult> {
  return withUser(async (userId) => {
    const name = await cleanName(String(rawName ?? ''));
    if (typeof name !== 'string') return { ok: false, error: name.error };
    try {
      await replayRepository.rename(userId, id, name);
    } catch {
      return { ok: false, error: await say('notFound') };
    }
    return { ok: true, message: await say('renamed') };
  });
}

/** Sets an unfinished session's description: up to 1000 characters, lines kept, empty to clear it. */
export async function describeReplaySession(id: string, rawDescription: string): Promise<ActionResult> {
  return withUser(async (userId) => {
    const description = String(rawDescription ?? '').replace(/\r\n?/g, '\n').trim();
    if (description.length > 1000) return { ok: false, error: await say('descriptionTooLong') };
    try {
      await replayRepository.describe(userId, id, description);
    } catch {
      return { ok: false, error: await say('notFound') };
    }
    return { ok: true };
  });
}

export async function deleteReplaySession(id: string): Promise<ActionResult> {
  return withUser(async (userId) => {
    await replayRepository.delete(userId, id);
    return { ok: true, message: await say('deleted') };
  });
}

/**
 * Starts a session over. Its chart keeps its type and indicators. A session on a symbol drawn at random (and still hidden) is started over
 * on a new random one, drawn as a new session's is (`draw` has the options of that draw); the others keep their symbol.
 */
export async function resetReplaySession(
  id: string,
  setup: ReplaySetup,
  draw: { excludeSymbols?: string; excludeReplayed?: boolean; exchanges?: string[]; minAverageVolume?: number } = {},
): Promise<ActionResult> {
  return withUser(async (userId) => {
    const session = await replayRepository.get(userId, id);
    if (!session) return { ok: false, error: await say('notFound') };
    if (session.lockedAt) return { ok: false, error: await say('finishedNoReset') };
    if (session.disableReset) return { ok: false, error: await say('resetDisabled') };
    let symbolId = session.symbolId;
    let drawnStart: number | undefined;
    if (session.hideSymbol) {
      if (!isInterval(setup.interval)) return { ok: false, error: await say('pickTimeframe') };
      const rsi = setup.rsiStart == null ? null : sanitizeRsiStart(setup.rsiStart);
      if (setup.rsiStart != null && !rsi) return { ok: false, error: await say('badRsiStart') };
      const excluded = await excludedSet(userId, draw.excludeSymbols, draw.excludeReplayed);
      const { pick: picked, counts } = await pickRandomSymbol(
        setup.interval,
        setup.startTime,
        excluded,
        parseRandomExchanges(draw.exchanges),
        parseMinAverageVolume(draw.minAverageVolume),
        rsi,
        sanitizeMinReplayYears(setup.minYears),
        session.symbolId,
      );
      // Nothing else fits: the session stays on the symbol it has, with a new start, rather than failing the reset.
      if (picked) {
        symbolId = picked.symbolId;
        drawnStart = picked.startTime ?? undefined;
      } else if (counts.withHistory === 0 && !(await replayRepository.archiveRange(session.symbolId))) {
        return { ok: false, error: await noRandomSymbolText(counts) };
      }
    }
    const resolved = await resolveSetup(symbolId, setup, drawnStart);
    if (!resolved.ok) return resolved;
    // Still obscured after a reset: a new draw, so the new run's prices cannot be matched to the old one's.
    const obscured = parseReplayState(session.state, session.initialBalance).priceScale !== undefined;

    const chart =
      typeof session.chart === 'object' && session.chart !== null
        ? { ...(session.chart as Record<string, unknown>), interval: setup.interval }
        : null;
    const reset = await replayRepository.reset(userId, id, {
      ...(session.hideSymbol ? { symbolId } : {}),
      initialBalance: resolved.initialBalance,
      startTime: resolved.startTime,
      initialInterval: setup.interval,
      baseInterval: resolved.baseInterval,
      randomStart: resolved.randomStart,
      hideDates: setup.hideDates === true,
      fillMode: resolved.fillMode,
      state: serializeReplayState(initialReplayState(resolved.initialBalance, obscured ? drawPriceScale({ obscurePrice: true }) : undefined)),
      chart,
    });
    if (!reset) return { ok: false, error: await say('finishedNoReset') };
    return { ok: true, message: await say('reset') };
  });
}

/** Finishes a session for good: dates revealed, no more replaying or trading. */
export async function finishReplaySession(id: string): Promise<ActionResult> {
  return withUser(async (userId) => {
    const locked = await replayRepository.lock(userId, id);
    if (!locked) return { ok: false, error: await say('alreadyFinished') };
    return { ok: true, message: await say('finished') };
  });
}

/** A session's closed trades for the list's Export trades, as plain values. */
export interface ExportedReplaySession {
  id: string;
  name: string;
  /** The symbol's ticker, or N/A while a hidden symbol's session is unfinished. */
  symbol: string;
  /** Dates hidden and the session unfinished: times are given as the market time since its start. */
  hiddenDates: boolean;
  startTime: number;
  trades: Array<ClosedTradeValues & { reason: ExitKind | null }>;
}

/** The closed trades of the user's sessions picked in the list, in the order given. */
export async function exportReplayTrades(
  ids: string[],
): Promise<{ ok: true; sessions: ExportedReplaySession[] } | { ok: false; error: string }> {
  const wanted = [...new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [])].slice(0, MAX_REPLAY_SESSIONS);
  const [sessions, states] = await Promise.all([replayRepository.list(), replayRepository.states()]);
  const stateById = new Map(states.map((row) => [row.id, row.state]));
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const result: ExportedReplaySession[] = [];
  for (const id of wanted) {
    const session = byId.get(id);
    if (!session) continue;
    const unfinished = session.lockedAt === null;
    // Prices of a session still obscured are exported as they are shown, so the export does not give the real ones away.
    const parsed = parseReplayState(stateById.get(id), session.initialBalance);
    const state = shownState(parsed, shownScale(parsed.priceScale, !unfinished));
    result.push({
      id,
      name: session.name,
      symbol: session.hideSymbol && unfinished ? HIDDEN_SYMBOL_LABEL : displayTicker(session.symbolId),
      hiddenDates: session.hideDates && unfinished,
      startTime: session.startTime,
      trades: state.closed.map((p) => ({
        side: p.side,
        quantity: String(p.quantity),
        entryPrice: String(p.entryPrice),
        exitPrice: p.exitPrice === null ? null : String(p.exitPrice),
        realizedPnl: p.realizedPnl === null ? null : String(p.realizedPnl),
        openedAt: new Date(p.openedAt).getTime(),
        closedAt: p.closedAt ? new Date(p.closedAt).getTime() : null,
        idea: p.idea ?? null,
        reason: exitKind(p),
      })),
    });
  }
  return { ok: true, sessions: result };
}
