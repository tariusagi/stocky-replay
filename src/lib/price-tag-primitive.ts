import type { ISeriesApi, ISeriesPrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, SeriesType, Time } from 'lightweight-charts';

/**
 * A label with a coloured background at a price level, at the right edge of the price pane beside the price axis: what a
 * price line's own title cannot be, since the library draws that as bare text in the line's colour. Used for the cost
 * lines, whose label is green on a gain and red on a loss.
 *
 * A series primitive, because the level is a price (placed with the series' own price scale) and the library repaints
 * primitives with the pane, so a pan, a zoom, a resize and a theme change all bring the labels with them.
 */

export interface PriceTag {
  /** Names the tag for a click (`hitTag`); a tag without one cannot be clicked. */
  id?: string;
  price: number;
  text: string;
  /** The label's background and the colour of its text. */
  background: string;
  color: string;
  /** Drawn to the left of the other tags' column instead of at the edge, so it never covers one of them. */
  inset?: boolean;
}

export interface PriceTagHandle extends ISeriesPrimitive<Time> {
  /** Replaces the labels and redraws. */
  setTags(tags: readonly PriceTag[]): void;
  /** The id of the tag drawn under this point (media coordinates, as a click reports them), or null. */
  hitTag(x: number, y: number): string | null;
}

const FONT_PX = 11;
const PAD_X_PX = 6;
const HEIGHT_PX = 16;
const RADIUS_PX = 3;
/** The gap between the label and the pane's right edge, and between it and the level it marks. */
const EDGE_GAP_PX = 4;
const LEVEL_GAP_PX = 2;
/** The app's own sans face, as much of it as a canvas can resolve. */
const FONT = `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif`;

export function priceTagPrimitive(): PriceTagHandle {
  let tags: readonly PriceTag[] = [];
  let series: ISeriesApi<SeriesType, Time> | null = null;
  // Given by the pane when the primitive is attached; the only way to ask for a repaint.
  let repaint: (() => void) | null = null;
  // Where each tag was last drawn, for a click on it.
  let drawn: Array<{ id: string; x: number; top: number; width: number }> = [];

  const renderer: IPrimitivePaneRenderer = {
    draw: (target) => {
      if (!series || tags.length === 0) return;
      const placed = series;
      target.useMediaCoordinateSpace(({ context, mediaSize }) => {
        context.save();
        context.font = `${FONT_PX}px ${FONT}`;
        context.textAlign = 'left';
        context.textBaseline = 'middle';
        drawn = [];
        const widthOf = (tag: PriceTag) => Math.ceil(context.measureText(tag.text).width) + PAD_X_PX * 2;
        // The widest edge tag, whether in view or not, so an inset tag keeps its place while the chart pans.
        const column = tags.reduce((widest, tag) => (tag.inset ? widest : Math.max(widest, widthOf(tag))), 0);
        for (const tag of tags) {
          const y = placed.priceToCoordinate(tag.price);
          if (y === null || y < 0 || y > mediaSize.height) continue;
          const width = widthOf(tag);
          const x = mediaSize.width - width - EDGE_GAP_PX - (tag.inset && column > 0 ? column + EDGE_GAP_PX : 0);
          // Above the level it marks, so the dashed line stays in view; under it when there is no room above.
          const top = y - LEVEL_GAP_PX - HEIGHT_PX >= 0 ? y - LEVEL_GAP_PX - HEIGHT_PX : y + LEVEL_GAP_PX;
          if (tag.id) drawn.push({ id: tag.id, x, top, width });
          context.fillStyle = tag.background;
          context.beginPath();
          context.roundRect(x, top, width, HEIGHT_PX, RADIUS_PX);
          context.fill();
          context.fillStyle = tag.color;
          context.fillText(tag.text, x + PAD_X_PX, top + HEIGHT_PX / 2 + 0.5);
        }
        context.restore();
      });
    },
  };

  const view: IPrimitivePaneView = { zOrder: () => 'top', renderer: () => renderer };
  return {
    attached: (param) => {
      series = param.series;
      repaint = param.requestUpdate;
    },
    detached: () => {
      series = null;
      repaint = null;
    },
    paneViews: () => [view],
    setTags: (next) => {
      tags = next;
      repaint?.();
    },
    hitTag: (x, y) => {
      const hit = drawn.find((box) => x >= box.x && x <= box.x + box.width && y >= box.top && y <= box.top + HEIGHT_PX);
      return hit?.id ?? null;
    },
  };
}
