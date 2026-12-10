/**
 * Whether the chart is full screen, kept from one symbol to the next. Opening another symbol loads its page, which draws the chart
 * again, so the full-screen choice would be lost on the way; the browser stays full screen, so the chart must too. It is forgotten
 * as soon as the reader leaves the symbol pages.
 */

let fullscreenOnSymbols = false;

export function readCarriedFullscreen(): boolean {
  return fullscreenOnSymbols;
}

export function carryFullscreen(on: boolean): void {
  fullscreenOnSymbols = on;
}
