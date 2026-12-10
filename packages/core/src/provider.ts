import type { Market } from './market';
import type { Candle, CandleUpdate, Interval, Quote, Tick } from './quote';
import type { SymbolRef } from './symbol';

export interface CandleRange {
  symbolId: string;
  interval: Interval;
  /** Inclusive lower bound, epoch ms. */
  from: number;
  /** Exclusive upper bound, epoch ms. */
  to: number;
  /** Provider-side cap on returned bars. */
  limit?: number;
}

export interface StreamHandlers {
  onTick?: (tick: Tick) => void;
  onCandle?: (update: CandleUpdate) => void;
  onError?: (error: Error) => void;
  /** Fired after a dropped connection is re-established and subscriptions replayed. */
  onReconnect?: () => void;
}

export type Unsubscribe = () => void;

/**
 * The single seam between Stocky and any market. Everything above this line —
 * charts, watchlists, portfolio maths, alerts, paper trading — is written against
 * these methods and knows nothing about Binance, SSI or vnstock.
 *
 * `subscribe` is optional on purpose: venues without a push feed simply omit it
 * and the gateway falls back to polling `getQuotes` on an interval.
 */
export interface MarketDataProvider {
  readonly id: string;
  readonly markets: readonly Market[];

  supports(market: Market): boolean;

  /** Full tradable universe, used to seed and refresh the symbols table. */
  listSymbols(): Promise<SymbolRef[]>;

  searchSymbols(query: string, limit?: number): Promise<SymbolRef[]>;

  getQuotes(symbolIds: string[]): Promise<Quote[]>;

  getCandles(range: CandleRange): Promise<Candle[]>;

  subscribe?(
    symbolIds: string[],
    handlers: StreamHandlers,
    options?: { intervals?: Interval[] },
  ): Unsubscribe;
}

/** Thrown when a provider is asked for a symbol it does not serve. */
export class UnsupportedSymbolError extends Error {
  constructor(symbolId: string) {
    super(`No provider registered for symbol: ${symbolId}`);
    this.name = 'UnsupportedSymbolError';
  }
}

/** Thrown when an upstream venue rejects or rate-limits a request. */
export class ProviderRequestError extends Error {
  constructor(
    readonly providerId: string,
    message: string,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(`[${providerId}] ${message}`, options);
    this.name = 'ProviderRequestError';
  }

  /** Rate limits and 5xx are worth retrying; 4xx generally is not. */
  get retryable(): boolean {
    if (this.status === undefined) return true;
    return this.status === 429 || this.status >= 500;
  }
}
