/**
 * Whether the symbol chart draws its grid lines (on the price chart and every pane). A view only, kept in this browser like the
 * other chart view settings. The grid is shown until the reader hides it.
 */

const STORAGE_KEY = 'stocky-chart-grid';

/** The saved choice back from text: shown unless it was saved as hidden. */
export function parseChartGrid(text: string | null | undefined): boolean {
  return text !== '0';
}

export function readChartGrid(): boolean {
  try {
    return parseChartGrid(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return true;
  }
}

export function writeChartGrid(shown: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, shown ? '1' : '0');
  } catch {
    // Storage blocked: the choice is just not remembered.
  }
}
