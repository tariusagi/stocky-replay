import type { Drawing } from './drawings';
import { defaultFillOpacity, lineLook, levelLabel, retracementPercents, styleOf, withAlpha } from './drawing-style';
import { fibLevels, rectBox } from './shape-geometry';
import type { PixelShape } from './shape-primitive';
import type { PixelOf } from './drawing-hits';
import { POSITION_COLORS, positionLabel, positionLevels } from './position-drawing';

/**
 * The shapes a chart paints for its drawings in pixels: rectangles, circles, trend rays, Fibonacci retracements and notes. The price pane and an
 * indicator pane give the same drawings the same look, through the mapping each one has from a point to pixels.
 */
export function drawingShapes(
  list: readonly Drawing[],
  toPixel: PixelOf,
  /** The theme's colours: its text and surface, and its red, amber and green for a position's three levels (a fixed set stands in when absent). */
  colors: { foreground: string; surface: string; up?: string; down?: string; warning?: string },
  priceLabel: (price: number) => string,
  /** The drawing under the pointer: its anchors show. */
  hoveredId: string | null = null,
): PixelShape[] {
  const shapes: PixelShape[] = [];
  for (const drawing of list) {
    const style = styleOf(drawing);
    if (drawing.kind === 'rect') {
      const a = toPixel(drawing.a);
      const b = toPixel(drawing.b);
      if (!a || !b) continue;
      const look = lineLook(style, colors.foreground);
      const fillOpacity = style.fillOpacity ?? 10;
      shapes.push({
        kind: 'rect',
        ...rectBox(a, b),
        line: look.color,
        width: look.width,
        dash: look.dash,
        fill: fillOpacity > 0 ? withAlpha(colors.foreground, fillOpacity) : null,
      });
    } else if (drawing.kind === 'circle') {
      const a = toPixel(drawing.a);
      const b = toPixel(drawing.b);
      if (!a || !b) continue;
      const look = lineLook(style, colors.foreground);
      const fillOpacity = style.fillOpacity ?? defaultFillOpacity('circle');
      shapes.push({
        kind: 'circle',
        x: a.x,
        y: a.y,
        r: Math.hypot(b.x - a.x, b.y - a.y),
        line: look.color,
        width: look.width,
        dash: look.dash,
        fill: fillOpacity > 0 ? withAlpha(colors.foreground, fillOpacity) : null,
      });
    } else if (drawing.kind === 'arc' && drawing.c) {
      const a = toPixel(drawing.a);
      const b = toPixel(drawing.b);
      const c = toPixel(drawing.c);
      if (!a || !b || !c) continue;
      const look = lineLook(style, colors.foreground);
      const fillOpacity = style.fillOpacity ?? defaultFillOpacity('arc');
      shapes.push({
        kind: 'arc',
        from: a,
        to: b,
        via: c,
        line: look.color,
        width: look.width,
        dash: look.dash,
        fill: fillOpacity > 0 ? withAlpha(colors.foreground, fillOpacity) : null,
        handles: hoveredId === drawing.id,
      });
    } else if (drawing.kind === 'ray') {
      const a = toPixel(drawing.a);
      const b = toPixel(drawing.b);
      // A ray not yet given a direction (its second point is still its first) has no line to paint.
      if (!a || !b || (a.x === b.x && a.y === b.y)) continue;
      const look = lineLook(style, colors.foreground);
      shapes.push({ kind: 'ray', from: a, through: b, line: look.color, width: look.width, dash: look.dash });
    } else if (drawing.kind === 'fib') {
      const a = toPixel(drawing.a);
      const b = toPixel(drawing.b);
      if (!a || !b) continue;
      const look = lineLook(style, colors.foreground);
      const percents = retracementPercents(style);
      const priceOf = (ratio: number) => fibLevels(drawing.a, drawing.b, [ratio])[0]!.price;
      const levels = fibLevels(drawing.a, drawing.b, percents.map((p) => p / 100)).flatMap((level) => {
        const at = toPixel({ time: drawing.a.time, price: level.price });
        if (!at) return [];
        return [{ y: at.y, label: levelLabel(level.ratio * 100, priceLabel(level.price), style) }];
      });
      // The band between the 0% and the 100% levels, when the reader has given it a fill.
      const zero = toPixel({ time: drawing.a.time, price: priceOf(0) });
      const hundred = toPixel({ time: drawing.a.time, price: priceOf(1) });
      const fillOpacity = style.fillOpacity ?? 0;
      const band = zero && hundred && fillOpacity > 0 ? { y0: zero.y, y1: hundred.y, fill: withAlpha(colors.foreground, fillOpacity) } : null;
      shapes.push({
        kind: 'fib',
        from: a,
        to: b,
        levels,
        line: look.color,
        width: look.width,
        dash: look.dash,
        band,
        text: withAlpha(colors.foreground, style.textOpacity ?? 100),
        textSize: style.textSize ?? 11,
      });
    } else if (drawing.kind === 'long' || drawing.kind === 'short') {
      const a = toPixel(drawing.a);
      const b = toPixel(drawing.b);
      const levels = positionLevels(drawing);
      const tp = toPixel({ time: drawing.a.time, price: levels.tp });
      if (!a || !b || !tp) continue;
      const slColor = colors.down ?? POSITION_COLORS.sl;
      const entryColor = colors.warning ?? POSITION_COLORS.entry;
      const tpColor = colors.up ?? POSITION_COLORS.tp;
      const fillOpacity = style.fillOpacity ?? defaultFillOpacity(drawing.kind);
      shapes.push({
        kind: 'position',
        x0: Math.min(a.x, b.x),
        x1: Math.max(a.x, b.x),
        sl: a.y,
        entry: b.y,
        tp: tp.y,
        slLine: slColor,
        entryLine: entryColor,
        tpLine: tpColor,
        width: style.width ?? 1,
        dash: lineLook(style, slColor).dash,
        riskFill: fillOpacity > 0 ? withAlpha(slColor, fillOpacity) : null,
        rewardFill: fillOpacity > 0 ? withAlpha(tpColor, fillOpacity) : null,
        slLabel: positionLabel(levels.sl, levels.entry, priceLabel(levels.sl)),
        tpLabel: positionLabel(levels.tp, levels.entry, priceLabel(levels.tp), levels.ratio),
        textSize: style.textSize ?? 11,
        handles: hoveredId === drawing.id,
      });
    } else if (drawing.kind === 'note' && drawing.text) {
      const a = toPixel(drawing.a);
      if (!a) continue;
      shapes.push({
        kind: 'note',
        x: a.x,
        y: a.y,
        text: drawing.text,
        color: withAlpha(colors.foreground, style.textOpacity ?? 100),
        background: colors.surface,
        size: style.textSize ?? 11,
        horizontal: style.noteAlignH,
        vertical: style.noteAlignV,
        dot: hoveredId === drawing.id,
      });
    }
  }
  return shapes;
}
