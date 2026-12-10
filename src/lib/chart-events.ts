/**
 * A dividend's dates as the chart shows them: the ex-date, the record date, and the payment date of a cash or a stock dividend.
 */
export type ChartEventKind = 'cashExDate' | 'stockExDate' | 'recordDate' | 'cashPayment' | 'stockPayment';

/** The kinds the chart marks: a cash dividend's ex-date (D) and a stock dividend's ex-date (S). The others are listed under the figures only. */
export const CHART_EVENT_KINDS: readonly ChartEventKind[] = ['cashExDate', 'stockExDate'];

/** Every kind, in the order kinds on one bar are listed. */
const KIND_ORDER: readonly ChartEventKind[] = ['cashExDate', 'stockExDate', 'recordDate', 'cashPayment', 'stockPayment'];

/** One dated event on the chart: a Vietnamese calendar day, `YYYY-MM-DD`, and what it is. */
export interface ChartEvent {
  date: string;
  kind: ChartEventKind;
  /** What the dividend is, as the source words it, for the list beside the chart. */
  description: string;
}

/** The one letter each marked kind carries on the chart: D for a cash dividend's ex-date, S for a stock dividend's (split). */
export const CHART_EVENT_LETTER: Record<ChartEventKind, string> = {
  cashExDate: 'D',
  stockExDate: 'S',
  recordDate: 'R',
  cashPayment: 'P',
  stockPayment: 'P',
};

const DAY_MS = 86_400_000;

/** A bar the events are placed on: its open time, as the candles carry it. */
export interface EventBar {
  time: number;
}

export interface PlacedEvent {
  /** The open time of the bar the events fall on. */
  time: number;
  /** The kinds on the bar, in kind order. */
  kinds: ChartEventKind[];
  /** The shown events on the bar, each as it was given. */
  events: ChartEvent[];
}

/**
 * Where each shown event lands on the bars. A day with a bar of its own takes the day's first bar; a week's or a month's bar that
 * contains the day takes the last bar before it. An event with no bar to land on (before the loaded history) is left out, and the
 * events on one bar are kept together, in kind order.
 */
export function placeEvents(events: readonly ChartEvent[], bars: readonly EventBar[], shown: ReadonlySet<ChartEventKind>): PlacedEvent[] {
  if (bars.length === 0) return [];
  const placed = new Map<number, ChartEvent[]>();
  for (const event of events) {
    if (!shown.has(event.kind)) continue;
    const [year, month, day] = event.date.split('-').map(Number) as [number, number, number];
    const start = Date.UTC(year, month - 1, day);
    if (!Number.isFinite(start)) continue;
    const onDay = bars.find((bar) => bar.time >= start && bar.time < start + DAY_MS);
    const containing = [...bars].reverse().find((bar) => bar.time < start);
    const bar = onDay ?? containing;
    if (!bar) continue;
    const onBar = placed.get(bar.time) ?? [];
    onBar.push(event);
    placed.set(bar.time, onBar);
  }
  return [...placed.entries()]
    .sort(([a], [b]) => a - b)
    .map(([time, onBar]) => {
      const kinds = [...new Set(onBar.map((event) => event.kind))].sort((x, y) => KIND_ORDER.indexOf(x) - KIND_ORDER.indexOf(y));
      return { time, kinds, events: onBar };
    });
}

/** The events a dividend yields: its ex-date, its record date where known, and its payment date where known. */
export function eventsOfDividend(dividend: {
  kind: 'cash' | 'stock';
  exDate: string;
  recordDate: string | null;
  paymentDate: string | null;
  description: string;
}): ChartEvent[] {
  const exKind: ChartEventKind = dividend.kind === 'cash' ? 'cashExDate' : 'stockExDate';
  const events: ChartEvent[] = [{ date: dividend.exDate, kind: exKind, description: dividend.description }];
  if (dividend.recordDate) events.push({ date: dividend.recordDate, kind: 'recordDate', description: dividend.description });
  if (dividend.paymentDate) {
    events.push({ date: dividend.paymentDate, kind: dividend.kind === 'cash' ? 'cashPayment' : 'stockPayment', description: dividend.description });
  }
  return events;
}

/** The colour each kind is drawn in on the chart and in its menu: a colour that reads on both themes. */
export const EVENT_COLOR: Record<ChartEventKind, string> = {
  cashExDate: '#3b82f6',
  stockExDate: '#f59e0b',
  recordDate: '#64748b',
  cashPayment: '#10b981',
  stockPayment: '#a855f7',
};
