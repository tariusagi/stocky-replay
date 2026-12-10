import type { Candle, Interval } from '@stocky/core';
import { adr, adx, atr, macd, obv, rsi, sma, stochastic, type OHLCV } from '@stocky/indicators';
import { formatCompact } from './format';
import { type IndicatorKind, sectorRankLevel } from './indicators';
import { alignedIndexCloses, barsFor, oneilRelativeStrength, vnindexRelativeStrength } from '@/lib/relative-strength';
import { pointOfBar } from '@/lib/sector-rank-series';
import { type RankLevel, type SectorRankPoint, peersOf, rankOf } from '@stocky/db/pure';

/**
 * What a sector rank pane reads its readout from: the stock's rank points, and how the readout is worded in the reader's language (given
 * the level, the rank and the number of stocks it is among, both as text).
 */
export interface SectorRankReadout {
  points: readonly SectorRankPoint[];
  words: (level: RankLevel, rank: string, peers: string) => string;
}

/** The last value at or before `index` that has one: the value the pane reads at that bar. */
function valueAt(values: ReadonlyArray<number | null | undefined>, index: number): number | null {
  for (let i = Math.min(index, values.length - 1); i >= 0; i--) {
    const value = values[i];
    if (value != null) return value;
  }
  return null;
}

/** The index of the last bar that opens at or before `time`: -1 when the bars all open after it. */
function indexAtOrBefore(candles: readonly Candle[], time: number): number {
  let found = -1;
  for (let i = 0; i < candles.length && candles[i]!.time <= time; i++) found = i;
  return found;
}

function percent(value: number | null, digits: number): string | null {
  const text = fixed(value, digits);
  return text === null ? null : `${text}%`;
}

function fixed(value: number | null, digits: number): string | null {
  return value === null ? null : value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/**
 * The value of a separate-pane indicator at a bar, as the heading shows it after the gear: the RSI, the ATR, the OBV, the volume against
 * its average, %K and %D, MACD and its signal. `atTime` is the bar under the crosshair (ms); with none, the newest bar. Null where the
 * indicator has no pane, or no bar up to that point has a value.
 */
export function oscillatorReadout(
  indicator: { kind: IndicatorKind; params: Record<string, number> },
  candles: readonly Candle[],
  atTime: number | null = null,
  indexCandles: readonly Candle[] | null = null,
  sectorRank: SectorRankReadout | null = null,
  interval: Interval = '1d',
): string | null {
  const { kind, params } = indicator;
  if (candles.length === 0) return null;
  const index = atTime === null ? candles.length - 1 : indexAtOrBefore(candles, atTime);
  if (index < 0) return null;
  const closes = candles.map((candle) => candle.close);
  const ohlcv: readonly OHLCV[] = candles;
  switch (kind) {
    case 'rsi':
      return fixed(valueAt(rsi(closes, params.period), index), 1);
    case 'atr':
      return fixed(valueAt(atr(ohlcv, params.period), index), 2);
    case 'adr': {
      const percent = params.unit === 1;
      const value = fixed(valueAt(adr(ohlcv, params.period, percent), index), 2);
      return value === null ? null : percent ? `${value}%` : value;
    }
    case 'obv': {
      const value = valueAt(obv(ohlcv), index);
      return value === null ? null : formatCompact(value);
    }
    case 'oneilRs':
      return percent(valueAt(oneilRelativeStrength(closes, interval), index), 1);
    case 'vnindexRs':
      if (!indexCandles) return null;
      return percent(valueAt(vnindexRelativeStrength(closes, alignedIndexCloses(candles, indexCandles), barsFor(params.period!, interval)), index), 1);
    case 'sectorRank':
    case 'relativeStrengthRank': {
      // The rank on the bar under the crosshair, and how many stocks it was among that session (the same node's, at the level shown;
      // every scored stock for the market-wide one).
      if (!sectorRank) return null;
      const level: RankLevel = kind === 'relativeStrengthRank' ? 'market' : sectorRankLevel(params);
      const point = pointOfBar(candles, sectorRank.points, index);
      const rank = rankOf(point, level);
      if (!point || rank === null) return null;
      return sectorRank.words(level, fixed(rank, 0)!, fixed(peersOf(point, level), 0)!);
    }
    case 'volume': {
      const volume = candles[index]!.volume;
      if (!params.showAverage) return formatCompact(volume);
      const average = valueAt(sma(candles.map((candle) => candle.volume), params.average!), index);
      return average === null ? formatCompact(volume) : `${formatCompact(volume)} / ${formatCompact(average)}`;
    }
    case 'adx': {
      const result = adx(ohlcv, params.period);
      // Only the lines that are shown.
      const shown = [
        params.showAdx === 0 ? null : result.adx,
        params.showPlusDi === 0 ? null : result.plusDi,
        params.showMinusDi === 0 ? null : result.minusDi,
      ].filter((line): line is NonNullable<typeof line> => line !== null);
      const values = shown.map((line) => fixed(valueAt(line, index), 1));
      return values.length === 0 || values.some((v) => v === null) ? null : values.join(' / ');
    }
    case 'stochastic': {
      const result = stochastic(ohlcv, params.period, params.smoothK, params.smoothD);
      const k = fixed(valueAt(result.k, index), 1);
      const d = fixed(valueAt(result.d, index), 1);
      return k === null || d === null ? null : `${k} / ${d}`;
    }
    case 'macd': {
      const result = macd(closes, params.fast, params.slow, params.signal);
      const line = fixed(valueAt(result.macd, index), 2);
      const signal = fixed(valueAt(result.signal, index), 2);
      return line === null || signal === null ? null : `${line} / ${signal}`;
    }
    default:
      return null;
  }
}
