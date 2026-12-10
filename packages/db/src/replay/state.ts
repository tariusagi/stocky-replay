import { type Money, ZERO, money } from '../money';
import type { PaperOrderRecord, PaperPositionRecord } from '../paper-records';

/**
 * A replay session's trading, as one document: what a paper account keeps in
 * rows, kept here in the same record shapes, so the Trade panel shows a replay
 * exactly as it shows the live account. Times are the replay clock's.
 */
export interface ReplayState {
  cash: Money;
  realizedPnl: Money;
  /** Open positions. */
  positions: PaperPositionRecord[];
  /** Pending orders. */
  orders: PaperOrderRecord[];
  /** Closed positions, newest first. */
  closed: PaperPositionRecord[];
  /** The last id handed out; ids are `r1`, `r2`, … within the session. */
  seq: number;
  /**
   * The stop loss an order was placed with, by order id (a position keeps its order's id in `orderId`), for the orders whose stop is locked:
   * it can be moved up toward the entry, never below this level and never taken away. Absent for the orders that are not locked.
   */
  stopFloors: Record<string, string>;
  /** Price alerts the reader set on the chart: the replay stops when a bar touches one, and it is gone. */
  alerts: ReplayAlert[];
  /**
   * The factor the session's prices are shown at while they are obscured (see the web app's price scale): the trading itself is
   * always in the real prices. Absent when the session shows its real prices.
   */
  priceScale?: number;
}

export interface ReplayAlert {
  id: string;
  price: string;
}

/** The saved alerts: only an id with a text price counts. */
function parseAlerts(value: unknown): ReplayAlert[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const raw = item as Record<string, unknown> | null;
    return raw && typeof raw.id === 'string' && typeof raw.price === 'string' && Number(raw.price) > 0 ? [{ id: raw.id, price: raw.price }] : [];
  });
}

/** The saved floors: only text amounts count. */
function parseFloors(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) return {};
  return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

export function initialReplayState(initialBalance: Money, priceScale?: number): ReplayState {
  const state: ReplayState = { cash: initialBalance, realizedPnl: ZERO, positions: [], orders: [], closed: [], seq: 0, stopFloors: {}, alerts: [] };
  return priceScale === undefined ? state : { ...state, priceScale };
}

/** A stored price scale: a finite factor between a half and two. */
function parsePriceScale(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= 2 ? value : undefined;
}

/**
 * A position opened before its first stop loss was kept: a locked stop's floor is the level it was placed with,
 * so that one is known; any other is not.
 */
function withInitialStop(position: PaperPositionRecord, floors: Record<string, string>): PaperPositionRecord {
  if (position.initialStopLoss !== undefined) return position;
  const floor = position.orderId ? floors[position.orderId] : undefined;
  return floor === undefined ? position : { ...position, initialStopLoss: money(floor) };
}

/** A position saved before trading costs paid none. */
function withFees(position: PaperPositionRecord): PaperPositionRecord {
  return typeof position.fees === 'string' ? position : { ...position, fees: ZERO };
}

const DATE_FIELDS = ['openedAt', 'closedAt', 'createdAt', 'filledAt', 'triggeredAt'] as const;

/** For storage: dates become epoch ms, everything else is already JSON. */
export function serializeReplayState(state: ReplayState): Record<string, unknown> {
  const plain = (record: object) =>
    Object.fromEntries(
      Object.entries(record).map(([key, value]) => [key, value instanceof Date ? value.getTime() : value]),
    );
  return {
    cash: state.cash,
    realizedPnl: state.realizedPnl,
    positions: state.positions.map(plain),
    orders: state.orders.map(plain),
    closed: state.closed.map(plain),
    seq: state.seq,
    stopFloors: state.stopFloors,
    alerts: state.alerts,
    ...(state.priceScale === undefined ? {} : { priceScale: state.priceScale }),
  };
}

/**
 * Reads a stored state back, dates revived. Anything unreadable starts the
 * session's trading afresh rather than failing the page.
 */
export function parseReplayState(value: unknown, initialBalance: Money): ReplayState {
  if (typeof value !== 'object' || value === null) return initialReplayState(initialBalance);
  const raw = value as Record<string, unknown>;
  const revive = <T>(list: unknown): T[] =>
    Array.isArray(list)
      ? list.map((item: Record<string, unknown>) => {
          const record: Record<string, unknown> = { ...item };
          for (const field of DATE_FIELDS) {
            if (typeof record[field] === 'number') record[field] = new Date(record[field] as number);
          }
          return record as T;
        })
      : [];
  if (typeof raw.cash !== 'string') return initialReplayState(initialBalance);
  const stopFloors = parseFloors(raw.stopFloors);
  return {
    cash: money(raw.cash),
    realizedPnl: typeof raw.realizedPnl === 'string' ? money(raw.realizedPnl) : ZERO,
    positions: revive<PaperPositionRecord>(raw.positions).map((p) => withInitialStop(withFees(p), stopFloors)),
    orders: revive<PaperOrderRecord>(raw.orders),
    closed: revive<PaperPositionRecord>(raw.closed).map((p) => withInitialStop(withFees(p), stopFloors)),
    seq: typeof raw.seq === 'number' ? raw.seq : 0,
    stopFloors,
    alerts: parseAlerts(raw.alerts),
    ...(parsePriceScale(raw.priceScale) === undefined ? {} : { priceScale: parsePriceScale(raw.priceScale) }),
  };
}
