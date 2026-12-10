import { type Candle, type Interval, intervalToMs } from '@stocky/core';
import { timeMeasurePrimitive } from './time-measure-primitive';
import { timeMeasureLabel } from './time-measure';
import { type IChartApi, type ISeriesApi, LineSeries, type SeriesType, type UTCTimestamp } from 'lightweight-charts';
import { type Drawing, type DrawingKind, type DrawingPoint, type DrawingStyle, PANE_DRAWING_KINDS, sanitizeNoteText } from './drawings';
import { type DrawingEnd, type PixelPoint, isRectEdge, moveRectEdge, hitDrawingAt, hitDrawingEndAt, hitNoteBodyAt, hitRayAt } from './drawing-hits';
import { type NoteEditRequest, centerOf, hitBodyAt, shiftDrawing } from './drawing-move';
import { lineLook, styleOf } from './drawing-style';
import { drawingShapes } from './drawing-shapes';
import { formatPercent } from './format';
import { type MeasureHandle, measurePrimitive } from './measure-primitive';
import { rectCorner } from './shape-geometry';
import { type PixelShape, shapePrimitive } from './shape-primitive';
import { shownAt } from './visibility';

/**
 * The drawings an indicator pane takes: a pane's own chart, with the same tools the price pane has, on the pane's own values. A
 * pane's points are in its values and its bars' times, so the prices are read from the pane's scale and the times snap to the
 * loaded bars, as they do on the price pane. Only the tools in {@link PANE_DRAWING_KINDS} are drawn or picked up here.
 */

export interface PaneDrawingLayerOptions {
  chart: IChartApi;
  /** The pane's element: where its pointer is read. */
  container: HTMLElement;
  /** The indicator this pane shows: the drawings with this `pane` are the ones it draws. */
  paneId: string;
  /** The series whose scale the pane's values are read through (the pane's main line). */
  reference: () => ISeriesApi<SeriesType> | undefined;
  bars: () => readonly Candle[];
  interval: () => Interval;
  /** How a bar count is worded on a time measure, in the reader's language. */
  barsLabel?: (count: number) => string;
  /** Every drawing, on every pane and the price pane: the layer draws its own and reports the whole list back on a change. */
  drawings: () => readonly Drawing[];
  /** The tool a press starts a drawing with, if one is picked. */
  tool: () => DrawingKind | null;
  /** The look a new drawing of a kind starts with, where the reader has set a template for the kind. */
  templateStyle: (kind: DrawingKind) => { style?: DrawingStyle };
  colors: () => { foreground: string; surface: string; up?: string; down?: string; warning?: string };
  priceLabel: (value: number) => string;
  notePrompt: string;
  /** The whole list, with the drawing changed or added. */
  onChange: (drawings: Drawing[]) => void;
  onToolDone: () => void;
  onDrawingOpen: (id: string) => void;
  /** A double-click that is not on a drawing: the indicator's own settings. */
  onIndicatorOpen: () => void;
  /** Whether drawings can be edited here (the reader's, and shown): a right click on one offers Delete and Duplicate. */
  editable: () => boolean;
  /** Drawings that cannot be touched (a finished replay's own). */
  frozen?: () => ReadonlySet<string> | undefined;
  onMenu: (drawing: Drawing, at: { x: number; y: number }) => void;
  /** A double click on a note: reword it in place. */
  onNoteEdit: (request: NoteEditRequest) => void;
  /** A held copy was pinned or dropped. */
  onPlacingEnd: () => void;
}

export interface PaneDrawingLayer {
  /** Draws the drawings of this pane as they are now. */
  render(): void;
  /** Holds a copy of a drawing of this pane at the pointer until a click pins it (Escape or a right click drops it). */
  beginPlacing(drawing: Drawing): void;
  dispose(): void;
}

/** lightweight-charts works in SECONDS; the drawings are in milliseconds. */
function toChartTime(ms: number): UTCTimestamp {
  return Math.floor(ms / 1000) as UTCTimestamp;
}

