import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Candle } from '@stocky/core';
import { type PackIndex, type PackSymbol, encodeBars, fileNameOf } from '../src/local/pack';

export interface PackInput {
  symbols: Array<Omit<PackSymbol, 'first' | 'last' | 'bars'>>;
  /** Daily bars by symbol id, oldest first. */
  bars: Map<string, Candle[]>;
  vnindex: Candle[];
  /** The Vietnamese market's trading days, YYYY-MM-DD. */
  tradingDays: string[];
}

/** Rounds away the noise a double carries (0.1 + 0.2), without touching a real price. */
function clean(value: number): number {
  return Math.round(value * 1e8) / 1e8;
}

function compact(bars: readonly Candle[]): Candle[] {
  return bars.map((b) => ({ time: b.time, open: clean(b.open), high: clean(b.high), low: clean(b.low), close: clean(b.close), volume: clean(b.volume) }));
}

/** Writes the pack the site serves: `index.json`, one `bars/<symbol>.json` each, `vnindex.json` and `trading-days.json`. */
export function writePack(input: PackInput, outDir: string): PackIndex {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, 'bars'), { recursive: true });
  const symbols: PackSymbol[] = [];
  for (const meta of [...input.symbols].sort((a, b) => a.id.localeCompare(b.id))) {
    const bars = compact(input.bars.get(meta.id) ?? []);
    if (bars.length === 0) continue;
    symbols.push({ ...meta, first: bars[0]!.time, last: bars[bars.length - 1]!.time, bars: bars.length });
    writeFileSync(join(outDir, 'bars', `${fileNameOf(meta.id)}.json`), JSON.stringify(encodeBars(bars)));
  }
  const index: PackIndex = { version: 1, generatedAt: new Date().toISOString(), symbols };
  writeFileSync(join(outDir, 'index.json'), JSON.stringify(index));
  writeFileSync(join(outDir, 'vnindex.json'), JSON.stringify(encodeBars(compact(input.vnindex))));
  writeFileSync(join(outDir, 'trading-days.json'), JSON.stringify(input.tradingDays));
  return index;
}
