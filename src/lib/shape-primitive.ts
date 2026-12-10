import type { IPanePrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, Time } from 'lightweight-charts';
import { traceArc } from './arc';
import { NOTE_FONT, type NoteAlignH, type NoteAlignV, noteLayout } from './shape-geometry';
import { rayEnd } from './ray';

/**
 * The shapes the chart's drawing tools make besides lines: a rectangle, a Fibonacci retracement and a note. Each is worked out in
 * pixels from the drawing's points at every repaint (the caller maps them), so a pan, a zoom or a resize moves them with the chart.
 *
 * Colours are CSS colours, already at their opacity; widths are in pixels and dashes are lightweight-charts' LineStyle numbers.
 */
export type PixelShape =
  | {
      kind: 'rect';
      x0: number;
      y0: number;
      x1: number;
      y1: number;
      line: string;
      width: number;
      dash: 0 | 1 | 2;
      /** The background, or null for none. */
      fill: string | null;
    }
  | {
      /** A circle: its centre and radius in pixels. */
      kind: 'circle';
      x: number;
      y: number;
      r: number;
      line: string;
      width: number;
      dash: 0 | 1 | 2;
      fill: string | null;
    }
  | {
      /** A circular arc through its start, its end and a third point that sets how far it bows (see `arc.ts`). */
      kind: 'arc';
      from: { x: number; y: number };
      to: { x: number; y: number };
      via: { x: number; y: number };
      line: string;
      width: number;
      dash: 0 | 1 | 2;
      /** The background between the arc and its chord, or null for none. */
      fill: string | null;
      /** Small squares at its three points (while it is hovered or dragged). */
      handles: boolean;
    }
  | {
      kind: 'fib';
      from: { x: number; y: number };
      to: { x: number; y: number };
      levels: { y: number; label: string }[];
      line: string;
      width: number;
      dash: 0 | 1 | 2;
      /** The band between the 0% and the 100% levels, or null for none. */
      band: { y0: number; y1: number; fill: string } | null;
      text: string;
      textSize: number;
    }
  | {
      /** A long or short position: its box between two sides, with the stop loss, entry and target lines and the captions beyond the first and last. */
      kind: 'position';
      x0: number;
      x1: number;
      sl: number;
      entry: number;
      tp: number;
      slLine: string;
      entryLine: string;
      tpLine: string;
      width: number;
      dash: 0 | 1 | 2;
      /** The backgrounds between the stop loss and the entry, and between the entry and the target; null for none. */
      riskFill: string | null;
      rewardFill: string | null;
      slLabel: string;
      tpLabel: string;
      textSize: number;
      /** Small squares at the box's four corners (while the position is hovered or dragged). */
      handles: boolean;
    }
  | {
      /** A trend ray: from its start, through its second point, out to the pane's edge. */
      kind: 'ray';
      from: { x: number; y: number };
      through: { x: number; y: number };
      line: string;
      width: number;
      dash: 0 | 1 | 2;
    }
  | { kind: 'note'; x: number; y: number; text: string; color: string; background: string; size: number; horizontal?: NoteAlignH; vertical?: NoteAlignV; /** Draw the dot at its point (while it is hovered). */ dot?: boolean };

export interface ShapePrimitiveOptions {
  /** The shapes to paint now. Called on every repaint, so it reads the chart's current scales. */
  shapes: () => readonly PixelShape[];
}

export interface ShapePrimitiveHandle extends IPanePrimitive<Time> {
  /** Asks the pane to paint again, for a change the chart's own scales did not make (a drawing moved or added). */
  refresh(): void;
}

let measuring: CanvasRenderingContext2D | null | undefined;

/** The font of a note's words at a size, in pixels. */
export function noteFont(size: number): string {
  return size === 11 ? NOTE_FONT : `${size}px ui-sans-serif, system-ui, sans-serif`;
}

/** The width of a note's words at a size, as the browser sets them; a rough estimate where there is no canvas. */
export function textWidth(text: string, size = 11): number {
  if (measuring === undefined) {
    measuring = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  }
  if (!measuring) return text.length * size * 0.65;
  measuring.font = noteFont(size);
  return measuring.measureText(text).width;
}

