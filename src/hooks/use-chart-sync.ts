'use client';

import { useMemo } from 'react';
import type { IChartApi, ISeriesApi, LogicalRange, MouseEventParams, SeriesType } from 'lightweight-charts';

/**
 * Keeps the time axis of several charts locked together.
 *
 * The price pane, RSI and MACD are separate `createChart` instances — lightweight
 * charts cannot stack panes on one chart — so without this, scrolling or zooming
 * the price chart leaves the oscillators behind and the reader is comparing two
 * different time windows. That is worse than showing no oscillator at all.
 *
 * The crosshair is shared the same way: pointing at one pane draws its vertical
 * line through every pane, since a reader following a bar down from the price to
 * the RSI is comparing them at one moment. Each chart says which of its series
 * the line should sit on, as the library asks for one to place a crosshair.
 */
export interface ChartSyncGroup {
  register: (chart: IChartApi, series?: () => ISeriesApi<SeriesType> | null | undefined) => () => void;
  /**
   * Stops a chart's own window changes from reaching its peers. Loading new data resets a chart's window, and that reset is not the
   * reader's zoom: a pane holds while it loads, so its reset is not passed on to the price chart.
   */
  hold: (chart: IChartApi) => void;
  /** Lets a held chart's changes through again, and moves it to the group's window. */
  release: (chart: IChartApi) => void;
}

export function useChartSync(): ChartSyncGroup {
  return useMemo(createChartSync, []);
}

/** A group of charts kept on one window and one crosshair. See `useChartSync`. */
export function createChartSync(): ChartSyncGroup {
  const charts = new Map<IChartApi, (() => ISeriesApi<SeriesType> | null | undefined) | undefined>();
  // Same guard for the crosshair: placing it on a peer fires that peer's own move.
  let mirroring = false;
  // Re-entrancy guard: applying a range to a peer fires its own change event,
  // which would otherwise bounce back and forth indefinitely.
  let applying = false;
  // The charts whose window changes are not passed on (see `hold`).
  const held = new Set<IChartApi>();

  /** Moves a chart to the window of a peer that is not held: the group's window, as a new pane adopts it. */
  function adopt(chart: IChartApi): void {
    for (const peer of charts.keys()) {
      if (peer === chart || held.has(peer)) continue;
      const range = peer.timeScale().getVisibleLogicalRange();
      if (range) {
        applying = true;
        try {
          chart.timeScale().setVisibleLogicalRange(range);
        } catch {
          // Ignore: the chart will simply keep its own range.
        } finally {
          applying = false;
        }
      }
      break;
    }
  }

  function broadcast(source: IChartApi, range: LogicalRange | null): void {
    if (applying || range === null || held.has(source)) return;
    applying = true;
    try {
      for (const chart of charts.keys()) {
        if (chart === source) continue;
        try {
          chart.timeScale().setVisibleLogicalRange(range);
        } catch {
          // A chart disposed between registration and this tick; drop it.
          charts.delete(chart);
        }
      }
    } finally {
      applying = false;
    }
  }

  return {
    register(chart, series) {
      charts.set(chart, series);
      const handler = (range: LogicalRange | null) => broadcast(chart, range);
      chart.timeScale().subscribeVisibleLogicalRangeChange(handler);

      const onCrosshair = (param: MouseEventParams) => {
        if (mirroring) return;
        mirroring = true;
        try {
          for (const [peer, peerSeries] of charts) {
            if (peer === chart) continue;
            try {
              const target = peerSeries?.();
              const point = target && param.logical != null ? target.dataByIndex(param.logical) : null;
              const raw = point ? ('value' in point ? point.value : (point as { close?: number }).close) : undefined;
              const price = typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
              // Off the chart, or nothing on this bar of the peer: no line there.
              if (!param.time || !target || price === null) peer.clearCrosshairPosition();
              else peer.setCrosshairPosition(price, param.time, target);
            } catch {
              // A chart disposed between registration and this move; drop it.
              charts.delete(peer);
            }
          }
        } finally {
          mirroring = false;
        }
      };
      chart.subscribeCrosshairMove(onCrosshair);

      // Adopt the group's current window so a newly added pane lines up
      // immediately instead of starting at its own default zoom.
      adopt(chart);

      return () => {
        try {
          chart.timeScale().unsubscribeVisibleLogicalRangeChange(handler);
          chart.unsubscribeCrosshairMove(onCrosshair);
        } catch {
          // Chart already removed.
        }
        charts.delete(chart);
        held.delete(chart);
      };
    },
    hold(chart) {
      held.add(chart);
    },
    release(chart) {
      held.delete(chart);
      if (charts.has(chart)) adopt(chart);
    },
  };
}
