import { type Candle, type Interval, alignToInterval, intervalToMs } from '@stocky/core';
import type {
  ArchiveRange,
  NewReplaySession,
  ReplaySessionDetail,
  ReplaySessionRecord,
  ReplaySessionSave,
  ReplayWindow,
  TradingCosts,
} from '@stocky/db/pure';
import { MAX_REPLAY_SESSIONS, ReplaySessionNotFoundError } from '@stocky/db/pure';
import { loadDaily, loadIndex, loadSeries } from './pack';
import { freeName } from './session-file';
import { type StoredSession, sessionsDb } from './sessions-db';

/** Serialises the read-modify-write of a record, so two quick saves cannot lose each other's changes. */
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

function toRecord(row: StoredSession): ReplaySessionRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    reviewComment: row.reviewComment ?? null,
    symbolId: row.symbolId,
    initialBalance: row.initialBalance,
    startTime: row.startTime,
    cursorTime: row.cursorTime,
    initialInterval: row.initialInterval as Interval,
    baseInterval: row.baseInterval as Interval,
    randomStart: row.randomStart,
    hideDates: row.hideDates,
    hideSymbol: row.hideSymbol,
    disableReset: row.disableReset,
    fillMode: row.fillMode as ReplaySessionRecord['fillMode'],
    costs: { feePct: row.feePct, sellTaxPct: row.sellTaxPct },
    equity: row.equity,
    realizedPnl: row.realizedPnl,
    lockedAt: row.lockedAt === null ? null : new Date(row.lockedAt),
    createdAt: new Date(row.createdAt),
    lastActiveAt: new Date(row.lastActiveAt),
  };
}

function toDetail(row: StoredSession): ReplaySessionDetail {
  return { ...toRecord(row), state: row.state, chart: row.chart, drawings: row.drawings };
}

/**
 * The replay's data, kept in the browser: the sessions in IndexedDB, and the archive read from the pack's daily bars. It has the shape of the
 * server's repository, with the user left out (there is only one), so the screens built on that one run on it as they are.
 */
export class LocalReplayRepository {
  // ----------------------------------------------------------------- sessions

  async list(_userId?: string): Promise<ReplaySessionRecord[]> {
    const rows = await sessionsDb.all();
    return rows.sort((a, b) => b.lastActiveAt - a.lastActiveAt).map(toRecord);
  }

  /** Every session's trading document, for the list's statistics. */
  async states(_userId?: string): Promise<Array<{ id: string; state: unknown }>> {
    return (await sessionsDb.all()).map((row) => ({ id: row.id, state: row.state }));
  }

  async get(_userId: string, id: string): Promise<ReplaySessionDetail | null> {
    const row = await sessionsDb.get(id);
    return row ? toDetail(row) : null;
  }

  async count(_userId?: string): Promise<number> {
    return (await sessionsDb.all()).length;
  }

  /** The symbols of the finished sessions. */
  async finishedSymbols(_userId?: string): Promise<string[]> {
    const rows = await sessionsDb.all();
    return [...new Set(rows.filter((row) => row.lockedAt !== null).map((row) => row.symbolId))];
  }

  async create(_userId: string, input: NewReplaySession): Promise<string> {
    const id = crypto.randomUUID();
    const now = Date.now();
    const { costs, ...rest } = input;
    await sessionsDb.put({
      description: '',
      hideSymbol: false,
      disableReset: false,
      ...rest,
      id,
      reviewComment: null,
      feePct: costs?.feePct ?? 0,
      sellTaxPct: costs?.sellTaxPct ?? 0,
      cursorTime: input.startTime,
      equity: input.initialBalance,
      realizedPnl: '0',
      lockedAt: null,
      createdAt: now,
      lastActiveAt: now,
      chart: null,
      drawings: [],
    });
    return id;
  }

  /** Changes an unfinished session; throws when it is gone or finished. */
  private async change(id: string, apply: (row: StoredSession) => void): Promise<void> {
    await exclusive(async () => {
      const row = await sessionsDb.get(id);
      if (!row || row.lockedAt !== null) throw new ReplaySessionNotFoundError(id);
      apply(row);
      await sessionsDb.put(row);
    });
  }

  async rename(_userId: string, id: string, name: string): Promise<void> {
    await this.change(id, (row) => {
      row.name = name;
    });
  }

  async describe(_userId: string, id: string, description: string): Promise<void> {
    await this.change(id, (row) => {
      row.description = description;
    });
  }

  async delete(_userId: string, id: string): Promise<void> {
    await exclusive(() => sessionsDb.delete(id));
  }

