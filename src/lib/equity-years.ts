/** One calendar year (or, with dates hidden, one 365-day stretch) of an equity curve. */
export interface EquityYear {
  /** The calendar year, or the 1-based stretch number when dates are hidden. */
  year: number;
  /** Equity going in: the previous year's last value, or the starting balance. */
  start: number;
  end: number;
  pnl: number;
  /** P&L over `start`, in percent. */
  pnlPercent: number;
  /** The deepest fall within the year from its running peak (the start counts), in percent (≥ 0). */
  drawdownPercent: number;
}

const VIETNAM_OFFSET_MS = 7 * 3_600_000;
const YEAR_MS = 365 * 86_400_000;

/**
 * P&L, P&L % and drawdown % per year of an equity curve. `start` is the
 * equity before the first point (usually the initial balance). With
 * `relative`, years are 365-day stretches counted from the first point,
 * so no calendar date is given away.
 */
export function equityByYear(
  times: readonly number[],
  values: readonly number[],
  start: number,
  relative = false,
): EquityYear[] {
  const years: EquityYear[] = [];
  const first = times[0] ?? 0;
  let current: EquityYear | null = null;
  let peak = start;
  for (let i = 0; i < times.length; i++) {
    const value = values[i];
    if (value === undefined || !Number.isFinite(value)) continue;
    const time = times[i]!;
    const year = relative
      ? Math.floor((time - first) / YEAR_MS) + 1
      : new Date(time + VIETNAM_OFFSET_MS).getUTCFullYear();
    if (!current || current.year !== year) {
      const opening: number = current ? current.end : start;
      current = { year, start: opening, end: opening, pnl: 0, pnlPercent: 0, drawdownPercent: 0 };
      years.push(current);
      peak = opening;
    }
    current.end = value;
    if (value > peak) peak = value;
    if (peak > 0) current.drawdownPercent = Math.max(current.drawdownPercent, ((peak - value) / peak) * 100);
  }
  for (const year of years) {
    year.pnl = year.end - year.start;
    year.pnlPercent = year.start > 0 ? (year.pnl / year.start) * 100 : 0;
  }
  return years;
}
