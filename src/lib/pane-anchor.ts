import type { LineData, Time, UTCTimestamp } from 'lightweight-charts';

/**
 * The points of a pane's hidden anchor: a value on every candle, so the pane's time scale ends on the same bar as the price chart's.
 *
 * The panes are kept on the price chart's window by logical index (`use-chart-sync`), and lightweight-charts measures a window from a
 * chart's base index: the last bar any of its series has a value on, whitespace not counted. It also never lets the right edge sit more
 * than a screen's width of bars past that index, and pulls the window back when it does (each time the bar spacing changes, as on a
 * pinch). A pane whose line has no value on its last bars (an index or a sector has no sector rank and no RS rank, so those panes are
 * whitespace throughout) had its base index far back, often at bar 0: its window was pulled back to the earliest bars, and the sync
 * passed that on to the price chart. With the anchor, every pane's base index is the last candle, as the price chart's is.
 */
export function paneAnchorPoints(candles: readonly { time: number }[]): LineData<Time>[] {
  // Seconds, as lightweight-charts counts them, from the candles' milliseconds: the same times as the pane's own points.
  return candles.map((candle) => ({ time: Math.floor(candle.time / 1000) as UTCTimestamp, value: 0 }));
}

/** The price scale the anchor sits on: its own, hidden, so it never moves the pane's own scale. */
export const PANE_ANCHOR_SCALE = 'pane-anchor';
