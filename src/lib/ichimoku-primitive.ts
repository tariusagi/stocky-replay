import type { IChartApi, IPrimitivePaneRenderer, IPrimitivePaneView, ISeriesApi, ISeriesPrimitive, SeriesType, Time } from 'lightweight-charts';
import type { CloudSegment } from './ichimoku-chart';

/**
 * The Ichimoku cloud: the area between the two spans, filled — the library draws lines, not the space between two of them.
 *
 * A series primitive on one of the span lines, so the cloud is drawn in the price pane with the pane's own scales and is
 * repainted with it on every pan, zoom, resize and theme change. It sits under the series (the candles and the lines draw over
 * it), and is filled in the up colour where span A is over span B and the down colour where it is under.
 */

export interface CloudStyle {
  /** Fill colours where span A is above span B, and where it is below (any CSS colour). */
  bullish: string;
  bearish: string;
  /** How opaque the fill is, 0 to 1: a cloud is a tint, not a block, so the candles read through it. */
  alpha: number;
}

export interface IchimokuCloudHandle extends ISeriesPrimitive<Time> {
  /** Replaces the cloud and redraws; an empty list clears it. */
  setCloud(segments: readonly CloudSegment[], style: CloudStyle): void;
}

export function ichimokuCloudPrimitive(): IchimokuCloudHandle {
  let segments: readonly CloudSegment[] = [];
  let style: CloudStyle = { bullish: '#26a69a', bearish: '#ef5350', alpha: 0.15 };
  let chart: IChartApi | null = null;
  let series: ISeriesApi<SeriesType, Time> | null = null;
  // Given by the pane when the primitive is attached; the only way to ask for a repaint.
  let repaint: (() => void) | null = null;

  const renderer: IPrimitivePaneRenderer = {
    draw: (target) => {
      if (!chart || !series || segments.length === 0) return;
      const timeScale = chart.timeScale();
      const placed = series;
      target.useMediaCoordinateSpace(({ context }) => {
        context.save();
        context.globalAlpha = style.alpha;
        for (const segment of segments) {
          // The points that the time and price scales can place: a time off the axis has no x.
          const upper: Array<[number, number]> = [];
          const lower: Array<[number, number]> = [];
          for (const point of segment.points) {
            const x = timeScale.timeToCoordinate(point.time as Time);
            const ya = placed.priceToCoordinate(point.a);
            const yb = placed.priceToCoordinate(point.b);
            if (x === null || ya === null || yb === null) continue;
            upper.push([x, ya]);
            lower.push([x, yb]);
          }
          if (upper.length < 2) continue;
          context.beginPath();
          context.moveTo(upper[0]![0], upper[0]![1]);
          for (let i = 1; i < upper.length; i++) context.lineTo(upper[i]![0], upper[i]![1]);
          for (let i = lower.length - 1; i >= 0; i--) context.lineTo(lower[i]![0], lower[i]![1]);
          context.closePath();
          context.fillStyle = segment.bullish ? style.bullish : style.bearish;
          context.fill();
        }
        context.restore();
      });
    },
  };

  const view: IPrimitivePaneView = { zOrder: () => 'bottom', renderer: () => renderer };
  return {
    attached: (param) => {
      chart = param.chart;
      series = param.series;
      repaint = param.requestUpdate;
    },
    detached: () => {
      chart = null;
      series = null;
      repaint = null;
    },
    paneViews: () => [view],
    setCloud: (next, nextStyle) => {
      segments = next;
      style = nextStyle;
      repaint?.();
    },
  };
}
