import type { ISeriesApi, ISeriesPrimitive, IPrimitivePaneRenderer, IPrimitivePaneView, IChartApi, SeriesType, Time } from 'lightweight-charts';

/**
 * Small notes on the price pane, each below a point (a bar's time and a price) and ending at it, as a trade's idea sits under its entry.
 * A series primitive: the library repaints it with the pane, so a pan, a zoom and a resize carry the notes along.
 */
export interface IdeaNote {
  time: Time;
  price: number;
  text: string;
}

export interface IdeaNotesHandle extends ISeriesPrimitive<Time> {
  /** Replaces the notes (and the colour they are drawn in) and redraws. */
  setNotes(notes: readonly IdeaNote[], color: string): void;
}

const FONT_PX = 11;
const GAP_PX = 7;
const MAX_CHARS = 60;
const FONT = `ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif`;

export function ideaNotesPrimitive(): IdeaNotesHandle {
  let notes: readonly IdeaNote[] = [];
  let color = '#fff';
  let series: ISeriesApi<SeriesType, Time> | null = null;
  let chart: IChartApi | null = null;
  let repaint: (() => void) | null = null;

  const renderer: IPrimitivePaneRenderer = {
    draw: (target) => {
      if (!series || !chart || notes.length === 0) return;
      const placed = series;
      const scale = chart.timeScale();
      target.useMediaCoordinateSpace(({ context, mediaSize }) => {
        context.save();
        context.font = `${FONT_PX}px ${FONT}`;
        context.textAlign = 'right';
        context.textBaseline = 'top';
        context.fillStyle = color;
        for (const note of notes) {
          const x = scale.timeToCoordinate(note.time);
          const y = placed.priceToCoordinate(note.price);
          if (x === null || y === null || x < 0 || x > mediaSize.width + 400 || y < 0 || y > mediaSize.height) continue;
          const text = note.text.length > MAX_CHARS ? `${note.text.slice(0, MAX_CHARS - 1)}…` : note.text;
          context.fillText(text, x, y + GAP_PX);
        }
        context.restore();
      });
    },
  };

  const view: IPrimitivePaneView = { zOrder: () => 'top', renderer: () => renderer };
  return {
    attached: (param) => {
      series = param.series;
      chart = param.chart;
      repaint = param.requestUpdate;
    },
    detached: () => {
      series = null;
      chart = null;
      repaint = null;
    },
    paneViews: () => [view],
    setNotes: (next, nextColor) => {
      notes = next;
      color = nextColor;
      repaint?.();
    },
  };
}
