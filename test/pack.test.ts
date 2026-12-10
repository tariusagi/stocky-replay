import { describe, expect, it } from 'vitest';
import type { Candle } from '@stocky/core';
import { aggregateDaily, decodeBars, encodeBars, fileNameOf } from '../src/local/pack';

const DAY = 86_400_000;
// 2024-01-01 is a Monday.
const MONDAY = Date.UTC(2024, 0, 1);

function bar(day: number, close: number): Candle {
  return { time: MONDAY + day * DAY, open: close - 1, high: close + 2, low: close - 3, close, volume: 100 + day };
}

describe('the pack format', () => {
  it('reads back what it wrote, across weekends and holidays', () => {
    const bars = [bar(0, 10), bar(1, 11), bar(4, 12), bar(7, 13), bar(15, 14)];
    expect(decodeBars(encodeBars(bars))).toEqual(bars);
  });

  it('writes no bars as no bars', () => {
    expect(decodeBars(encodeBars([]))).toEqual([]);
  });

  it('names a file after a symbol id', () => {
    expect(fileNameOf('HOSE:ACB')).toBe('HOSE_ACB');
    expect(fileNameOf('CRYPTO:BTCUSDT')).toBe('CRYPTO_BTCUSDT');
  });
});

describe('weekly bars from daily ones', () => {
  it('merges a week, Monday to Friday, into one bar', () => {
    const week = aggregateDaily([bar(0, 10), bar(1, 12), bar(2, 9), bar(3, 11), bar(4, 13)], '1w');
    expect(week).toHaveLength(1);
    expect(week[0]).toMatchObject({ time: MONDAY, open: 9, high: 15, low: 6, close: 13 });
    expect(week[0]!.volume).toBe(100 + 101 + 102 + 103 + 104);
  });

  it('starts a new bar on the next Monday, and does not change the daily bars it reads', () => {
    const daily = [bar(4, 10), bar(7, 20)];
    const week = aggregateDaily(daily, '1w');
    expect(week.map((w) => w.time)).toEqual([MONDAY, MONDAY + 7 * DAY]);
    expect(daily[0]!.close).toBe(10);
  });

  it('returns daily bars as they are for the daily interval', () => {
    const daily = [bar(0, 10)];
    expect(aggregateDaily(daily, '1d')).toBe(daily);
  });
});
