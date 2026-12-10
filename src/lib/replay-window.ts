import type { Candle } from '@stocky/core';
import type { ReplayWindow } from '@stocky/db';

/** Bars kept on the chart: about 27 years of daily crypto bars, or 40 years of Vietnamese stock sessions. Older ones fall off the left as the replay runs. */
export const MAX_CANDLES = 10_000;

/** Adds a window to the chart: a new bar, or more of the one in progress. */
export function mergeWindow(candles: Candle[], window: ReplayWindow): Candle[] {
  const last = candles.at(-1);
  const next =
    last && last.time === window.time
      ? [
          ...candles.slice(0, -1),
          {
            time: last.time,
            open: last.open,
            high: Math.max(last.high, window.high),
            low: Math.min(last.low, window.low),
            close: window.close,
            volume: last.volume + window.volume,
          },
        ]
      : [
          ...candles,
          {
            time: window.time,
            open: window.open,
            high: window.high,
            low: window.low,
            close: window.close,
            volume: window.volume,
          },
        ];
  return next.length > MAX_CANDLES ? next.slice(next.length - MAX_CANDLES) : next;
}
