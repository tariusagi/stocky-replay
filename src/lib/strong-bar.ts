/**
 * The "Strong bar" indicator: a bar that moved a lot on a lot of volume, which the chart paints in a much brighter colour. A bar is
 * strong when its close moved more than `bodyPct` per cent from the previous bar's close (up or down), and its volume is at least `volumeRatio`
 * per cent of the average volume of the `average` bars before it (the bar itself is not in its own average, or a heavy bar would
 * lift the bar it is measured against).
 */
export interface StrongBarParams {
  /** The change of the close since the previous close, in per cent. (Named for the body it first measured; saved settings keep the key.) */
  bodyPct: number;
  volumeRatio: number;
  average: number;
}

/** The colours a strong bar is painted in until the reader picks others: a rising one and a falling one, far brighter than the usual. */
export const STRONG_BAR_COLORS = { up: '#39ff14', down: '#ff2d95' } as const;

export function strongBarParams(params: Record<string, number>): StrongBarParams {
  return { bodyPct: params.bodyPct ?? 5, volumeRatio: params.volumeRatio ?? 150, average: params.average ?? 20 };
}

/** Which bars are strong: `true` at an index where the bar is. Bars without `average` bars before them are never strong. */
export function strongBars(
  bars: ReadonlyArray<{ open: number; close: number; volume: number }>,
  params: StrongBarParams,
): boolean[] {
  const out: boolean[] = new Array(bars.length).fill(false);
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    // The sum of the `average` volumes before bar i.
    if (i > params.average) sum -= bars[i - params.average - 1]!.volume;
    if (i >= params.average && i >= 1) {
      const bar = bars[i]!;
      const mean = sum / params.average;
      const before = bars[i - 1]!.close;
      const change = before > 0 ? (Math.abs(bar.close - before) / before) * 100 : 0;
      out[i] = change > params.bodyPct && mean > 0 && bar.volume >= (mean * params.volumeRatio) / 100;
    }
    sum += bars[i]!.volume;
  }
  return out;
}

/** The colour each strong bar is painted in (its rising or falling one), null for the bars that are not strong. */
export function strongBarColors(
  bars: ReadonlyArray<{ open: number; close: number; volume: number }>,
  rule: { params: Record<string, number>; style?: { upColor?: string; downColor?: string } },
): (string | null)[] {
  const strong = strongBars(bars, strongBarParams(rule.params));
  return bars.map((bar, i) =>
    strong[i] ? (bar.close >= bar.open ? (rule.style?.upColor ?? STRONG_BAR_COLORS.up) : (rule.style?.downColor ?? STRONG_BAR_COLORS.down)) : null,
  );
}
