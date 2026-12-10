import type { SourceStatus } from './source-monitor';

/** A problem with a data source, to write in the System log. */
export interface SourceProblem {
  level: 'error' | 'warning';
  source: string;
  message: string;
}

/** A source must stay in a problem state across this many looks in a row before it is a problem: one failed request is noise. */
const LOOKS_BEFORE_REPORT = 2;
/** The same problem of the same source is written once in this long, however often it comes and goes. */
export const SOURCE_PROBLEM_COOLDOWN_MS = 30 * 60_000;

/**
 * Looks at the data sources' status now and then (the gateway looks every 30 seconds) and says when one has started to fail: `down` (no
 * answer, a 5xx) is an error, `limited` (a quota or rate limit, 403 or 429) a warning. A source that is working, or idle (not asked for
 * anything lately), is no problem. Recovery is not written: the log is for problems.
 */
export class SourceProblemWatcher {
  readonly #now: () => number;
  readonly #streak = new Map<string, { state: string; looks: number }>();
  readonly #reportedAt = new Map<string, number>();

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  look(statuses: readonly SourceStatus[]): SourceProblem[] {
    const now = this.#now();
    const problems: SourceProblem[] = [];
    for (const status of statuses) {
      if (status.state !== 'down' && status.state !== 'limited') {
        this.#streak.delete(status.id);
        continue;
      }
      const before = this.#streak.get(status.id);
      const streak = before?.state === status.state ? { state: status.state, looks: before.looks + 1 } : { state: status.state, looks: 1 };
      this.#streak.set(status.id, streak);
      if (streak.looks < LOOKS_BEFORE_REPORT) continue;
      const key = `${status.id}:${status.state}`;
      if (now - (this.#reportedAt.get(key) ?? -Infinity) < SOURCE_PROBLEM_COOLDOWN_MS) continue;
      this.#reportedAt.set(key, now);
      const minutes = Math.round(status.windowMs / 60_000);
      const error = status.lastError ? `; last error: ${status.lastError.status ? `HTTP ${status.lastError.status} ` : ''}${status.lastError.message}` : '';
      problems.push({
        level: status.state === 'down' ? 'error' : 'warning',
        source: status.id,
        message: `${status.id} ${status.state === 'down' ? 'is failing' : 'is refusing requests (a limit or quota)'}: ${status.failures} of ${status.requests} requests failed in the last ${minutes} min${error}`.slice(0, 600),
      });
    }
    return problems;
  }
}
