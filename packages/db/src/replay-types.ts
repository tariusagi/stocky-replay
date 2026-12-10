import type { Candle, Interval } from '@stocky/core';
import type { Money } from './money';
import type { TradingCosts } from './paper-trading';

export type ReplayFillMode = 'WORST_CASE' | 'MINUTE';

/** Most sessions one browser may keep. */
export const MAX_REPLAY_SESSIONS = 50;

export class ReplaySessionNotFoundError extends Error {
  constructor(id: string) {
    super(`Replay session not found: ${id}`);
    this.name = 'ReplaySessionNotFoundError';
  }
}

/** A session as the sessions list shows it. */
export interface ReplaySessionRecord {
  id: string;
  name: string;
  description: string;
  /** The review comment (see the web app's `ReviewComment`); null until written. */
  reviewComment: unknown;
  symbolId: string;
  initialBalance: Money;
  startTime: number;
  cursorTime: number;
  initialInterval: Interval;
  /** The finest bars it plays on: 1d here. */
  baseInterval: Interval;
  randomStart: boolean;
  hideDates: boolean;
  /** The symbol is hidden (N/A) until the session is finished: it was picked at random. */
  hideSymbol: boolean;
  /** Reset is not offered. */
  disableReset: boolean;
  fillMode: ReplayFillMode;
  /** Its fee and sales tax, in % of a trade's value. */
  costs: TradingCosts;
  equity: Money;
  realizedPnl: Money;
  lockedAt: Date | null;
  createdAt: Date;
  lastActiveAt: Date;
}

/** Everything needed to open a session. The JSON parts are checked by the caller. */
export interface ReplaySessionDetail extends ReplaySessionRecord {
  state: unknown;
  chart: unknown;
  drawings: unknown;
}

export interface NewReplaySession {
  name: string;
  description?: string;
  symbolId: string;
  initialBalance: Money;
  startTime: number;
  initialInterval: Interval;
  baseInterval: Interval;
  randomStart: boolean;
  hideDates: boolean;
  hideSymbol?: boolean;
  disableReset?: boolean;
  fillMode: ReplayFillMode;
  costs?: TradingCosts;
  state: Record<string, unknown>;
}

/** What a save writes: the replay clock, the trading and the chart. */
export interface ReplaySessionSave {
  cursorTime?: number;
  state?: Record<string, unknown>;
  chart?: Record<string, unknown>;
  drawings?: unknown[];
  equity?: Money;
  realizedPnl?: Money;
}

/** A base a symbol's replay can be built on, and the span it covers. */
export interface ArchiveBase {
  base: Interval;
  firstTime: number;
  lastTime: number;
}

export interface ArchiveRange {
  symbolId: string;
  firstTime: number;
  lastTime: number;
  bases: ArchiveBase[];
}

/** A slice of a bar: the part of it between `time` (its open) and `end`. */
export interface ReplayWindow extends Candle {
  /** Where this window stops, exclusive: the bar's close, or earlier for a part. */
  end: number;
}
