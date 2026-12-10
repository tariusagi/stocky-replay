/**
 * Magnetic mode: a drawing's points snap to the open, high, low or close of the bar under the pointer. It is on until the reader turns
 * it off, and the choice is kept in this browser, as the pinned drawing tools are.
 */

const STORAGE_KEY = 'stocky-magnet-mode';

/** The saved choice back from text: on unless it was saved as off. */
export function parseMagnetMode(text: string | null): boolean {
  return text !== 'off';
}

export function readMagnetMode(): boolean {
  try {
    return parseMagnetMode(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return true;
  }
}

export function writeMagnetMode(on: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    // Storage blocked: the choice is just not remembered.
  }
}

/**
 * The price a magnetic point takes: whichever of the bar's four prices is nearest the pointer on the screen, or, where there is no
 * screen scale to measure on yet, nearest the price the pointer is at.
 */
export function nearestBarPrice(
  bar: { open: number; high: number; low: number; close: number },
  pointer: { y: number; price: number },
  coordinateOf: (price: number) => number | null,
): number {
  const candidates = [bar.open, bar.high, bar.low, bar.close];
  const onScreen = candidates.map((price) => ({ price, y: coordinateOf(price) }));
  if (onScreen.every((candidate) => candidate.y === null)) {
    return candidates.reduce((best, price) => (Math.abs(price - pointer.price) < Math.abs(best - pointer.price) ? price : best));
  }
  let best = candidates[0]!;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const { price, y } of onScreen) {
    const distance = y === null ? Number.POSITIVE_INFINITY : Math.abs(y - pointer.y);
    if (distance < bestDistance) {
      best = price;
      bestDistance = distance;
    }
  }
  return best;
}
