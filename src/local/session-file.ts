import { type Interval } from '@stocky/core';
import { parseReplayState, serializeReplayState } from '@stocky/db/pure';
import { sanitizeChartSettings } from '@/lib/chart-settings';
import { sanitizeDrawings } from '@/lib/drawings';
import { isInterval } from '@/lib/replay';
import { sanitizeComment } from '@/lib/review-comment';
import type { StoredSession } from './sessions-db';

/** What a session file says about itself, so another file is not mistaken for one. */
export const SESSION_FILE_FORMAT = 'stocky-replay-sessions';
export const SESSION_FILE_VERSION = 1;

export interface SessionFile {
  format: typeof SESSION_FILE_FORMAT;
  version: number;
  exportedAt: string;
  sessions: StoredSession[];
}

/** The file for these sessions, as text. */
export function buildSessionFile(sessions: readonly StoredSession[], now = new Date()): string {
  const file: SessionFile = { format: SESSION_FILE_FORMAT, version: SESSION_FILE_VERSION, exportedAt: now.toISOString(), sessions: [...sessions] };
  return JSON.stringify(file);
}

const SIGNED_DECIMAL = /^-?\d+(\.\d+)?$/;
const POSITIVE_DECIMAL = /^\d+(\.\d+)?$/;

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.length <= max ? value : null;
}

/** One session of a file, checked and cleaned; null when it is not one. The id is the file's: the caller gives it a new one. */
export function readStoredSession(raw: unknown): StoredSession | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const row = raw as Record<string, unknown>;
  const name = text(row.name, 60);
  const description = text(row.description ?? '', 1000);
  const symbolId = text(row.symbolId, 40);
  const initialBalance = text(row.initialBalance, 40);
  if (name === null || name.trim() === '' || description === null || symbolId === null || !symbolId.includes(':')) return null;
  if (initialBalance === null || !POSITIVE_DECIMAL.test(initialBalance)) return null;
  if (!finite(row.startTime) || !finite(row.cursorTime) || row.cursorTime < row.startTime) return null;
  if (!isInterval(row.initialInterval) || !isInterval(row.baseInterval)) return null;
  if (row.fillMode !== 'WORST_CASE' && row.fillMode !== 'MINUTE') return null;
  if (!finite(row.feePct) || !finite(row.sellTaxPct) || row.feePct < 0 || row.sellTaxPct < 0) return null;
  const equity = text(row.equity, 40);
  const realizedPnl = text(row.realizedPnl ?? '0', 40);
  if (equity === null || !SIGNED_DECIMAL.test(equity) || realizedPnl === null || !SIGNED_DECIMAL.test(realizedPnl)) return null;
  const now = Date.now();
  const time = (value: unknown, fallback: number) => (finite(value) ? value : fallback);
  const chart = sanitizeChartSettings(row.chart);
  return {
    id: typeof row.id === 'string' ? row.id : '',
    name: name.trim(),
    description,
    reviewComment: sanitizeComment(row.reviewComment),
    symbolId,
    initialBalance,
    startTime: row.startTime,
    cursorTime: row.cursorTime,
    initialInterval: row.initialInterval as Interval,
    baseInterval: row.baseInterval as Interval,
    randomStart: row.randomStart === true,
    hideDates: row.hideDates === true,
    hideSymbol: row.hideSymbol === true,
    disableReset: row.disableReset === true,
    fillMode: row.fillMode,
    feePct: row.feePct,
    sellTaxPct: row.sellTaxPct,
    equity,
    realizedPnl,
    lockedAt: finite(row.lockedAt) ? row.lockedAt : null,
    createdAt: time(row.createdAt, now),
    lastActiveAt: time(row.lastActiveAt, now),
    // Through the parser and back, so only the state's own shape is kept.
    state: serializeReplayState(parseReplayState(row.state, initialBalance)),
    chart: chart ? { ...chart } : null,
    drawings: sanitizeDrawings(row.drawings),
  };
}

export type ParsedFile = { ok: true; sessions: StoredSession[]; skipped: number } | { ok: false };

/** The sessions in a file's text; `skipped` counts the ones that were not usable. Not ok when the text is not a session file. */
export function parseSessionFile(source: string): ParsedFile {
  let file: unknown;
  try {
    file = JSON.parse(source);
  } catch {
    return { ok: false };
  }
  if (typeof file !== 'object' || file === null) return { ok: false };
  const { format, version, sessions } = file as Record<string, unknown>;
  if (format !== SESSION_FILE_FORMAT || !finite(version) || version > SESSION_FILE_VERSION || !Array.isArray(sessions)) return { ok: false };
  const read = sessions.map(readStoredSession);
  const good = read.filter((session): session is StoredSession => session !== null);
  return { ok: true, sessions: good, skipped: read.length - good.length };
}

/** A name that is none of `taken`: the name itself, or with a number after it. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  for (let n = 2; ; n += 1) {
    const candidate = `${name} (${n})`.slice(0, 60);
    if (!taken.has(candidate)) return candidate;
  }
}
