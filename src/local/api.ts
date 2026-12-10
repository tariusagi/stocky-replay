import { type Interval, alignToInterval, intervalSchema, intervalToMs } from '@stocky/core';
import { type EquityLot, type ReplaySessionSave, buildEquityCurve, money, openingCost, parseReplayState, serializeReplayState, toNumber } from '@stocky/db/pure';
import { sanitizeChartSettings } from '@/lib/chart-settings';
import { sanitizeDrawings } from '@/lib/drawings';
import { aggregateIndexBars } from '@/lib/index-bars';
import { floatingDrawdown } from '@/lib/replay-drawdown';
import { sanitizeComment } from '@/lib/review-comment';
import { loadVnIndex } from './pack';
import { replayRepository } from './repository';

/**
 * The replay page asks the server for bars, saves and curves with `fetch('/api/...')`. There is no server here, so this answers those calls
 * in the browser, from the sessions in IndexedDB and the pack's bars. Anything it does not know is a 404, as it would be on the server.
 */

const NO_STORE = { 'Cache-Control': 'no-store' };
const MAX_HISTORY = 3000;
const MAX_AHEAD = 500;
const MAX_LOTS = 5_000;
const MAX_BARS = 5_000;
const MAX_SPAN_MS = 7 * 86_400_000;
const SIGNED_DECIMAL = /^-?\d+(\.\d+)?$/;

const RESOLUTIONS: Array<{ upTo: number; interval: Interval }> = [
  { upTo: 12 * 3_600_000, interval: '5m' },
  { upTo: 3 * 86_400_000, interval: '15m' },
  { upTo: 14 * 86_400_000, interval: '1h' },
  { upTo: 90 * 86_400_000, interval: '4h' },
  { upTo: Number.POSITIVE_INFINITY, interval: '1d' },
];

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NO_STORE } });
}

function isLot(value: unknown): value is EquityLot {
  if (typeof value !== 'object' || value === null) return false;
  const lot = value as Record<string, unknown>;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  return (
    typeof lot.symbolId === 'string' &&
    (lot.side === 'LONG' || lot.side === 'SHORT') &&
    num(lot.quantity) &&
    num(lot.entryPrice) &&
    num(lot.openedAt) &&
    (lot.closedAt === null || num(lot.closedAt)) &&
    (lot.realizedPnl === null || num(lot.realizedPnl))
  );
}

function timeParam(url: URL, name: string): number | null {
  const raw = url.searchParams.get(name);
  if (raw === null || !/^\d{1,16}$/.test(raw)) return null;
  return Number(raw);
}

