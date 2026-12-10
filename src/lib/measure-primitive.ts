import type { IPanePrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, Time } from 'lightweight-charts';
import { type Drawing, type DrawingPoint, measurePct } from './drawings';

/**
 * The "Price measure" drawing: a vertical arrow from the level a drag started at
 * to the level it ended at, the two levels as horizontal lines running from the
 * first point to the last, and the move in per cent at the arrow's head.
 *
 * Drawn as a pane primitive rather than as a series, because the arrow is not a
 * price over time: a series point is one price at one bar, and the arrow stands
 * at a single moment between two levels. The library repaints primitives with the
 * pane, so a pan, a zoom, a resize and a theme change all bring the drawing with
 * them without any of that being tracked here.
 */

/** Where a measure is drawn on the pane, in pixels. */
export interface MeasureLayout {
  /** The ends of the two horizontal lines: the first point's x, and the last point's. */
  left: number;
  right: number;
  /** The x the vertical arrow stands at — the middle of the span, clear of both ends. */
  middle: number;
  /** The y of the level the drag started at, and of the level it ended at. */
  start: number;
  end: number;
}

/** Where a measure sits, from the pixels the two points it was dragged between are at. */
export function measureLayout(first: { x: number; y: number }, last: { x: number; y: number }): MeasureLayout {
  return {
    left: Math.min(first.x, last.x),
    right: Math.max(first.x, last.x),
    middle: (first.x + last.x) / 2,
    start: first.y,
    end: last.y,
  };
}

/** The head of the arrow: its half-width, and how far its barbs run back from the tip. */
const HEAD_PX = 5;
/** The label's size, and the gap between it and the level it sits against. */
const FONT_PX = 11;
const LABEL_GAP_PX = 4;
/** The app's own sans face, as much of it as a canvas can resolve. */
const FONT = `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif`;

export interface MeasurePrimitiveOptions {
  /** The drawing as it stands now, read on every repaint so a drag moves it as it is dragged. */
  drawing: () => Pick<Drawing, 'a' | 'b'> | null;
  /** Where a point sits on the pane now. */
  toPixel: (point: DrawingPoint) => { x: number; y: number } | null;
  /** The move, written at the arrow's head. */
  label: (percent: number) => string;
  /** The lines' colour: the theme's own text colour, so the drawing reads in either theme, or the reader's. */
  color: string;
  /** The lines' thickness and LineStyle number (solid 0, dotted 1, dashed 2); thin and solid unless given. */
  width?: number;
  dash?: 0 | 1 | 2;
}

export interface MeasureHandle extends IPanePrimitive<Time> {
  /**
   * Redraw it now. The pane repaints on a pan, a zoom and a resize by itself, but not when only a measure's own numbers
   * have changed — as they do on every step of a drag, and once more when it is let go.
   */
  refresh(): void;
}

export function measurePrimitive(options: MeasurePrimitiveOptions): MeasureHandle {
  // Given by the pane when the primitive is attached; the only way to ask for a repaint.
  let repaint: (() => void) | null = null;

  const renderer: IPrimitivePaneRenderer = {
    draw: (target) => {
      const drawing = options.drawing();
      if (!drawing) return;
      const first = options.toPixel(drawing.a);
      const last = options.toPixel(drawing.b);
      if (!first || !last) return;
      const where = measureLayout(first, last);
      // Pane pixels: the smaller y is the higher price, so a tip above the tail is a rise.
      const rising = where.end <= where.start;
      const percent = measurePct(drawing);

      target.useMediaCoordinateSpace(({ context }) => {
        context.save();
        context.strokeStyle = options.color;
        context.fillStyle = options.color;
        // Thin, as the tool is a reading rather than a mark on the market.
        context.lineWidth = options.width ?? 1;
        context.setLineDash(options.dash === 2 ? [6, 4] : options.dash === 1 ? [1.5, 3] : []);

        // The two levels, one from the first point to the last, one at the level it ended at.
        context.beginPath();
        context.moveTo(where.left, where.start);
        context.lineTo(where.right, where.start);
        context.moveTo(where.left, where.end);
        context.lineTo(where.right, where.end);
        context.stroke();

        // The arrow between them, and its head at the level the drag finished on.
        context.beginPath();
        context.moveTo(where.middle, where.start);
        context.lineTo(where.middle, where.end);
        context.stroke();
        const back = rising ? HEAD_PX : -HEAD_PX;
        context.beginPath();
        context.moveTo(where.middle - HEAD_PX, where.end + back);
        context.lineTo(where.middle, where.end);
        context.lineTo(where.middle + HEAD_PX, where.end + back);
        context.stroke();

        // The move, just past the head, on the side the arrow came from.
        context.font = `${FONT_PX}px ${FONT}`;
        context.textAlign = 'center';
        context.textBaseline = rising ? 'bottom' : 'top';
        context.fillText(options.label(percent), where.middle, where.end + (rising ? -LABEL_GAP_PX : LABEL_GAP_PX));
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