  /** Saves progress. False when the session is gone or finished. */
  async save(_userId: string, id: string, patch: ReplaySessionSave): Promise<boolean> {
    try {
      await this.change(id, (row) => {
        Object.assign(row, patch, { lastActiveAt: Date.now() });
      });
      return true;
    } catch (error) {
      if (error instanceof ReplaySessionNotFoundError) return false;
      throw error;
    }
  }

  /** Starts a session over from a new start: fresh trading, no drawings, the chart on the new timeframe. */
  async reset(
    _userId: string,
    id: string,
    input: Omit<NewReplaySession, 'name' | 'description' | 'symbolId'> & { symbolId?: string; chart: Record<string, unknown> | null },
  ): Promise<boolean> {
    try {
      await this.change(id, (row) => {
        const { costs, ...rest } = input;
        Object.assign(row, rest, {
          ...(costs ? { feePct: costs.feePct, sellTaxPct: costs.sellTaxPct } : {}),
          cursorTime: input.startTime,
          equity: input.initialBalance,
          realizedPnl: '0',
          drawings: [],
          lastActiveAt: Date.now(),
        });
      });
      return true;
    } catch (error) {
      if (error instanceof ReplaySessionNotFoundError) return false;
      throw error;
    }
  }

  /** A finished session's drawings: those it had (by `keepIds`) as stored, then the `added` ones. */
  async setReviewDrawings(_userId: string, id: string, keepIds: ReadonlySet<string>, added: readonly { id: string }[]): Promise<void> {
    await exclusive(async () => {
      const row = await sessionsDb.get(id);
      if (!row || row.lockedAt === null) return;
      const stored = Array.isArray(row.drawings) ? (row.drawings as { id: string }[]) : [];
      const kept = stored.filter((drawing) => keepIds.has(drawing.id));
      const keptIds = new Set(kept.map((drawing) => drawing.id));
      row.drawings = [...kept, ...added.filter((drawing) => !keptIds.has(drawing.id))];
      await sessionsDb.put(row);
    });
  }

  /** Sets or clears a finished session's review comment. */
  async setReviewComment(_userId: string, id: string, comment: unknown | null): Promise<boolean> {
    return exclusive(async () => {
      const row = await sessionsDb.get(id);
      if (!row || row.lockedAt === null) return false;
      row.reviewComment = comment;
      await sessionsDb.put(row);
      return true;
    });
  }

  /** Finishes a session for good. */
  async lock(_userId: string, id: string): Promise<boolean> {
    return exclusive(async () => {
      const row = await sessionsDb.get(id);
      if (!row || row.lockedAt !== null) return false;
      row.lockedAt = Date.now();
      row.lastActiveAt = Date.now();
      await sessionsDb.put(row);
      return true;
    });
  }

  /** The stored rows of these sessions (all of them when none are named), for a file. */
  async rows(ids?: readonly string[]): Promise<StoredSession[]> {
    const all = await sessionsDb.all();
    const wanted = ids ? new Set(ids) : null;
    return all.filter((row) => wanted === null || wanted.has(row.id)).sort((a, b) => a.createdAt - b.createdAt);
  }

  /** Adds sessions from a file as new ones, with new ids and names that do not repeat a name in use. */
  async importRows(rows: readonly StoredSession[], skippedAlready = 0): Promise<ImportResult> {
    return exclusive(async () => {
      const existing = await sessionsDb.all();
      const taken = new Set(existing.map((row) => row.name));
      const known = new Set((await loadIndex()).symbols.map((symbol) => symbol.id));
      const result: ImportResult = { imported: 0, skipped: skippedAlready, overLimit: 0 };
      let count = existing.length;
      for (const row of rows) {
        if (!known.has(row.symbolId)) {
          result.skipped += 1;
          continue;
        }
        if (count >= MAX_REPLAY_SESSIONS) {
          result.overLimit += 1;
          continue;
        }
        const name = freeName(row.name, taken);
        taken.add(name);
        await sessionsDb.put({ ...row, id: crypto.randomUUID(), name });
        count += 1;
        result.imported += 1;
      }
      return result;
    });
  }

  // ------------------------------------------------------------------ archive

  /** The symbols that can be replayed, with how far their history reaches: daily bars only. */
  async archiveRanges(): Promise<ArchiveRange[]> {
    const index = await loadIndex();
    return index.symbols.map((symbol) => ({
      symbolId: symbol.id,
      firstTime: symbol.first,
      lastTime: symbol.last,
      bases: [{ base: '1d' as Interval, firstTime: symbol.first, lastTime: symbol.last }],
    }));
  }

  async archiveRange(symbolId: string): Promise<ArchiveRange | null> {
    return (await this.archiveRanges()).find((range) => range.symbolId === symbolId) ?? null;
  }

