import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Candle } from '@stocky/core';
import { encodeBars } from '../src/local/pack';
import { LocalReplayRepository } from '../src/local/repository';

const DAY = 86_400_000;
const MONDAY = Date.UTC(2024, 0, 1);

/** Four weeks of weekdays, with a volume that rises by 10 a day. */
const bars: Candle[] = [];
for (let week = 0; week < 4; week += 1) {
  for (let weekday = 0; weekday < 5; weekday += 1) {
    const n = bars.length;
    bars.push({ time: MONDAY + (week * 7 + weekday) * DAY, open: 100 + n, high: 110 + n, low: 90 + n, close: 105 + n, volume: 1000 + n * 10 });
  }
}

beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('index.json')) {
      const body = { version: 1, generatedAt: '', symbols: [{ id: 'HOSE:AAA', market: 'HOSE', ticker: 'AAA', name: 'A', currency: 'VND', baseAsset: null, quoteAsset: null, tickSize: 10, first: bars[0]!.time, last: bars.at(-1)!.time, bars: bars.length }] };
      return new Response(JSON.stringify(body));
    }
    if (url.endsWith('HOSE_AAA.json')) return new Response(JSON.stringify(encodeBars(bars)));
    return new Response('', { status: 404 });
  });
});

const repo = new LocalReplayRepository();

describe('the archive on daily bars', () => {
  it('lists a symbol with a daily base', async () => {
    const ranges = await repo.archiveRanges();
    expect(ranges).toHaveLength(1);
    expect(ranges[0]!.bases.map((b) => b.base)).toEqual(['1d']);
  });

  it('gives the last bars that closed by the clock, and nothing at or after it', async () => {
    const cursor = bars[10]!.time;
    const history = await repo.history('HOSE:AAA', '1d', cursor, 3, '1d');
    expect(history.map((b) => b.time)).toEqual([bars[7]!.time, bars[8]!.time, bars[9]!.time]);
  });

  it('plays forward from the clock, each window ending where the next begins', async () => {
    const ahead = await repo.ahead('HOSE:AAA', '1d', bars[10]!.time, 2, '1d');
    expect(ahead.map((w) => [w.time, w.end])).toEqual([
      [bars[10]!.time, bars[10]!.time + DAY],
      [bars[11]!.time, bars[11]!.time + DAY],
    ]);
  });

  it('shows the week so far when the clock is inside a week, and plays out the rest of it', async () => {
    // Clock on Thursday of week 2: Monday to Wednesday are over.
    const cursor = MONDAY + 7 * DAY + 3 * DAY;
    const history = await repo.history('HOSE:AAA', '1w', cursor, 5, '1d');
    const part = history.at(-1)!;
    expect(part.time).toBe(MONDAY + 7 * DAY);
    expect(part.open).toBe(bars[5]!.open);
    expect(part.close).toBe(bars[7]!.close);
    const ahead = await repo.ahead('HOSE:AAA', '1w', cursor, 1, '1d');
    expect(ahead[0]).toMatchObject({ time: MONDAY + 7 * DAY, end: MONDAY + 14 * DAY, open: bars[8]!.open, close: bars[9]!.close });
    expect(ahead[0]!.time).toBeLessThan(cursor);
  });

  it('averages the volume of the days before a date, or says there are too few', async () => {
    expect(await repo.averageDailyVolume('HOSE:AAA', bars[1]!.time, 20, 10)).toBeNull();
    const average = await repo.averageDailyVolume('HOSE:AAA', bars[15]!.time, 5, 3);
    expect(average).toBeCloseTo(bars.slice(10, 15).reduce((s, b) => s + b.volume, 0) / 5);
  });

  it('lists the starts whose preceding volume is above a minimum', async () => {
    const starts = await repo.startsWithVolume('HOSE:AAA', bars[0]!.time, bars.at(-1)!.time, 1100, 5, 3);
    // The average over the three-to-five days before a bar passes 1100 from the bar where it first does.
    expect(starts.length).toBeGreaterThan(0);
    expect(starts[0]).toBeGreaterThan(bars[3]!.time);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });
});