/** The open time of the loaded bar nearest a moment; the moment itself when there are no bars. */
function nearestBarTime(bars: readonly Candle[], time: number): number {
  if (bars.length === 0) return time;
  let low = 0;
  let high = bars.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (bars[mid]!.time < time) low = mid + 1;
    else high = mid;
  }
  if (low > 0 && Math.abs(bars[low - 1]!.time - time) < Math.abs(bars[low]!.time - time)) return bars[low - 1]!.time;
  return bars[low]!.time;
}

type Sketch = {
  drawing: Drawing;
  end: DrawingEnd | 'all';
  /** For 'all': the drawing as it was taken and the point it was taken at. */
  base?: Drawing;
  grab?: DrawingPoint;
  creating: boolean;
  moved: boolean;
  offset?: PixelPoint;
  /** A new circle placed by a click: it follows the pointer until the next click. */
  clicked?: boolean;
};

export function createPaneDrawingLayer(options: PaneDrawingLayerOptions): PaneDrawingLayer {
  const { chart, container, paneId } = options;
  const lines = new Map<string, ISeriesApi<'Line'>>();
  const measures = new Map<string, { primitive: MeasureHandle; drawing: { current: Drawing }; color: string }>();
  let shown: Drawing[] = [];
  /** The drawings a press can take: all but the frozen ones. */
  const live = (): Drawing[] => {
    const frozen = options.frozen?.();
    return frozen && frozen.size > 0 ? shown.filter((drawing) => !frozen.has(drawing.id)) : shown;
  };
  let preview: Drawing[] | null = null;
  let sketch: Sketch | null = null;
  // The drawing the pointer is over: its anchors show, and no other's do.
  let hovered: string | null = null;
  let lastPointer: { clientX: number; clientY: number } | null = null;
  let placing: { base: Drawing; grab: DrawingPoint; drawing: Drawing } | null = null;

  const pane = () => chart.panes()[0] ?? null;
  const toLocal = (clientX: number, clientY: number): PixelPoint => {
    const rect = container.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  };

  /**
   * The bar index at a screen position, read from the loaded bars' own positions. A pane hides its time scale, and the chart's logical
   * mapping is only right while the time scale is shown, so the first and last bars are placed and the index interpolated between them.
   */
  const logicalAt = (x: number): number | null => {
    const bars = options.bars();
    if (bars.length < 2) return null;
    const first = chart.timeScale().timeToCoordinate(toChartTime(bars[0]!.time));
    const last = chart.timeScale().timeToCoordinate(toChartTime(bars[bars.length - 1]!.time));
    if (first === null || last === null || last === first) return null;
    return ((x - first) / (last - first)) * (bars.length - 1);
  };

  /** A point at a screen position: the value under the pointer, on the loaded bar under it. */
  const pointAt = (x: number, y: number): DrawingPoint | null => {
    const bars = options.bars();
    const reference = options.reference();
    if (bars.length === 0 || !reference) return null;
    const logical = logicalAt(x);
    const price = reference.coordinateToPrice(y);
    if (logical === null || price === null) return null;
    const index = Math.min(bars.length - 1, Math.max(0, Math.round(logical)));
    return { time: bars[index]!.time, price };
  };

  /** A drawing point's pixel: its time's loaded bar, its value on the pane's scale. */
  const toPixel = (point: DrawingPoint): PixelPoint | null => {
    const x = chart.timeScale().timeToCoordinate(toChartTime(nearestBarTime(options.bars(), point.time)));
    const y = options.reference()?.priceToCoordinate(point.price) ?? null;
    return x === null || y === null ? null : { x, y };
  };

  /**
   * The plot's width: the element less the price scale. The chart's own time scale reports none for a pane, which hides its time scale,
   * so it cannot be asked.
   */
  const width = () => Math.max(0, container.getBoundingClientRect().width - chart.priceScale('right').width());
  const shapeLayer = shapePrimitive({
    shapes: (): PixelShape[] => drawingShapes(shown, toPixel, options.colors(), options.priceLabel, hovered),
  });
  pane()?.attachPrimitive(shapeLayer);

  /** Draws the given drawings of this pane: lines as series, measures as their own primitive, the shapes through the shape layer. */
  const draw = (all: readonly Drawing[]): void => {
    const list = all.filter((drawing) => drawing.pane === paneId && PANE_DRAWING_KINDS.includes(drawing.kind) && shownAt(drawing.visible, options.interval()));
    shown = list;
    const wanted = new Set(list.map((drawing) => drawing.id));
    for (const [id, series] of lines) {
      if (!wanted.has(id)) {
        chart.removeSeries(series);
        lines.delete(id);
      }
    }
    for (const [id, entry] of measures) {
      if (!wanted.has(id)) {
        pane()?.detachPrimitive(entry.primitive);
        measures.delete(id);
      }
    }
    const colors = options.colors();
    const bars = options.bars();
    if (bars.length > 0) {
      for (const drawing of list) {
        if (drawing.kind === 'measure' || drawing.kind === 'timemeasure') {
          dropLine(drawing.id);
          const look = lineLook(styleOf(drawing), colors.foreground);
          const key = `${drawing.kind}|${look.color}|${look.width}|${look.dash}`;
          const entry = measures.get(drawing.id);
          if (entry && entry.color === key) {
            entry.drawing.current = drawing;
            entry.primitive.refresh();
            continue;
          }
          if (entry) pane()?.detachPrimitive(entry.primitive);
          const current = { current: drawing };
          const primitive =
            drawing.kind === 'timemeasure'
              ? timeMeasurePrimitive({
                  drawing: () => current.current,
                  toPixel,
                  label: (aMs, bMs) => timeMeasureLabel(options.bars(), aMs, bMs, intervalToMs(options.interval()), options.barsLabel ?? ((count) => `${count} bars`)),
                  color: look.color,
                  width: look.width,
                  dash: look.dash,
                })
              : measurePrimitive({
                  drawing: () => current.current,
                  toPixel,
                  label: formatPercent,
                  color: look.color,
                  width: look.width,
                  dash: look.dash,
                });
          pane()?.attachPrimitive(primitive);
          measures.set(drawing.id, { primitive, drawing: current, color: key });
          continue;
        }
        if (drawing.kind === 'rect' || drawing.kind === 'circle' || drawing.kind === 'fib' || drawing.kind === 'note' || drawing.kind === 'ray') {
          // Drawn by the shape layer from its points, so no line series of its own.
          dropLine(drawing.id);
          continue;
        }
        const staleMeasure = measures.get(drawing.id);
        if (staleMeasure) {
          pane()?.detachPrimitive(staleMeasure.primitive);
          measures.delete(drawing.id);
        }
        let series = lines.get(drawing.id);
        if (!series) {
          series = chart.addSeries(LineSeries, {
            color: colors.foreground,
            lineWidth: 1,
            pointMarkersVisible: false,
            pointMarkersRadius: 2,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
            // Drawings never stretch the pane's scale.
            autoscaleInfoProvider: () => null,
          });
          lines.set(drawing.id, series);
        }
        const look = lineLook(styleOf(drawing), colors.foreground);
        // The small circles at the ends show only while the pointer is over the drawing.
        series.applyOptions({ color: look.color, lineWidth: look.width, lineStyle: look.dash, pointMarkersVisible: hovered === drawing.id });
        const start = { time: nearestBarTime(bars, drawing.a.time), value: drawing.a.price };
        const end = { time: nearestBarTime(bars, drawing.b.time), value: drawing.b.price };
        const points = start.time === end.time ? [end] : start.time < end.time ? [start, end] : [end, start];
        series.setData(points.map((p) => ({ time: toChartTime(p.time), value: p.value })));
      }
    }
    shapeLayer.refresh();
  };

  const dropLine = (id: string) => {
    const series = lines.get(id);
    if (series) {
      chart.removeSeries(series);
      lines.delete(id);
    }
  };

  const others = (id: string): Drawing[] => options.drawings().filter((drawing) => drawing.id !== id);

  /** The drawing as the pointer now puts it: its end moved, a rectangle's corner, a note moved whole, a level kept horizontal. */
  const moved = (drawing: Drawing, end: DrawingEnd, point: DrawingPoint): Drawing => {
    if (drawing.kind === 'note') return { ...drawing, a: point, b: point };
    if (isRectEdge(end)) return moveRectEdge(drawing, end, point);
    if (drawing.kind === 'rect' && (end === 'c1' || end === 'c2')) {
      return { ...drawing, a: rectCorner(drawing.a, drawing.b, end === 'c1' ? 'c2' : 'c1'), b: point };
    }
    if (drawing.kind === 'level') {
      // A key level stays horizontal at A's price: moving A moves the level, moving B only changes where it ends.
      return end === 'a'
        ? { ...drawing, a: point, b: { time: drawing.b.time, price: point.price } }
        : { ...drawing, b: { time: point.time, price: drawing.a.price } };
    }
    return { ...drawing, [end === 'c1' || end === 'c2' ? 'b' : end]: point } as Drawing;
  };

  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0) return;
    // A click pins the copy being held.
    if (placing) {
      event.preventDefault();
      event.stopPropagation();
      placeAt(event.clientX, event.clientY);
      endPlacing(true);
      return;
    }
    const { x, y } = toLocal(event.clientX, event.clientY);
    if (x < 0 || x > width()) return;
    const tool = options.tool();
    if (tool) {
      // A tool a pane does not take leaves the press to the chart, which pans as usual.
      if (!PANE_DRAWING_KINDS.includes(tool)) return;
      // The press is the drawing's, whether or not a point can be read under it: the chart must not pan while a tool is picked.
      event.preventDefault();
      event.stopPropagation();
      const point = pointAt(x, y);
      if (!point) return;
      if (tool === 'note') {
        const text = sanitizeNoteText(window.prompt(options.notePrompt, ''));
        if (!text) return;
        options.onChange([...options.drawings(), { id: crypto.randomUUID(), kind: tool, a: point, b: point, text, pane: paneId, ...options.templateStyle(tool) }]);
        options.onToolDone();
        return;
      }
      startSketch(event, { drawing: { id: crypto.randomUUID(), kind: tool, a: point, b: point, pane: paneId, ...options.templateStyle(tool) }, end: 'b', creating: true, moved: false });
      return;
    }
    const body = hitNoteBodyAt(live(), toPixel, x, y);
    if (body) {
      startSketch(event, { drawing: body.drawing, end: 'a', creating: false, moved: false, offset: body.offset });
      return;
    }
    const hit = hitDrawingEndAt(live(), toPixel, x, y);
    if (hit) {
      startSketch(event, { drawing: hit.drawing, base: hit.drawing, end: hit.end, creating: false, moved: false });
      return;
    }
    const ray = hitRayAt(live(), toPixel, width(), x, y);
    if (ray) {
      startSketch(event, { drawing: ray, end: 'b', creating: false, moved: false });
      return;
    }
    // Anything else on a drawing's body takes it whole.
    const bodyHit = hitBodyAt(live(), toPixel, width(), x, y);
    const grab = bodyHit ? pointAt(x, y) : null;
    if (bodyHit && grab) startSketch(event, { drawing: bodyHit, base: bodyHit, grab, end: 'all', creating: false, moved: false });
  };

  const startSketch = (event: MouseEvent, next: Sketch) => {
    event.preventDefault();
    event.stopPropagation();
    sketch = next;
    hovered = next.drawing.id;
    window.addEventListener('mousemove', onSketchMove);
    window.addEventListener('mouseup', endSketch);
  };

  const onSketchMove = (event: MouseEvent) => {
    if (!sketch) return;
    const { x, y } = toLocal(event.clientX, event.clientY);
    const point = pointAt(x - (sketch.offset?.x ?? 0), y - (sketch.offset?.y ?? 0));
    if (!point) return;
    sketch.moved = true;
    const { drawing, end } = sketch;
    let next: Drawing;
    if (end === 'all') {
      // Moved whole: both points shift by how far the pointer has gone from where it took hold.
      if (!sketch.grab || !sketch.base) return;
      const shifted = shiftDrawing(sketch.base, point.time - sketch.grab.time, point.price - sketch.grab.price);
      if (!shifted) return;
      next = shifted;
    } else {
      if (drawing.kind === 'rect' && (end === 'c1' || end === 'c2')) sketch.end = 'b';
      next = moved(drawing, end, point);
    }
    sketch.drawing = next;
    preview = [...others(next.id), next];
    draw(preview);
  };

  const endSketch = () => {
    window.removeEventListener('mouseup', endSketch);
    // A new circle is drawn by clicks: the first sets the centre, then it follows the pointer until a second click finishes it.
    if (sketch && sketch.creating && sketch.drawing.kind === 'circle' && !sketch.clicked && !sketch.moved) {
      sketch.clicked = true;
      window.addEventListener('mousedown', onCircleClick, true);
      window.addEventListener('keydown', onCircleKey);
      return;
    }
    window.removeEventListener('mousemove', onSketchMove);
    window.removeEventListener('mousedown', onCircleClick, true);
    window.removeEventListener('keydown', onCircleKey);
    const finished = sketch;
    sketch = null;
    preview = null;
    if (!finished) return;
    if (!finished.moved) {
      // A click with a tool, not a drag: nothing drawn, the tool stays on.
      draw(options.drawings());
      return;
    }
    options.onChange([...others(finished.drawing.id), finished.drawing]);
    if (finished.creating) options.onToolDone();
  };

  // The click that finishes a circle: taken before the chart sees it.
  const onCircleClick = (event: MouseEvent) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    onSketchMove(event);
    endSketch();
  };
  const onCircleKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !sketch) return;
    sketch.moved = false;
    endSketch();
  };

  const onDoubleClick = (event: MouseEvent) => {
    const { x, y } = toLocal(event.clientX, event.clientY);
    const drawing = hitDrawingAt(live(), toPixel, width(), x, y);
    const under = drawing ?? hitNoteBodyAt(live(), toPixel, x, y)?.drawing ?? hitBodyAt(live(), toPixel, width(), x, y);
    if (under) {
      event.preventDefault();
      if (under.kind === 'note' && options.editable()) options.onNoteEdit({ at: { x: event.clientX, y: event.clientY }, drawingId: under.id, pane: paneId });
      else options.onDrawingOpen(under.id);
      return;
    }
    options.onIndicatorOpen();
  };

  const hover = (id: string | null) => {
    if (id === hovered) return;
    hovered = id;
    draw(preview ?? options.drawings());
  };

  /** Whatever drawing is under a pixel: by a handle, its words, its ray, or its body. */
  const under = (x: number, y: number): Drawing | null =>
    hitDrawingEndAt(live(), toPixel, x, y)?.drawing ?? hitNoteBodyAt(live(), toPixel, x, y)?.drawing ?? hitBodyAt(live(), toPixel, width(), x, y);

  // A copy of a drawing held by the pointer (Duplicate): it follows by its middle until a click pins it.
  const placeAt = (clientX: number, clientY: number) => {
    if (!placing) return;
    const { x, y } = toLocal(clientX, clientY);
    const point = pointAt(x, y);
    if (!point) return;
    const moved = shiftDrawing(placing.base, point.time - placing.grab.time, point.price - placing.grab.price);
    if (!moved) return;
    placing.drawing = moved;
    preview = [...options.drawings(), moved];
    draw(preview);
  };
  const onPlaceMove = (event: MouseEvent) => placeAt(event.clientX, event.clientY);
  const onPlaceKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') endPlacing(false);
  };
  function endPlacing(pin: boolean): void {
    if (!placing) return;
    const done = placing;
    placing = null;
    preview = null;
    window.removeEventListener('mousemove', onPlaceMove);
    window.removeEventListener('keydown', onPlaceKey);
    container.style.cursor = '';
    if (pin) options.onChange([...options.drawings(), done.drawing]);
    else draw(options.drawings());
    options.onPlacingEnd();
  }

  const onRightClick = (event: MouseEvent) => {
    if (placing) {
      event.preventDefault();
      endPlacing(false);
      return;
    }
    if (!options.editable()) return;
    const { x, y } = toLocal(event.clientX, event.clientY);
    const drawing = under(x, y);
    if (!drawing) return;
    event.preventDefault();
    options.onMenu(drawing, { x: event.clientX, y: event.clientY });
  };
  const onLeave = () => {
    if (!sketch) hover(null);
  };

  const onHover = (event: MouseEvent) => {
    lastPointer = { clientX: event.clientX, clientY: event.clientY };
    if (placing || sketch) return;
    const { x, y } = toLocal(event.clientX, event.clientY);
    hover(options.tool() ? null : (under(x, y)?.id ?? null));
    const on = hitDrawingEndAt(live(), toPixel, x, y) || hitNoteBodyAt(live(), toPixel, x, y) || hitRayAt(live(), toPixel, width(), x, y) || hitBodyAt(live(), toPixel, width(), x, y);
    container.style.cursor = on ? 'move' : options.tool() && PANE_DRAWING_KINDS.includes(options.tool()!) ? 'crosshair' : '';
  };

  container.addEventListener('mousedown', onMouseDown, { capture: true });
  container.addEventListener('mousemove', onHover);
  container.addEventListener('dblclick', onDoubleClick);
  container.addEventListener('contextmenu', onRightClick);
  container.addEventListener('mouseleave', onLeave);

  return {
    render: () => draw(preview ?? options.drawings()),
    beginPlacing: (drawing) => {
      if (placing) endPlacing(false);
      placing = { base: drawing, drawing, grab: centerOf(drawing) };
      window.addEventListener('mousemove', onPlaceMove);
      window.addEventListener('keydown', onPlaceKey);
      container.style.cursor = 'move';
      if (lastPointer) placeAt(lastPointer.clientX, lastPointer.clientY);
      else {
        preview = [...options.drawings(), drawing];
        draw(preview);
      }
    },
    dispose: () => {
      container.removeEventListener('mousedown', onMouseDown, { capture: true });
      container.removeEventListener('mousemove', onHover);
      container.removeEventListener('dblclick', onDoubleClick);
      container.removeEventListener('contextmenu', onRightClick);
      container.removeEventListener('mouseleave', onLeave);
      // The window's listeners are only there during a drag or while a copy is held.
      if (placing) {
        window.removeEventListener('mousemove', onPlaceMove);
        window.removeEventListener('keydown', onPlaceKey);
        placing = null;
      }
      // The window's listeners are only there during a drag.
      if (sketch) {
        window.removeEventListener('mousemove', onSketchMove);
        window.removeEventListener('mouseup', endSketch);
        window.removeEventListener('mousedown', onCircleClick, true);
        window.removeEventListener('keydown', onCircleKey);
        sketch = null;
      }
      for (const series of lines.values()) chart.removeSeries(series);
      lines.clear();
      for (const entry of measures.values()) pane()?.detachPrimitive(entry.primitive);
      measures.clear();
      pane()?.detachPrimitive(shapeLayer);
      container.style.cursor = '';
    },
  };
}
