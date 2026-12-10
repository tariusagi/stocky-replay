import { type OHLCV } from './types';

/**
 * Volume profile: how much traded at each price, over a run of bars.
 *
 * The price range of the bars (the lowest low to the highest high) is cut into `rows` equal bands, and each bar's volume is
 * spread evenly over the bands its own high-to-low range touches. That is what charting platforms do with bars alone, since
 * the volume inside a bar is not known by price. A bar that closed at or above its open counts as up volume, the others as
 * down volume, so each band can show who was pushing the price there.
 */

export interface ProfileRow {
  /** The band's lower and upper price. The bands tile the range without gaps. */
  low: number;
  high: number;
  volume: number;
  /** The part of `volume` from bars that closed at or above their open, and the rest. They add up to `volume`. */
  up: number;
  down: number;
}

export interface VolumeProfile {
  /** The price range of the bars: the lowest low and the highest high. */
  low: number;
  high: number;
  /** Lowest band first. */
  rows: ProfileRow[];
  /** The most volume in any one band, and the total over all. */
  maxVolume: number;
  total: number;
  /** The band with the most volume: the point of control. */
  pocIndex: number;
  /** The bands, inclusive, that hold `valueAreaPct` of the volume around the point of control: the value area. */
  valueAreaFrom: number;
  valueAreaTo: number;
}

export const PROFILE_DEFAULTS = { rows: 24, valueAreaPct: 70 } as const;

/**
 * The profile of these bars, or null when there is nothing to profile: no bars, or no volume at all.
 *
 * The point of control is the band with the most volume; on a tie the one nearest the middle of the range wins, so the answer
 * does not lean to one end. The value area grows from it one band at a time, always taking the neighbour with more volume
 * (the upper one on a tie), until it holds `valueAreaPct` percent of the total.
 */
export function volumeProfile(
  candles: readonly OHLCV[],
  rows: number = PROFILE_DEFAULTS.rows,
  valueAreaPct: number = PROFILE_DEFAULTS.valueAreaPct,
): VolumeProfile | null {
  if (!Number.isInteger(rows) || rows < 1) throw new RangeError(`volumeProfile: rows must be a positive integer, got ${rows}`);
  if (candles.length === 0) return null;
  let low = Infinity;
  let high = -Infinity;
  for (const bar of candles) {
    if (bar.low < low) low = bar.low;
    if (bar.high > high) high = bar.high;
  }
  // A range with no height holds one band: all the volume sits at that price.
  const count = high > low ? rows : 1;
  const step = high > low ? (high - low) / count : 0;
  const bands: ProfileRow[] = Array.from({ length: count }, (_, i) => ({
    low: low + i * step,
    high: i === count - 1 ? high : low + (i + 1) * step,
    volume: 0,
    up: 0,
    down: 0,
  }));

  const bandOf = (price: number): number => (step === 0 ? 0 : Math.min(count - 1, Math.max(0, Math.floor((price - low) / step))));
  let total = 0;
  for (const bar of candles) {
    if (!(bar.volume > 0)) continue;
    const from = bandOf(bar.low);
    const to = bandOf(bar.high);
    const share = bar.volume / (to - from + 1);
    const upBar = bar.close >= bar.open;
    for (let i = from; i <= to; i++) {
      bands[i]!.volume += share;
      if (upBar) bands[i]!.up += share;
      else bands[i]!.down += share;
    }
    total += bar.volume;
  }
  if (!(total > 0)) return null;

  let pocIndex = 0;
  const middle = (count - 1) / 2;
  for (let i = 1; i < count; i++) {
    const better = bands[i]!.volume > bands[pocIndex]!.volume;
    const tie = bands[i]!.volume === bands[pocIndex]!.volume && Math.abs(i - middle) < Math.abs(pocIndex - middle);
    if (better || tie) pocIndex = i;
  }

  const wanted = (total * Math.min(100, Math.max(0, valueAreaPct))) / 100;
  let valueAreaFrom = pocIndex;
  let valueAreaTo = pocIndex;
  let held = bands[pocIndex]!.volume;
  while (held < wanted && (valueAreaFrom > 0 || valueAreaTo < count - 1)) {
    const above = valueAreaTo < count - 1 ? bands[valueAreaTo + 1]!.volume : -1;
    const below = valueAreaFrom > 0 ? bands[valueAreaFrom - 1]!.volume : -1;
    if (above >= below) {
      valueAreaTo += 1;
      held += above;
    } else {
      valueAreaFrom -= 1;
      held += below;
    }
  }

  let maxVolume = 0;
  for (const band of bands) if (band.volume > maxVolume) maxVolume = band.volume;
  return { low, high, rows: bands, maxVolume, total, pocIndex, valueAreaFrom, valueAreaTo };
}
