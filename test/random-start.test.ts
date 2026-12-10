import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { randomStartRange, replayStartRange } from '../src/lib/replay';
import type { PackIndex } from '../src/local/pack';

const YEAR_MS = 365.25 * 86_400_000;
const index = JSON.parse(readFileSync('public/data/index.json', 'utf8')) as PackIndex;
const bases = (first: number, last: number) => [{ base: '1d' as const, firstTime: first, lastTime: last }];

describe('a random start', () => {
  it('leaves at least five years of bars after it, for every symbol of the pack', () => {
    let usable = 0;
    for (const symbol of index.symbols) {
      const range = randomStartRange({ firstTime: symbol.first, lastTime: symbol.last, bases: bases(symbol.first, symbol.last) }, '1d', Date.now(), 5);
      if (!range) continue;
      usable += 1;
      expect(range.max + 5 * YEAR_MS, symbol.id).toBeLessThanOrEqual(symbol.last);
      expect(range.max, symbol.id).toBeGreaterThanOrEqual(range.min);
    }
    // Most of the pack has the history for it.
    expect(usable).toBeGreaterThan(index.symbols.length / 2);
  });

  it('is never later than a start the replay itself allows', () => {
    const symbol = index.symbols[0]!;
    const all = replayStartRange({ firstTime: symbol.first, lastTime: symbol.last, bases: bases(symbol.first, symbol.last) }, '1d');
    const five = randomStartRange({ firstTime: symbol.first, lastTime: symbol.last, bases: bases(symbol.first, symbol.last) }, '1d', Date.now(), 5);
    expect(all).not.toBeNull();
    expect(five!.max).toBeLessThanOrEqual(all!.max);
  });

  it('has no start at all when the history is too short', () => {
    const first = Date.UTC(2023, 0, 2);
    const last = Date.UTC(2026, 11, 1);
    expect(randomStartRange({ firstTime: first, lastTime: last, bases: bases(first, last) }, '1d', Date.now(), 5)).toBeNull();
  });
});
