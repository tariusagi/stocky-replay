/**
 * Whether the price chart shows its watermark: the ticker and company name, faint, behind the candles. A view only, kept in this
 * browser like the other chart view settings. Shown until the reader hides it.
 */

const STORAGE_KEY = 'stocky-chart-watermark';

/** The saved choice back from text: shown unless it was saved as hidden. */
export function parseChartWatermark(text: string | null | undefined): boolean {
  return text !== '0';
}

export function readChartWatermark(): boolean {
  try {
    return parseChartWatermark(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return true;
  }
}

export function writeChartWatermark(shown: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, shown ? '1' : '0');
  } catch {
    // Storage blocked: the choice is just not remembered.
  }
}