  /**
   * The chart up to the replay clock: the last `count` whole bars that closed by `cursor`, then, if the clock is inside a bar, that bar so far
   * (built from the base bars before the clock). Nothing at or after `cursor`.
   */
  async history(symbolId: string, interval: Interval, cursor: number, count: number, base: Interval = '1d'): Promise<Candle[]> {
    const open = alignToInterval(cursor, interval);
    const series = await loadSeries(symbolId, interval);
    const end = lowerBound(series, open);
    const whole = series.slice(Math.max(0, end - count), end);
    if (open === cursor) return whole;
    const part = await this.aggregate(symbolId, open, cursor, base);
    return part ? [...whole, { ...part, time: open }] : whole;
  }

  /**
   * What comes after the clock, for playing forward: first the rest of the bar the clock is inside (if any), then up to `count` whole bars.
   * Each window says where it ends, which is where the clock moves to.
   */
  async ahead(symbolId: string, interval: Interval, cursor: number, count: number, base: Interval = '1d'): Promise<ReplayWindow[]> {
    const step = intervalToMs(interval);
    const open = alignToInterval(cursor, interval);
    const windows: ReplayWindow[] = [];
    let from = cursor;
    if (open !== cursor) {
      const rest = await this.aggregate(symbolId, cursor, open + step, base);
      if (rest) windows.push({ ...rest, time: open, end: open + step });
      from = open + step;
    }
    const series = await loadSeries(symbolId, interval);
    const start = lowerBound(series, from);
    for (const bar of series.slice(start, start + count)) windows.push({ ...bar, end: bar.time + step });
    return windows;
  }

  /** Whole bars that opened in [from, to), oldest first, for the equity curve. */
  async bars(symbolId: string, interval: Interval, from: number, to: number): Promise<Candle[]> {
    if (interval !== '1d' && interval !== '1w') return [];
    const series = await loadSeries(symbolId, interval);
    return series.slice(lowerBound(series, from), lowerBound(series, to));
  }

  /** The base bars in [from, to), for settling a bar piece by piece. */
  async minutes(symbolId: string, from: number, to: number, base: Interval = '1d'): Promise<Candle[]> {
    return this.bars(symbolId, base, from, to);
  }

  /** One bar made of the base bars in [from, to); null if there are none. */
  private async aggregate(symbolId: string, from: number, to: number, base: Interval): Promise<Candle | null> {
    const pieces = await this.bars(symbolId, base, from, to);
    if (pieces.length === 0) return null;
    const first = pieces[0]!;
    return {
      time: first.time,
      open: first.open,
      high: Math.max(...pieces.map((bar) => bar.high)),
      low: Math.min(...pieces.map((bar) => bar.low)),
      close: pieces[pieces.length - 1]!.close,
      volume: pieces.reduce((sum, bar) => sum + bar.volume, 0),
    };
  }

  /**
   * The average daily volume over the last `days` daily bars that closed before `before`; null when the archive has fewer than `minDays` of
   * them for the symbol.
   */
  async averageDailyVolume(symbolId: string, before: number, days = 20, minDays = 10): Promise<number | null> {
    const daily = await loadDaily(symbolId);
    const end = lowerBound(daily, before);
    const recent = daily.slice(Math.max(0, end - days), end);
    if (recent.length < minDays) return null;
    return recent.reduce((sum, bar) => sum + bar.volume, 0) / recent.length;
  }

  /**
   * The daily bars between `from` and `to` (open times) that a replay could start at as far as volume goes: the average over the `days` daily
   * bars before each is above `minimum` (and there are at least `minDays` of them). Oldest first.
   */
  async startsWithVolume(symbolId: string, from: number, to: number, minimum: number, days = 20, minDays = 10): Promise<number[]> {
    const daily = await loadDaily(symbolId);
    const out: number[] = [];
    let sum = 0;
    for (let i = 0; i < daily.length; i += 1) {
      const bar = daily[i]!;
      const window = Math.min(days, i);
      if (bar.time >= from && bar.time <= to && window >= minDays && sum / window > minimum) out.push(bar.time);
      sum += bar.volume;
      if (i >= days) sum -= daily[i - days]!.volume;
    }
    return out;
  }
}

/** The index of the first bar whose open time is at or after `time`. */
function lowerBound(bars: readonly Candle[], time: number): number {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid]!.time < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export const replayRepository = new LocalReplayRepository();
export type { TradingCosts };

/** Sessions of a file, kept as new ones (never over an existing one). */
export interface ImportResult {
  imported: number;
  /** Not usable: damaged, or on a symbol this pack does not have. */
  skipped: number;
  /** Would have gone past the most sessions a browser may keep. */
  overLimit: number;
}
