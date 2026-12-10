'use client';

import { useCallback, useEffect, useState } from 'react';
import { exitKind, parseReplayState, toNumber, tradeStats } from '@stocky/db/pure';
import { ReplaySessionsView, type ReplaySessionSummary } from '@/components/replay/replay-sessions-view';
import { displayTicker, priceCurrency } from '@/lib/format';
import { HIDDEN_SYMBOL_LABEL } from '@/lib/hidden-symbol';
import { floatingDrawdown } from '@/lib/replay-drawdown';
import { replaySymbolOptions } from '@/lib/replay-symbol-options';
import type { ReplaySymbolOption } from '@/lib/replay';
import { sanitizeComment } from '@/lib/review-comment';
import { ReloadContext } from '@/lib/use-router';
import { loadIndex } from '@/local/pack';
import { replayRepository } from '@/local/repository';

interface Loaded {
  sessions: ReplaySessionSummary[];
  symbols: ReplaySymbolOption[];
}

async function load(): Promise<Loaded> {
  const [sessions, ranges, states, index] = await Promise.all([
    replayRepository.list(),
    replayRepository.archiveRanges(),
    replayRepository.states(),
    loadIndex(),
  ]);
  const stateById = new Map(states.map((row) => [row.id, row.state]));
  const refs = index.symbols.map((symbol) => ({ id: symbol.id, baseAsset: symbol.baseAsset, quoteAsset: symbol.quoteAsset }));
  const symbols = replaySymbolOptions(ranges, refs);
  const label = (id: string) => symbols.find((symbol) => symbol.id === id)?.label ?? displayTicker(id);

  const summaries = await Promise.all(
    sessions.map(async (session): Promise<ReplaySessionSummary> => {
      const hidden = session.hideSymbol && session.lockedAt === null;
      const state = parseReplayState(stateById.get(session.id), session.initialBalance);
      // With the open positions marked at the market: the fall the closed trades alone do not show.
      const floating = await floatingDrawdown({
        symbolId: session.symbolId,
        initialBalance: Number(session.initialBalance),
        startTime: session.startTime,
        cursor: session.cursorTime,
        baseInterval: session.baseInterval,
        costs: session.costs,
        lots: [...state.positions, ...state.closed].map((p) => ({
          symbolId: p.symbolId,
          side: p.side,
          quantity: toNumber(p.quantity),
          entryPrice: toNumber(p.entryPrice),
          openedAt: new Date(p.openedAt).getTime(),
          closedAt: p.closedAt ? new Date(p.closedAt).getTime() : null,
          realizedPnl: p.realizedPnl === null ? null : toNumber(p.realizedPnl),
        })),
      }).catch(() => undefined);
      return {
        floatingDrawdown: floating,
        id: session.id,
        name: session.name,
        description: session.description.trim(),
        clone: {
          randomSymbol: session.hideSymbol,
          obscurePrice: state.priceScale !== undefined,
          startTime: session.randomStart ? null : session.startTime,
          fillMode: session.fillMode,
          disableReset: session.disableReset,
          costs: session.costs,
        },
        reviewComment: sanitizeComment(session.reviewComment),
        symbolId: hidden ? '' : session.symbolId,
        symbolLabel: hidden ? HIDDEN_SYMBOL_LABEL : label(session.symbolId),
        currency: priceCurrency(session.symbolId) === 'VND' ? 'VND' : 'USD',
        initialBalance: Number(session.initialBalance),
        equity: Number(session.equity),
        startTime: session.startTime,
        cursorTime: session.cursorTime,
        initialInterval: session.initialInterval,
        hideDates: session.hideDates,
        locked: session.lockedAt !== null,
        createdAt: session.createdAt.getTime(),
        lastActiveAt: session.lastActiveAt.getTime(),
        stats: tradeStats(
          state.closed.map((p) => ({
            realizedPnl: toNumber(p.realizedPnl ?? '0'),
            openedAt: new Date(p.openedAt).getTime(),
            closedAt: new Date(p.closedAt ?? p.openedAt).getTime(),
            exitReason: exitKind(p),
            orderType: p.orderType,
            partial: p.partial,
            positionKey: `${p.symbolId}:${p.orderId ?? ''}:${new Date(p.openedAt).getTime()}:${p.entryPrice}`,
          })),
          Number(session.initialBalance),
        ),
      };
    }),
  );
  return { sessions: summaries, symbols };
}

/** The sessions list: what the server rendered for this page, read from the browser's storage. */
export function SessionsPage() {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    load().then(
      (loaded) => live && setData(loaded),
      (failed: unknown) => live && setError(failed instanceof Error ? failed.message : String(failed)),
    );
    return () => {
      live = false;
    };
  }, [version]);

  if (error) return <p className="text-sm text-down">{error}</p>;
  if (!data) return <p className="text-sm text-text-dim">…</p>;
  return (
    <ReloadContext.Provider value={reload}>
      <ReplaySessionsView sessions={data.sessions} symbols={data.symbols} />
    </ReloadContext.Provider>
  );
}