/** The thin lines and the captions of a shape, drawn over the candles and clipped to the pane. */
export function shapePrimitive(options: ShapePrimitiveOptions): ShapePrimitiveHandle {
  let repaint: (() => void) | null = null;

  const renderer: IPrimitivePaneRenderer = {
    draw: (target) => {
      const shapes = options.shapes();
      if (shapes.length === 0) return;
      target.useMediaCoordinateSpace(({ context, mediaSize }) => {
        context.save();
        context.beginPath();
        context.rect(0, 0, mediaSize.width, mediaSize.height);
        context.clip();
        context.textBaseline = 'middle';
        for (const shape of shapes) {
          if (shape.kind === 'rect') {
            const width = shape.x1 - shape.x0;
            const height = shape.y1 - shape.y0;
            if (shape.fill) {
              context.fillStyle = shape.fill;
              context.fillRect(shape.x0, shape.y0, width, height);
            }
            context.strokeStyle = shape.line;
            context.lineWidth = shape.width;
            context.setLineDash(dashPattern(shape.dash));
            context.strokeRect(Math.round(shape.x0) + 0.5, Math.round(shape.y0) + 0.5, Math.round(width), Math.round(height));
            context.setLineDash([]);
          } else if (shape.kind === 'circle') {
            context.beginPath();
            context.arc(shape.x, shape.y, Math.max(0, shape.r), 0, Math.PI * 2);
            if (shape.fill) {
              context.fillStyle = shape.fill;
              context.fill();
            }
            context.strokeStyle = shape.line;
            context.lineWidth = shape.width;
            context.setLineDash(dashPattern(shape.dash));
            context.stroke();
            context.setLineDash([]);
          } else if (shape.kind === 'arc') {
            context.beginPath();
            traceArc(context, shape.from, shape.to, shape.via);
            if (shape.fill) {
              context.fillStyle = shape.fill;
              context.fill();
            }
            context.strokeStyle = shape.line;
            context.lineWidth = shape.width;
            context.setLineDash(dashPattern(shape.dash));
            context.stroke();
            context.setLineDash([]);
            if (shape.handles) {
              for (const point of [shape.from, shape.to, shape.via]) {
                context.fillStyle = '#ffffff';
                context.fillRect(point.x - 3, point.y - 3, 6, 6);
                context.strokeStyle = '#64748b';
                context.lineWidth = 1;
                context.strokeRect(point.x - 3, point.y - 3, 6, 6);
              }
            }
          } else if (shape.kind === 'position') {
            const width = shape.x1 - shape.x0;
            if (shape.riskFill) {
              context.fillStyle = shape.riskFill;
              context.fillRect(shape.x0, Math.min(shape.sl, shape.entry), width, Math.abs(shape.entry - shape.sl));
            }
            if (shape.rewardFill) {
              context.fillStyle = shape.rewardFill;
              context.fillRect(shape.x0, Math.min(shape.entry, shape.tp), width, Math.abs(shape.tp - shape.entry));
            }
            context.lineWidth = shape.width;
            context.setLineDash(dashPattern(shape.dash));
            for (const [y, color] of [[shape.sl, shape.slLine], [shape.entry, shape.entryLine], [shape.tp, shape.tpLine]] as const) {
              const at = Math.round(y) + 0.5;
              context.strokeStyle = color;
              context.beginPath();
              context.moveTo(shape.x0, at);
              context.lineTo(shape.x1, at);
              context.stroke();
            }
            context.setLineDash([]);
            // The captions sit just beyond the stop loss and the target, away from the entry, centred on the box.
            context.font = noteFont(shape.textSize);
            context.textAlign = 'center';
            for (const [y, text, color] of [[shape.sl, shape.slLabel, shape.slLine], [shape.tp, shape.tpLabel, shape.tpLine]] as const) {
              const away = y >= shape.entry ? 1 : -1;
              context.fillStyle = color;
              context.fillText(text, (shape.x0 + shape.x1) / 2, y + away * (shape.textSize / 2 + 3));
            }
            context.textAlign = 'start';
            if (shape.handles) {
              context.fillStyle = '#ffffff';
              for (const y of [shape.sl, shape.tp]) {
                for (const x of [shape.x0, shape.x1]) {
                  context.fillRect(x - 3, y - 3, 6, 6);
                  context.strokeStyle = '#64748b';
                  context.lineWidth = 1;
                  context.strokeRect(x - 3, y - 3, 6, 6);
                }
              }
            }
          } else if (shape.kind === 'ray') {
            // Out to the pane's own edge, so it runs on as the chart pans; nothing when its start is past the right edge.
            if (shape.from.x >= mediaSize.width) continue;
            const end = rayEnd(shape.from, shape.through, mediaSize.width, mediaSize.height);
            context.strokeStyle = shape.line;
            context.lineWidth = shape.width;
            context.setLineDash(dashPattern(shape.dash));
            context.beginPath();
            context.moveTo(shape.from.x, shape.from.y);
            context.lineTo(end.x, end.y);
            context.stroke();
            context.setLineDash([]);
          } else if (shape.kind === 'fib') {
            // Each level runs between the two anchors and no further: the chart's own price scale is not crossed.
            const x0 = Math.min(shape.from.x, shape.to.x);
            const x1 = Math.max(shape.from.x, shape.to.x);
            if (shape.band) {
              context.fillStyle = shape.band.fill;
              context.fillRect(x0, Math.min(shape.band.y0, shape.band.y1), x1 - x0, Math.abs(shape.band.y1 - shape.band.y0));
            }
            context.strokeStyle = shape.line;
            context.fillStyle = shape.text;
            context.lineWidth = shape.width;
            context.font = noteFont(shape.textSize);
            context.setLineDash(dashPattern(shape.dash));
            for (const level of shape.levels) {
              const y = Math.round(level.y) + 0.5;
              context.beginPath();
              context.moveTo(x0, y);
              context.lineTo(x1, y);
              context.stroke();
              context.fillText(level.label, x0 + 4, level.y - shape.textSize * 0.7);
            }
            // The reference line from one anchor to the other, dashed, so the anchors are easy to find to adjust later.
            context.setLineDash([4, 3]);
            context.lineWidth = 1;
            context.beginPath();
            context.moveTo(shape.from.x, shape.from.y);
            context.lineTo(shape.to.x, shape.to.y);
            context.stroke();
            context.setLineDash([]);
          } else {
            // A note: a dot at its point, and its words beside it with no box. A halo in the background colour keeps the words
            // readable over the candles.
            const { left, middle } = noteLayout(shape.x, shape.y, textWidth(shape.text, shape.size), shape.size, shape.horizontal, shape.vertical);
            context.font = noteFont(shape.size);
            context.lineJoin = 'round';
            context.lineWidth = 3;
            context.strokeStyle = shape.background;
            context.strokeText(shape.text, left, middle);
            context.fillStyle = shape.color;
            context.fillText(shape.text, left, middle);
            if (shape.dot) {
              context.beginPath();
              context.arc(shape.x, shape.y, 3, 0, Math.PI * 2);
              context.fill();
            }
          }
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
  };
}

/** A line's dash pattern for a LineStyle number: solid, dotted, dashed. */
function dashPattern(style: 0 | 1 | 2): number[] {
  return style === 2 ? [6, 4] : style === 1 ? [1.5, 3] : [];
}
