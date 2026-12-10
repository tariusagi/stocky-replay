import { z } from 'zod';
import { type Market, marketSchema } from './market';

/**
 * Canonical symbol id, TradingView-style: `MARKET:TICKER` — e.g. `CRYPTO:BTCUSDT`,
 * `HOSE:VNM`. Every layer (URLs, database rows, websocket topics, Redis keys)
 * speaks this format, so routing to the right provider is a prefix lookup.
 */
export const symbolIdSchema = z
  .string()
  .regex(/^[A-Z_]+:[A-Z0-9._-]+$/, 'Expected MARKET:TICKER, e.g. CRYPTO:BTCUSDT')
  .refine((id) => marketSchema.safeParse(id.split(':', 1)[0]).success, {
    message: `Unknown market prefix`,
  });

export type SymbolId = string & { readonly __brand: 'SymbolId' };

export interface ParsedSymbol {
  market: Market;
  ticker: string;
}

export function formatSymbolId(market: Market, ticker: string): SymbolId {
  return `${market}:${ticker.toUpperCase()}` as SymbolId;
}

/** Throws on malformed input. Use {@link safeParseSymbolId} at trust boundaries. */
export function parseSymbolId(id: string): ParsedSymbol {
  const parsed = safeParseSymbolId(id);
  if (!parsed) throw new Error(`Invalid symbol id: ${id}`);
  return parsed;
}

export function safeParseSymbolId(id: string): ParsedSymbol | null {
  const idx = id.indexOf(':');
  if (idx <= 0) return null;
  const market = marketSchema.safeParse(id.slice(0, idx));
  const ticker = id.slice(idx + 1);
  if (!market.success || ticker.length === 0) return null;
  return { market: market.data, ticker };
}

export function marketOf(id: string): Market {
  return parseSymbolId(id).market;
}

/** Reference metadata for an instrument, independent of any price. */
export const symbolRefSchema = z.object({
  id: symbolIdSchema,
  market: marketSchema,
  ticker: z.string().min(1),
  /** Display name, e.g. "Bitcoin / TetherUS" or "Vinamilk". */
  name: z.string(),
  /** Currency the instrument is priced in. */
  currency: z.string().length(3),
  /** Base asset for crypto pairs (BTC in BTCUSDT); null for equities. */
  baseAsset: z.string().nullable().default(null),
  /** Quote asset for crypto pairs (USDT in BTCUSDT); null for equities. */
  quoteAsset: z.string().nullable().default(null),
  logoUrl: z.string().url().nullable().default(null),
  /** Smallest price increment the venue accepts. Drives display precision. */
  tickSize: z.number().positive().nullable().default(null),
  active: z.boolean().default(true),
});

export type SymbolRef = z.infer<typeof symbolRefSchema>;
