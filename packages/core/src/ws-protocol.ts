import { z } from 'zod';
import { candleUpdateSchema, intervalSchema, quoteSchema, tickSchema } from './quote';
import { symbolIdSchema } from './symbol';

/**
 * Wire contract between browser (and, later, the mobile app) and the gateway.
 * Versioned so a deployed client can be rejected cleanly rather than silently
 * misparsing a changed payload.
 */
export const WS_PROTOCOL_VERSION = 1;

/** The most symbols one subscribe (or unsubscribe) message may carry; a client with more sends them in several messages. */
export const MAX_SYMBOLS_PER_MESSAGE = 200;

export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('subscribe'),
    symbols: z.array(symbolIdSchema).min(1).max(MAX_SYMBOLS_PER_MESSAGE),
    intervals: z.array(intervalSchema).optional(),
  }),
  z.object({
    type: z.literal('unsubscribe'),
    symbols: z.array(symbolIdSchema).min(1).max(MAX_SYMBOLS_PER_MESSAGE),
  }),
  z.object({ type: z.literal('ping') }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

export const serverMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    protocolVersion: z.number().int(),
    /** Server time in epoch ms, so clients can measure and correct drift. */
    serverTime: z.number().int(),
  }),
  /** Full snapshot sent immediately on subscribe, before any incremental tick. */
  z.object({ type: z.literal('snapshot'), quotes: z.array(quoteSchema) }),
  z.object({ type: z.literal('tick'), tick: tickSchema }),
  z.object({ type: z.literal('candle'), update: candleUpdateSchema }),
  z.object({ type: z.literal('pong') }),
  z.object({
    type: z.literal('error'),
    code: z.enum([
      'INVALID_MESSAGE',
      'UNSUPPORTED_SYMBOL',
      'RATE_LIMITED',
      'SUBSCRIPTION_LIMIT',
      // A symbol outside Vietnam's markets, asked on a connection without a valid token.
      'SIGN_IN_REQUIRED',
      // A symbol in a market the signed-in account has not been given, asked on a connection with a valid token.
      'MARKET_NOT_ALLOWED',
      'INTERNAL',
    ]),
    message: z.string(),
  }),
]);

export type ServerMessage = z.infer<typeof serverMessageSchema>;

/** Redis pub/sub channel carrying ticks for one symbol, fanned out to all clients. */
export function tickChannel(symbolId: string): string {
  return `stocky:tick:${symbolId}`;
}

/** Redis pub/sub channel carrying live candle updates for one symbol+interval. */
export function candleChannel(symbolId: string, interval: string): string {
  return `stocky:candle:${symbolId}:${interval}`;
}

/** Redis key holding the last known quote, so a cold client gets a price instantly. */
export function quoteCacheKey(symbolId: string): string {
  return `stocky:quote:${symbolId}`;
}
