'use client';

import { useSyncExternalStore } from 'react';

/**
 * The bar under the crosshair of the main chart, for the panels beside it to read: published while the crosshair is on a chart that
 * shows VN-Index, and cleared when it leaves. The chart and the side panel are separate parts of the page, so they meet here.
 */
export interface CrosshairBar {
  symbolId: string;
  /** The bar's open time, epoch ms. */
  time: number;
  close: number;
  volume: number;
  /** The bar's length in ms: its interval. */
  span: number;
}

let current: CrosshairBar | null = null;
const listeners = new Set<() => void>();

/** Sets the bar under the crosshair (null when it leaves the chart) and tells every reader. */
export function publishCrosshairBar(bar: CrosshairBar | null): void {
  const same =
    bar === current ||
    (bar !== null &&
      current !== null &&
      bar.symbolId === current.symbolId &&
      bar.time === current.time &&
      bar.close === current.close &&
      bar.volume === current.volume &&
      bar.span === current.span);
  if (same) return;
  current = bar;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The bar under the crosshair right now, or null when the crosshair is not on a chart. */
export function useCrosshairBar(): CrosshairBar | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}
