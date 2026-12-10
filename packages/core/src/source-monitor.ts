/** How one request to a data source ended. */
export interface RequestOutcome {
  ok: boolean;
  /** The HTTP status, when the source answered. */
  status?: number;
  /** Why it failed, briefly. */
  message?: string;
}

/**
 * Where a source stands: working (`ok`), refusing for a quota or rate limit
 * (`limited`), failing for another reason (`down`), or not asked for anything
 * lately (`idle`).
 */
export type SourceState = 'ok' | 'limited' | 'down' | 'idle';

export interface SourceStatus {
  id: string;
  state: SourceState;
  /** Requests made, and how many failed, within the window. */
  requests: number;
  failures: number;
  windowMs: number;
  lastOkAt: number | null;
  /** When live data last arrived without a request (a stream tick). */
  lastTickAt: number | null;
  lastError: { at: number; status?: number; message: string } | null;
}

interface Event {
  at: number;
  ok: boolean;
  status?: number;
}

const MAX_EVENTS = 2_000;
/** A source streaming ticks within this long is working, whatever its requests did. */
const TICK_FRESH_MS = 120_000;

/**
 * Keeps a running account of what each data source has been doing: requests
 * and their outcomes over a window, when it last worked, and its last error.
 * The providers report into it; the gateway reads it out for the app's status.
 */
export class SourceMonitor {
  readonly #windowMs: number;
  readonly #now: () => number;
  readonly #events = new Map<string, Event[]>();
  readonly #lastOk = new Map<string, number>();
  readonly #lastTick = new Map<string, number>();
  readonly #lastError = new Map<string, { at: number; status?: number; message: string }>();

  constructor(options: { windowMs?: number; now?: () => number } = {}) {
    this.#windowMs = options.windowMs ?? 15 * 60_000;
    this.#now = options.now ?? Date.now;
  }

  /** Records how a request ended. */
  request(id: string, outcome: RequestOutcome): void {
    const at = this.#now();
    const list = this.#events.get(id) ?? [];
    list.push({ at, ok: outcome.ok, status: outcome.status });
    if (list.length > MAX_EVENTS) list.splice(0, list.length - MAX_EVENTS);
    this.#events.set(id, list);
    if (outcome.ok) this.#lastOk.set(id, at);
    else this.#lastError.set(id, { at, status: outcome.status, message: brief(outcome.message ?? 'Request failed') });
  }

  /** Records that live data arrived (a price tick), which is no request. */
  tick(id: string): void {
    this.#lastTick.set(id, this.#now());
  }

  status(id: string): SourceStatus {
    const now = this.#now();
    const list = (this.#events.get(id) ?? []).filter((event) => now - event.at <= this.#windowMs);
    this.#events.set(id, list);
    const last = list[list.length - 1];
    const lastTickAt = this.#lastTick.get(id) ?? null;
    const streaming = lastTickAt !== null && now - lastTickAt <= TICK_FRESH_MS;

    let state: SourceState;
    if (!last) state = streaming ? 'ok' : 'idle';
    else if (last.ok) state = 'ok';
    // A refusal of one request (a symbol it does not know, a range it cannot serve) is the source answering, not the
    // source being down: only a missing answer (a network failure, a 5xx) is. Quota and rate limits are their own state.
    else if (last.status === 429 || last.status === 403) state = 'limited';
    else state = isRequestRefusal(last.status) ? 'ok' : 'down';

    return {
      id,
      state,
      requests: list.length,
      failures: list.filter((event) => !event.ok).length,
      windowMs: this.#windowMs,
      lastOkAt: this.#lastOk.get(id) ?? null,
      lastTickAt,
      lastError: this.#lastError.get(id) ?? null,
    };
  }
}

/** A client error about the one request that was sent, which says nothing of whether the source is working. */
function isRequestRefusal(status: number | undefined): boolean {
  return status === 400 || status === 404 || status === 422;
}

/** One line: whitespace folded, and cut, so an upstream error body cannot flood a screen. */
function brief(message: string): string {
  const text = message.replace(/\s+/g, ' ').trim();
  return text.length > 160 ? `${text.slice(0, 157)}…` : text;
}
