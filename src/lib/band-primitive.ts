import type { IPanePrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, Time } from 'lightweight-charts';

/** A shaded stretch of a pane between two prices, in `#rrggbb`. */
export interface Band {
  from: number;
  to: number;
  color: string;
}

export interface BandPrimitiveOptions {
  /** The bands to paint now. Called on every repaint, so it can follow a setting changed since. */
  bands: () => readonly Band[];
  /** Where a price is on the pane, or null before the scale has one. */
  priceToY: (price: number) => number | null;
  /** How strong the shading is, 0 to 1. */
  alpha: number;
}

export interface BandPrimitiveHandle extends IPanePrimitive<Time> {
  /** Asks the pane to paint again, for a change the chart's own scales did not make. */
  refresh(): void;
}

/** `#rrggbb` as the 0-255 numbers it stands for. */
export function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/**
 * Shaded zones behind a pane's lines, as the RSI's oversold and overbought zones. A pane primitive drawn at the bottom of the stack, so
 * the grid and the lines stay on top of the colour, and it follows the price scale because it asks for each price's place at every
 * repaint.
 */
export function bandPrimitive(options: BandPrimitiveOptions): BandPrimitiveHandle {
  let repaint: (() => void) | null = null;

  const renderer: IPrimitivePaneRenderer = {
    draw: (target) => {
      const bands = options.bands();
      if (bands.length === 0) return;
      target.useMediaCoordinateSpace(({ context, mediaSize }) => {
        context.save();
        for (const band of bands) {
          const a = options.priceToY(band.from);
          const b = options.priceToY(band.to);
          if (a === null || b === null) continue;
          const [r, g, bl] = hexToRgb(band.color);
          context.fillStyle = `rgba(${r}, ${g}, ${bl}, ${options.alpha})`;
          context.fillRect(0, Math.min(a, b), mediaSize.width, Math.abs(a - b));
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
