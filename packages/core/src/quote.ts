import { z } from 'zod';
import { symbolIdSchema } from './symbol';

/** Chart intervals Stocky supports, ordered coarsest-last. */
export const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d', '1w', '1M'] as const;
export const intervalSchema = z.enum(INTERVALS);
export type Interval = z.infer<typeof intervalSchema>;

const INTERVAL_MS: Record<Interval, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
  '1w': 604_800_000,
  // A month has no fixed length: this is its average (365.2425 days over twelve), used only where a span of time is wanted.
  '1M': 2_629_746_000,
};

export function intervalToMs(interval: Interval): number {
  return INTERVAL_MS[interval];
}

/**
 * Weekly candles open on Monday 00:00 UTC, as Binance's do. The epoch fell on a
 * Thursday, so plain flooring by a week would open them on Thursdays; this
 * shifts the grid by the four days from Thursday to Monday.
 */
export const WEEK_OFFSET_MS = 4 * 86_400_000;

/** Start of the candle that `timestampMs` falls into, in epoch ms (UTC-aligned). */
export function alignToInterval(timestampMs: number, interval: Interval): number {
  if (interval === '1M') {
    // Monthly candles open on the first of the month, 00:00 UTC; the months have different lengths, so they are counted by calendar.
    const at = new Date(timestampMs);
    return Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1);
  }
  const step = INTERVAL_MS[interval];
  const offset = interval === '1w' ? WEEK_OFFSET_MS : 0;
  return Math.floor((timestampMs - offset) / step) * step + offset;
}

/**
 * One OHLCV bar. `time` is the candle's OPEN time in epoch milliseconds — the
 * lightweight-charts adapter divides by 1000, so keeping ms here is deliberate
 * and must not drift to seconds anywhere upstream.
 */
export const candleSchema = z.object({
  time: z.number().int().nonnegative(),
  open: z.number(),
  high: z.number(),
  low: z.number(),
  close: z.number(),
  volume: z.number().nonnegative(),
});

export type Candle = z.infer<typeof candleSchema>;

/** A point-in-time snapshot of an instrument, as shown on cards and tables. */
export const quoteSchema = z.object({
  symbolId: symbolIdSchema,
  price: z.number(),
  /** Absolute change over the comparison window (24h for crypto, session for equities). */
  change: z.number(),
  /** Change as a percentage, e.g. 5.9 for +5.90%. */
  changePercent: z.number(),
  open: z.number().nullable().default(null),
  high: z.number().nullable().default(null),
  low: z.number().nullable().default(null),
  previousClose: z.number().nullable().default(null),
  volume: z.number().nonnegative().nullable().default(null),
  /** Traded value in the quote currency, when the venue reports it. */
  quoteVolume: z.number().nonnegative().nullable().default(null),
  /** Provider timestamp in epoch ms. */
  timestamp: z.number().int().nonnegative(),
  /**
   * The trading session the open, high, low, volume and previous close belong to, `YYYY-MM-DD` (Vietnam's date, or a
   * world market's own), for a
   * market that has sessions; null for one that never closes. Without it a held quote cannot be told from the
   * session before, and last session's open would pass for today's.
   */
  sessionDate: z.string().nullable().optional(),
});

export type Quote = z.infer<typeof quoteSchema>;

/**
 * An incremental update pushed over the websocket. Kept deliberately narrow: the
 * gateway fans thousands of these out per second, so it carries only what a
 * price cell or a live candle needs.
 */
export const tickSchema = z.object({
  symbolId: symbolIdSchema,
  price: z.number(),
  change: z.number(),
  changePercent: z.number(),
  volume: z.number().nonnegative().nullable().default(null),
  timestamp: z.number().int().nonnegative(),
  /**
   * The price `change` is measured from, when the venue (or the provider's reference) knows it; null or absent
   * when it does not, in which case `change` is not a measurement and must not be shown as one.
   */
  previousClose: z.number().nullable().optional(),
  /** The session's own open, high and low as the venue reports them with the trade, when it does. */
  sessionOpen: z.number().nullable().optional(),
  sessionHigh: z.number().nullable().optional(),
  sessionLow: z.number().nullable().optional(),
});

export type Tick = z.infer<typeof tickSchema>;

/** A live update to the in-progress candle for a given interval. */
export const candleUpdateSchema = z.object({
  symbolId: symbolIdSchema,
  interval: intervalSchema,
  candle: candleSchema,
  /** True once the venue marks the bar closed; drives append-vs-replace on the chart. */
  closed: z.boolean(),
});

export type CandleUpdate = z.infer<typeof candleUpdateSchema>;
