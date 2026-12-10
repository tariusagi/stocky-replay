import type { Market } from './market';
import {
  type CandleRange,
  type MarketDataProvider,
  type StreamHandlers,
  type Unsubscribe,
  UnsupportedSymbolError,
} from './provider';
import type { Candle, Interval, Quote } from './quote';
import { type SymbolRef, parseSymbolId } from './symbol';

/**
 * Routes a symbol to the provider that serves its market. Registering
 * `SsiProvider` or `VnstockProvider` here is the entire cost of adding Vietnam;
 * no caller changes.
 *
 * Later registrations win, which lets a paid feed override a free one at boot
 * without touching the call sites.
 */
export class ProviderRegistry {
  readonly #byMarket = new Map<Market, MarketDataProvider>();

  register(provider: MarketDataProvider): this {
    for (const market of provider.markets) {
      this.#byMarket.set(market, provider);
    }
    return this;
  }

  get(market: Market): MarketDataProvider | undefined {
    return this.#byMarket.get(market);
  }

  /** @throws UnsupportedSymbolError when no provider serves the symbol's market. */
  forSymbol(symbolId: string): MarketDataProvider {
    const { market } = parseSymbolId(symbolId);
    const provider = this.#byMarket.get(market);
    if (!provider) throw new UnsupportedSymbolError(symbolId);
    return provider;
  }

  /**
   * Buckets symbols by their provider so callers can issue one batched upstream
   * request per venue instead of one per symbol.
   */
  groupBySymbol(symbolIds: string[]): Map<MarketDataProvider, string[]> {
    const groups = new Map<MarketDataProvider, string[]>();
    for (const id of symbolIds) {
      const provider = this.forSymbol(id);
      const bucket = groups.get(provider);
      if (bucket) bucket.push(id);
      else groups.set(provider, [id]);
    }
    return groups;
  }

  get markets(): Market[] {
    return [...this.#byMarket.keys()];
  }

  get providers(): MarketDataProvider[] {
    return [...new Set(this.#byMarket.values())];
  }
}

/**
 * One {@link MarketDataProvider} over every provider in a registry: each call
 * goes to the provider serving each symbol's market. Lets code written
 * against a single provider (the gateway's hub) serve every market at once.
 */
export class RoutingProvider implements MarketDataProvider {
  readonly id = 'routing';

  constructor(private readonly registry: ProviderRegistry) {}

  get markets(): readonly Market[] {
    return this.registry.markets;
  }

  supports(market: Market): boolean {
    return this.registry.get(market) !== undefined;
  }

  async listSymbols(): Promise<SymbolRef[]> {
    const lists = await Promise.all(this.registry.providers.map((p) => p.listSymbols()));
    return lists.flat();
  }

  async searchSymbols(query: string, limit = 20): Promise<SymbolRef[]> {
    const lists = await Promise.all(
      this.registry.providers.map((p) => p.searchSymbols(query, limit).catch(() => [])),
    );
    return lists.flat().slice(0, limit);
  }

  async getQuotes(symbolIds: string[]): Promise<Quote[]> {
    const groups = this.registry.groupBySymbol(symbolIds);
    const results = await Promise.all([...groups].map(([p, ids]) => p.getQuotes(ids)));
    return results.flat();
  }

  getCandles(range: CandleRange): Promise<Candle[]> {
    return this.registry.forSymbol(range.symbolId).getCandles(range);
  }

  subscribe(
    symbolIds: string[],
    handlers: StreamHandlers,
    options?: { intervals?: Interval[] },
  ): Unsubscribe {
    const stops: Unsubscribe[] = [];
    for (const [provider, ids] of this.registry.groupBySymbol(symbolIds)) {
      if (!provider.subscribe) {
        handlers.onError?.(new Error(`Provider ${provider.id} has no streaming support`));
        continue;
      }
      stops.push(provider.subscribe(ids, handlers, options));
    }
    return () => {
      for (const stop of stops) stop();
    };
  }
}
