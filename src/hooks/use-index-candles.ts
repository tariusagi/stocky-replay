'use client';

import { useEffect, useMemo, useState } from 'react';
import type { Candle, Interval } from '@stocky/core';
import { CHART_BARS } from '@/lib/gateway-client';
import { indexBarsUntil } from '@/lib/index-bars';
import { shownCandles } from '@/lib/replay-price-scale';

/** VN-Index's candles on the chart's interval, for the relative-strength pane. Loaded only while `enabled`; null until they arrive. */
export const VNINDEX_SYMBOL = 'HOSE:VNINDEX';

export function useIndexCandles(interval: Interval, enabled: boolean): Candle[] | null {
  const [loaded, setLoaded] = useState<{ interval: Interval; candles: Candle[] } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetch(`/api/candles?symbol=${encodeURIComponent(VNINDEX_SYMBOL)}&interval=${interval}&limit=${CHART_BARS}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const body = (await response.json()) as { candles?: Candle[] };
        setLoaded({ interval, candles: body.candles ?? [] });
      })
      .catch(() => {
        // Left out when it cannot load: the pane shows nothing rather than a line drawn against the wrong bars.
      });
    return () => controller.abort();
  }, [enabled, interval]);

  return enabled && loaded?.interval === interval ? loaded.candles : null;
}

/** Where a replay's VN-Index bars come from, and the clock they are cut at (see `useReplayIndexCandles`). */
export interface ReplayIndexSource {
  /** The session's route, e.g. `/api/replay/<id>/index`. */
  url: string;
  /** The replay clock, ms: only index bars that are over by then are shown. */
  cutoff: number;
  /** The factor the session shows its prices at (see `replay-price-scale`); 1 when they are real. */
  scale?: number;
}

/**
 * VN-Index's bars for a replay: the whole series is fetched once per interval, and cut at the replay's clock so nothing after it
 * shows. Null until they arrive, and while `enabled` is false.
 */
export function useReplayIndexCandles(source: ReplayIndexSource | undefined, interval: '1d' | '1w' | '1M', enabled: boolean): Candle[] | null {
  const [loaded, setLoaded] = useState<{ url: string; interval: string; candles: Candle[] } | null>(null);
  const url = source?.url;
  useEffect(() => {
    if (!enabled || !url) return;
    const controller = new AbortController();
    fetch(`${url}?interval=${interval}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const body = (await response.json()) as { candles?: Candle[] };
        setLoaded({ url, interval, candles: body.candles ?? [] });
      })
      .catch(() => {
        // Left out when it cannot load: the pane shows nothing rather than a wrong index.
      });
    return () => controller.abort();
  }, [enabled, url, interval]);
  const cutoff = source?.cutoff ?? 0;
  const scale = source?.scale ?? 1;
  return useMemo(
    () =>
      enabled && loaded !== null && loaded.url === url && loaded.interval === interval
        ? shownCandles(indexBarsUntil(loaded.candles, interval, cutoff), scale)
        : null,
    [enabled, loaded, url, interval, cutoff, scale],
  );
}
