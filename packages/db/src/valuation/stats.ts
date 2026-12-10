/** Small statistics the valuation uses. Pure. */

/** The q-quantile (0 to 1) of numbers already sorted ascending, by linear interpolation between neighbours; null for none. */
export function quantile(sorted: readonly number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const at = Math.min(1, Math.max(0, q)) * (sorted.length - 1);
  const low = Math.floor(at);
  const high = Math.ceil(at);
  return sorted[low]! + (sorted[high]! - sorted[low]!) * (at - low);
}

export interface Spread {
  n: number;
  min: number;
  p25: number;
  median: number;
  p75: number;
  max: number;
}

/** The numbers' spread: smallest, quartiles, largest; null when there are none. */
export function spread(values: readonly number[]): Spread | null {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  return {
    n: sorted.length,
    min: sorted[0]!,
    p25: quantile(sorted, 0.25)!,
    median: quantile(sorted, 0.5)!,
    p75: quantile(sorted, 0.75)!,
    max: sorted[sorted.length - 1]!,
  };
}

/**
 * Where a value stands among others, 0 to 100: the share of them that are at or below it (so the lowest is near 0 and the highest 100). With ties,
 * the middle of the tied span, so a value equal to all of them reads 50 and not 100.
 */
export function percentRank(value: number, others: readonly number[]): number | null {
  const finite = others.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return null;
  let below = 0;
  let equal = 0;
  for (const v of finite) {
    if (v < value) below += 1;
    else if (v === value) equal += 1;
  }
  return ((below + equal / 2) / finite.length) * 100;
}
