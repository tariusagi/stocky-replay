import type { IPanePrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, Time } from 'lightweight-charts';
import type { ProfileLayout } from './volume-profile-chart';

/**
 * Volume profiles, drawn as histograms on the price pane: a band of each price reaching out from an anchor in proportion to its
 * volume, the up volume and the down volume in the chart's own colours, the value area stronger than the rest, with the point of
 * control and the value area's edges as lines across.
 *
 * A pane primitive, because a profile is a shape on the pane and belongs to no series. It is given a function that makes the
 * layouts afresh at every repaint, so a pan, a zoom, a resize and a new visible range all move the histograms with the chart
 * without anything here having to follow them.
 */

/** How thick the point of control's line is, in pixels: the value area's edges and a range's edges are 1. */
export const POC_LINE_WIDTH = 3;

export interface ProfileInk {
  up: string;
  down: string;
  /** The value area's edges, a fixed range's edges and the dots of its handles. */
  line: string;
  /** The point of control's line, in a colour of its own so it stands out from the value area's edges. */
  poc: string;
  /** Opacity of the bands inside the value area and outside it. */
  insideAlpha: number;
  outsideAlpha: number;
  /** Draw the price bands (the histogram). */
  showBands: boolean;
  /** Draw the point of control's line. */
  showPoc: boolean;
  /** Draw the value area's two dashed edges. */
  showValueArea: boolean;
}

export interface ProfilePrimitiveOptions {
  /** The layouts to paint now. Called on every repaint, so it must be cheap and must read the chart's current scales. */
  layouts: () => readonly ProfileLayout[];
  ink: () => ProfileInk;
}

export interface ProfilePrimitiveHandle extends IPanePrimitive<Time> {
  /** Asks the pane to paint again, for a change the chart's own scales did not make (a different setting, new bars). */
  refresh(): void;
}

export function profilePrimitive(options: ProfilePrimitiveOptions): ProfilePrimitiveHandle {
  let repaint: (() => void) | null = null;

  const renderer: IPrimitivePaneRenderer = {
    draw: (target) => {
      const layouts = options.layouts();
      if (layouts.length === 0) return;
      const ink = options.ink();
      target.useMediaCoordinateSpace(({ context, mediaSize }) => {
        context.save();
        for (const layout of layouts) {
          for (const row of ink.showBands ? layout.rows : []) {
            // A band of a pixel at least, or a thin one vanishes.
            const height = Math.max(1, row.bottom - row.top - 1);
            context.globalAlpha = row.inValueArea ? ink.insideAlpha : ink.outsideAlpha;
            const left = layout.direction === 1 ? layout.anchorX : layout.anchorX - (row.up + row.down);
            if (row.up > 0) {
              context.fillStyle = ink.up;
              // The up volume sits against the anchor, the down volume beyond it.
              const x = layout.direction === 1 ? left : left + row.down;
              context.fillRect(x, row.top, row.up, height);
            }
            if (row.down > 0) {
              context.fillStyle = ink.down;
              const x = layout.direction === 1 ? layout.anchorX + row.up : left;
              context.fillRect(x, row.top, row.down, height);
            }
          }
          context.globalAlpha = 1;
          context.strokeStyle = ink.line;
          context.lineWidth = 1;
          const line = (y: number | null, dashed: boolean, color: string, width = 1) => {
            if (y === null) return;
            context.strokeStyle = color;
            context.lineWidth = width;
            context.setLineDash(dashed ? [4, 3] : []);
            context.beginPath();
            context.moveTo(layout.lineFrom, Math.round(y) + 0.5);
            context.lineTo(layout.lineTo, Math.round(y) + 0.5);
            context.stroke();
          };
          // The point of control is the profile's main line: thicker than the value area's edges.
          if (ink.showPoc) line(layout.pocY, false, ink.poc, POC_LINE_WIDTH);
          if (ink.showValueArea) {
            line(layout.valueTop, true, ink.line);
            line(layout.valueBottom, true, ink.line);
          }
          context.strokeStyle = ink.line;
          context.lineWidth = 1;
          if (layout.frame) {
            // A fixed range's two edges, the height of the pane.
            context.setLineDash([3, 3]);
            for (const x of [layout.frame.x0, layout.frame.x1]) {
              context.beginPath();
              context.moveTo(Math.round(x) + 0.5, 0);
              context.lineTo(Math.round(x) + 0.5, mediaSize.height);
              context.stroke();
            }
            context.setLineDash([]);
          }
          if (layout.handles) {
            context.fillStyle = ink.line;
            for (const handle of layout.handles) {
              context.beginPath();
              context.arc(handle.x, handle.y, 3.5, 0, Math.PI * 2);
              context.fill();
            }
          }
        }
        context.restore();
      });
    },
  };

  const view: IPrimitivePaneView = { zOrder: () => 'bottom', renderer: () => renderer };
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
