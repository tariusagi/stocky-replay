import { displayTicker } from '@/lib/format';
import type { ReplaySymbolOption } from '@/lib/replay';

/** The symbols a replay can start on, as the New session and Clone dialogs list them: by label. */
export function replaySymbolOptions(
  ranges: ReadonlyArray<Pick<ReplaySymbolOption, 'firstTime' | 'lastTime' | 'bases'> & { symbolId: string }>,
  refs: ReadonlyArray<{ id: string; baseAsset: string | null; quoteAsset: string | null }>,
): ReplaySymbolOption[] {
  const label = (id: string) => {
    const ref = refs.find((s) => s.id === id);
    return ref?.baseAsset && ref.quoteAsset ? `${ref.baseAsset}/${ref.quoteAsset}` : displayTicker(id);
  };
  return ranges
    .map((range) => ({
      id: range.symbolId,
      label: label(range.symbolId),
      firstTime: range.firstTime,
      lastTime: range.lastTime,
      bases: range.bases,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