async function bodyOf(init: RequestInit | undefined): Promise<Record<string, unknown> | null> {
  try {
    const text = typeof init?.body === 'string' ? init.body : '';
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function replayRoute(id: string, action: string, url: URL, init: RequestInit | undefined): Promise<Response> {
  if (action === 'index') {
    const interval = url.searchParams.get('interval');
    if (interval !== '1d' && interval !== '1w' && interval !== '1M') return json({ error: 'Invalid interval' }, 400);
    return json({ candles: aggregateIndexBars(await loadVnIndex(), interval) });
  }
  const session = await replayRepository.get('local', id);
  if (!session) return json({ error: 'Session not found.' }, 404);

  if (action === 'bars') {
    const interval = intervalSchema.safeParse(url.searchParams.get('interval'));
    if (!interval.success) return json({ error: 'Invalid interval' }, 400);
    if (intervalToMs(interval.data) < intervalToMs(session.baseInterval)) {
      return json({ error: 'That timeframe is finer than this session’s bars' }, 400);
    }
    const cursor = timeParam(url, 'cursor') ?? session.cursorTime;
    const historyCount = Math.min(Number(url.searchParams.get('history') ?? 0) || 0, MAX_HISTORY);
    const aheadCount = Math.min(Number(url.searchParams.get('ahead') ?? 0) || 0, MAX_AHEAD);
    const [history, ahead] = await Promise.all([
      historyCount > 0 ? replayRepository.history(session.symbolId, interval.data, cursor, historyCount, session.baseInterval) : [],
      aheadCount > 0 ? replayRepository.ahead(session.symbolId, interval.data, cursor, aheadCount, session.baseInterval) : [],
    ]);
    return json({ history, ahead });
  }

  if (action === 'minutes') {
    const from = timeParam(url, 'from');
    const to = timeParam(url, 'to');
    if (from === null || to === null || to <= from || to - from > MAX_SPAN_MS) return json({ error: 'Invalid range' }, 400);
    return json({ minutes: await replayRepository.minutes(session.symbolId, from, to, session.baseInterval) });
  }

  if (action === 'equity') {
    const body = await bodyOf(init);
    const cursor = typeof body?.cursor === 'number' && Number.isFinite(body.cursor) ? body.cursor : session.cursorTime;
    const lots = (Array.isArray(body?.lots) ? body.lots.filter(isLot).slice(0, MAX_LOTS) : []).map((lot) => ({
      ...lot,
      fees: toNumber(openingCost(session.costs, lot.side, money(String(lot.quantity)), money(String(lot.entryPrice)))),
    }));
    const span = Math.max(0, cursor - session.startTime);
    const byAge = RESOLUTIONS.find((r) => span <= r.upTo)!.interval;
    const interval = intervalToMs(byAge) >= intervalToMs(session.baseInterval) ? byAge : session.baseInterval;
    const step = intervalToMs(interval);
    const firstOpen = lots.reduce((min, lot) => Math.min(min, lot.openedAt), Number.POSITIVE_INFINITY);
    const from = Number.isFinite(firstOpen) ? Math.max(session.startTime, alignToInterval(firstOpen, interval) - step) : session.startTime;
    const first = Math.max(alignToInterval(from, interval), alignToInterval(cursor, interval) - MAX_BARS * step);
    const times: number[] = [];
    for (let time = first; time < cursor; time += step) times.push(time);
    if (times.length === 0) times.push(alignToInterval(cursor, interval));
    // Only bars that had closed by the clock: a whole bar still in progress would leak its future close.
    const bars = (await replayRepository.bars(session.symbolId, interval, times[0]!, cursor)).filter((bar) => bar.time + step <= cursor);
    const closes = new Map([[session.symbolId, new Map(bars.map((bar) => [bar.time, bar.close]))]]);
    const curve = buildEquityCurve({ initialBalance: toNumber(session.initialBalance), times, intervalMs: step, now: cursor, lots, closes });
    const realizedBySymbol: Record<string, number> = {};
    for (const lot of lots) {
      if (lot.closedAt === null) continue;
      realizedBySymbol[lot.symbolId] = (realizedBySymbol[lot.symbolId] ?? 0) + (lot.realizedPnl ?? 0);
    }
    return json({ interval, initialBalance: toNumber(session.initialBalance), ...curve, realizedBySymbol });
  }

  if (action === 'drawdown') {
    const body = await bodyOf(init);
    const cursor = typeof body?.cursor === 'number' && Number.isFinite(body.cursor) ? body.cursor : session.cursorTime;
    const lots = Array.isArray(body?.lots) ? body.lots.filter(isLot).slice(0, MAX_LOTS) : [];
    return json(
      await floatingDrawdown({
        symbolId: session.symbolId,
        initialBalance: Number(session.initialBalance),
        startTime: session.startTime,
        cursor,
        baseInterval: session.baseInterval,
        costs: session.costs,
        lots,
      }),
    );
  }

  if (action === 'save') {
    const body = await bodyOf(init);
    if (!body) return json({ error: 'Invalid JSON' }, 400);
    if (session.lockedAt) {
      // A finished session (a review) takes new drawings and a comment, and nothing else.
      const drawingsGiven = Array.isArray(body.drawings) && Array.isArray(body.frozenIds);
      const commentGiven = body.comment !== undefined;
      if (!drawingsGiven && !commentGiven) return json({ error: 'This session is finished.' }, 409);
      if (drawingsGiven) {
        const frozen = new Set((body.frozenIds as unknown[]).filter((value): value is string => typeof value === 'string'));
        const added = sanitizeDrawings(body.drawings).filter((drawing) => !frozen.has(drawing.id));
        await replayRepository.setReviewDrawings('local', session.id, frozen, added);
      }
      if (commentGiven) await replayRepository.setReviewComment('local', session.id, sanitizeComment(body.comment));
      return json({ ok: true });
    }
    const patch: ReplaySessionSave = {};
    if (body.cursorTime !== undefined) {
      if (typeof body.cursorTime !== 'number' || !Number.isFinite(body.cursorTime) || body.cursorTime < session.startTime) {
        return json({ error: 'Invalid cursor' }, 400);
      }
      patch.cursorTime = Math.floor(body.cursorTime);
    }
    if (body.state !== undefined) patch.state = serializeReplayState(parseReplayState(body.state, session.initialBalance));
    if (body.chart !== undefined) {
      const chart = sanitizeChartSettings(body.chart);
      if (chart) patch.chart = { ...chart };
    }
    if (body.drawings !== undefined) patch.drawings = sanitizeDrawings(body.drawings);
    for (const field of ['equity', 'realizedPnl'] as const) {
      const value = body[field];
      if (value === undefined) continue;
      if (typeof value !== 'string' || !SIGNED_DECIMAL.test(value)) return json({ error: `Invalid ${field}` }, 400);
      patch[field] = value;
    }
    const saved = await replayRepository.save('local', session.id, patch);
    return saved ? json({ ok: true }) : json({ error: 'This session is finished.' }, 409);
  }

  return json({ error: 'Not found' }, 404);
}

async function handle(url: URL, init: RequestInit | undefined): Promise<Response> {
  const path = url.pathname.slice(url.pathname.indexOf('/api/'));
  const replay = /^\/api\/replay\/([^/]+)\/([a-z]+)$/.exec(path);
  if (replay) return replayRoute(decodeURIComponent(replay[1]!), replay[2]!, url, init);
  if (path === '/api/candles') {
    const interval = url.searchParams.get('interval');
    if (url.searchParams.get('symbol') === 'HOSE:VNINDEX' && (interval === '1d' || interval === '1w' || interval === '1M')) {
      const limit = Number(url.searchParams.get('limit')) || 2000;
      return json({ candles: aggregateIndexBars(await loadVnIndex(), interval).slice(-limit) });
    }
    return json({ candles: [] });
  }
  return json({ error: 'Not found' }, 404);
}

let installed = false;

/** Makes `fetch('/api/...')` answer from the browser. Safe to call again. */
export function installLocalApi(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, window.location.href);
    if (url.origin === window.location.origin && url.pathname.includes('/api/')) {
      return handle(url, init).catch((error) => json({ error: String(error) }, 500));
    }
    return original(input, init);
  };
}
