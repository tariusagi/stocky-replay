'use client';

import { useEffect, useState } from 'react';
import type { SectorRankPoint } from '@stocky/db/pure';

/**
 * A stock's sector ranks from `from` on (epoch ms), for the sector rank pane. Loaded only while `enabled` (a daily chart with the pane
 * shown), and again when the stock or the start changes. Null until they arrive, and whenever they are not for this stock and start, so a
 * pane is never drawn from another stock's ranks.
 */
export function useSectorRank(symbol: string, from: number, enabled: boolean): SectorRankPoint[] | null {
  const key = `${symbol}|${from}`;
  const [loaded, setLoaded] = useState<{ key: string; points: SectorRankPoint[] } | null>(null);

  useEffect(() => {
    if (!enabled || symbol === '') return;
    const controller = new AbortController();
    fetch(`/api/sector-rank?symbol=${encodeURIComponent(symbol)}&from=${from}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const body = (await response.json()) as { points?: SectorRankPoint[] };
        setLoaded({ key, points: body.points ?? [] });
      })
      .catch(() => {
        // Left out when it cannot load: the pane shows nothing rather than a line drawn from no ranks.
      });
    return () => controller.abort();
  }, [enabled, key, symbol, from]);

  return enabled && loaded?.key === key ? loaded.points : null;
}
