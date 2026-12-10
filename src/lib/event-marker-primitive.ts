import type { IPanePrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, Time } from 'lightweight-charts';
import type { ChartEvent } from './chart-events';

/** One dated event's mark on the chart: a letter in a coloured circle, on the row above the time axis. */
export interface EventMarker {
  /** Where the mark sits across the pane, in pixels. */
  x: number;
  /** How many marks sit below this one on the same bar: 0 is the bottom mark, and the rest stack upward. */
  row: number;
  letter: string;
  color: string;
  /** The events the mark stands for, shown in its tooltip. */
  events: ChartEvent[];
}

/** The mark's radius, in pixels. */
export const EVENT_MARK_RADIUS = 7;
/** How far the bottom mark sits above the bottom of the pane, in pixels: right above the time axis. */
const ROW_INSET = 14;
/** How far apart two stacked marks on one bar sit, centre to centre, in pixels. */
export const EVENT_MARK_STACK = EVENT_MARK_RADIUS * 2 + 3;

/** The y of the bottom mark in a pane of this height. */
export function eventRowY(height: number): number {
  return height - ROW_INSET;
}

/** The y of a mark in a pane of this height: the bottom row sits at the row's y, and each row above it steps up. */
export function eventMarkY(height: number, row: number): number {
  return eventRowY(height) - row * EVENT_MARK_STACK;
}

/** The mark under a pointer, if any, in a pane of this height. */
export function eventMarkerAt(markers: readonly EventMarker[], x: number, y: number, height: number): EventMarker | null {
  for (const marker of markers) {
    if (Math.hypot(marker.x - x, eventMarkY(height, marker.row) - y) <= EVENT_MARK_RADIUS + 2) return marker;
  }
  return null;
}

export interface EventMarkerPrimitiveOptions {
  /** The marks to paint now. Called on every repaint, so it reads the chart's current scales. */
  markers: () => readonly EventMarker[];
}

export interface EventMarkerPrimitiveHandle extends IPanePrimitive<Time> {
  /** Asks the pane to paint again, for a change the chart's own scales did not make. */
  refresh(): void;
  /** The height of the pane when it last painted, so a pointer can be read against the row of marks. */
  height(): number;
}

/** The row of event marks, painted over the candles at the bottom of the price pane. */
export function eventMarkerPrimitive(options: EventMarkerPrimitiveOptions): EventMarkerPrimitiveHandle {
  let repaint: (() => void) | null = null;
  let paintedHeight = 0;

  const renderer: IPrimitivePaneRenderer = {
    draw: (target) => {
      target.useMediaCoordinateSpace(({ context, mediaSize }) => {
        paintedHeight = mediaSize.height;
        const markers = options.markers();
        if (markers.length === 0) return;
        context.save();
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.font = 'bold 9px ui-sans-serif, system-ui, sans-serif';
        context.lineWidth = 1.5;
        for (const marker of markers) {
          // An outlined ring with its letter in the same colour, as the chart's event marks are drawn.
          const y = eventMarkY(mediaSize.height, marker.row);
          context.beginPath();
          context.arc(marker.x, y, EVENT_MARK_RADIUS, 0, Math.PI * 2);
          context.strokeStyle = marker.color;
          context.stroke();
          context.fillStyle = marker.color;
          context.fillText(marker.letter, marker.x, y + 0.5);
        }
        context.restore();
      });
    },
  };

  const view: IPrimitivePaneView = { zOrder: () => 'top', renderer: () => renderer };
  return {
    attached: (param) => {
      repaint = param.requestUpdate;
    },
    detached: () => {
      repaint = null;
    },
    paneViews: () => [view],
    refresh: () => repaint?.(),
    height: () => paintedHeight,
  };
}
