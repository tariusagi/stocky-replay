import { describe, expect, it } from 'vitest';
import { initialReplayState, serializeReplayState } from '@stocky/db/pure';
import { buildSessionFile, freeName, parseSessionFile, readStoredSession } from '../src/local/session-file';
import type { StoredSession } from '../src/local/sessions-db';

function session(over: Partial<StoredSession> = {}): StoredSession {
  return {
    id: 'abc',
    name: 'ACB replay',
    description: 'Breakouts',
    reviewComment: null,
    symbolId: 'HOSE:ACB',
    initialBalance: '1000000000',
    startTime: Date.UTC(2020, 0, 6),
    cursorTime: Date.UTC(2020, 1, 3),
    initialInterval: '1d',
    baseInterval: '1d',
    randomStart: true,
    hideDates: true,
    hideSymbol: false,
    disableReset: false,
    fillMode: 'WORST_CASE',
    feePct: 0.15,
    sellTaxPct: 0.1,
    equity: '1000000000',
    realizedPnl: '0',
    lockedAt: null,
    createdAt: 1_700_000_000_000,
    lastActiveAt: 1_700_000_100_000,
    state: serializeReplayState(initialReplayState('1000000000')),
    chart: null,
    drawings: [],
    ...over,
  };
}

describe('a session file', () => {
  it('reads back the sessions it was built from', () => {
    const parsed = parseSessionFile(buildSessionFile([session(), session({ id: 'def', name: 'Other', lockedAt: 1_700_000_200_000 })]));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.skipped).toBe(0);
    expect(parsed.sessions.map((s) => [s.id, s.name, s.lockedAt])).toEqual([
      ['abc', 'ACB replay', null],
      ['def', 'Other', 1_700_000_200_000],
    ]);
    expect(parsed.sessions[0]).toMatchObject({ symbolId: 'HOSE:ACB', cursorTime: Date.UTC(2020, 1, 3), feePct: 0.15 });
  });

  it('is not made of something that is not one', () => {
    expect(parseSessionFile('not json')).toEqual({ ok: false });
    expect(parseSessionFile('{"a":1}')).toEqual({ ok: false });
    expect(parseSessionFile(JSON.stringify({ format: 'stocky-replay-sessions', version: 99, sessions: [] }))).toEqual({ ok: false });
    expect(parseSessionFile(JSON.stringify({ format: 'other', version: 1, sessions: [] }))).toEqual({ ok: false });
  });

  it('leaves out a damaged session and keeps the rest', () => {
    const file = JSON.parse(buildSessionFile([session(), session()]));
    file.sessions[0].cursorTime = 'soon';
    const parsed = parseSessionFile(JSON.stringify(file));
    expect(parsed.ok && parsed.sessions).toHaveLength(1);
    expect(parsed.ok && parsed.skipped).toBe(1);
  });

  it('refuses what a session cannot be', () => {
    expect(readStoredSession(session({ name: '   ' }))).toBeNull();
    expect(readStoredSession(session({ initialBalance: '-5' }))).toBeNull();
    expect(readStoredSession(session({ cursorTime: Date.UTC(2019, 0, 1) }))).toBeNull();
    expect(readStoredSession(session({ symbolId: 'ACB' }))).toBeNull();
    expect(readStoredSession({ ...session(), initialInterval: '7m' })).toBeNull();
  });
});

describe('names', () => {
  it('keeps a free name and numbers a taken one', () => {
    expect(freeName('A', new Set(['B']))).toBe('A');
    expect(freeName('A', new Set(['A']))).toBe('A (2)');
    expect(freeName('A', new Set(['A', 'A (2)']))).toBe('A (3)');
  });
});
