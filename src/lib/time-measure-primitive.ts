import type { IPanePrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, Time } from 'lightweight-charts';
import type { Drawing, DrawingPoint } from './drawings';

/**
 * The "Time measure" drawing: the price measure turned on its side. Two vertical lines at the bars a drag ran between, a horizontal
 * arrow across between them, and the duration written at the arrow's head. A pane primitive like the price measure, for the same
 * reason: the arrow is not a price over time.
 */

export interface TimeMeasureLayout {
  /** The x of the bar the drag started at, and of the one it ended at. */
  start: number;
  end: number;
  /** The y the arrow runs along: the middle of the span, clear of both ends. */
  middle: number;
  /** The ends of the two vertical lines: the first point's y, and the last point's. */
  top: number;
  bottom: number;
}

export function timeMeasureLayout(first: { x: number; y: number }, last: { x: number; y: number }): TimeMeasureLayout {
  return {
    start: first.x,
    end: last.x,
    middle: (first.y + last.y) / 2,
    top: Math.min(first.y, last.y),
    bottom: Math.max(first.y, last.y),
  };
}

const HEAD_PX = 5;
const FONT_PX = 11;
const LABEL_GAP_PX = 4;
const FONT = `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif`;
/** A drag that stays level still shows its two bars: the lines run at least this far. */
const MIN_HEIGHT_PX = 24;

export interface TimeMeasurePrimitiveOptions {
  drawing: () => Pick<Drawing, 'a' | 'b'> | null;
  toPixel: (point: DrawingPoint) => { x: number; y: number } | null;
  /** The words at the arrow's head, from the two moments. */
  label: (aMs: number, bMs: number) => string;
  color: string;
  width?: number;
  dash?: 0 | 1 | 2;
}

export interface TimeMeasureHandle extends IPanePrimitive<Time> {
  refresh(): void;
}

export function timeMeasurePrimitive(options: TimeMeasurePrimitiveOptions): TimeMeasureHandle {
  let repaint: (() => void) | null = null;

  const renderer: IPrimitivePaneRenderer = {
    draw: (target) => {
      const drawing = options.drawing();
      if (!drawing) return;
      const first = options.toPixel(drawing.a);
      const last = options.toPixel(drawing.b);
      if (!first || !last) return;
      const where = timeMeasureLayout(first, last);
      const rightward = where.end >= where.start;
      const half = Math.max(0, (MIN_HEIGHT_PX - (where.bottom - where.top)) / 2);
      const top = where.top - half;
      const bottom = where.bottom + half;

      target.useMediaCoordinateSpace(({ context }) => {
        context.save();
        context.strokeStyle = options.color;
        context.fillStyle = options.color;
        context.lineWidth = options.width ?? 1;
        context.setLineDash(options.dash === 2 ? [6, 4] : options.dash === 1 ? [1.5, 3] : []);

        context.beginPath();
        context.moveTo(where.start, top);
        context.lineTo(where.start, bottom);
        context.moveTo(where.end, top);
        context.lineTo(where.end, bottom);
        context.stroke();

        context.beginPath();
        context.moveTo(where.start, where.middle);
        context.lineTo(where.end, where.middle);
        context.stroke();
        const back = rightward ? -HEAD_PX : HEAD_PX;
        context.beginPath();
        context.moveTo(where.end + back, where.middle - HEAD_PX);
        context.lineTo(where.end, where.middle);
        context.lineTo(where.end + back, where.middle + HEAD_PX);
        context.stroke();

        // The duration, centred above the arrow.
        context.font = `${FONT_PX}px ${FONT}`;
        context.textAlign = 'center';
        context.textBaseline = 'bottom';
        context.fillText(options.label(drawing.a.time, drawing.b.time), (where.start + where.end) / 2, where.middle - LABEL_GAP_PX);
        context.restore();
      });
    },
  };

  const view: IPrimitivePaneView = { renderer: () => renderer };
  return {
    attached: (param) => {
      repaint = param.requestUpdate;
    },
    paneViews: () => [view],
    refresh: () => repaint?.(),
  };
}
