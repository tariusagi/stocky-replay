import { DRAWING_KINDS, type DrawingKind, type DrawingStyle, sanitizeDrawingStyle } from './drawings';
import {
  defaultParams,
  hasLineStyle,
  type IndicatorKind,
  type IndicatorSetting,
  type IndicatorStyle,
  isColoredOverlay,
  isIndicatorKind,
  pickIndicatorColor,
  sanitizeParams,
  sanitizeStyle,
} from './indicators';

/**
 * The templates a reader's own adjustments leave behind: the last parameters and look each indicator kind was given, and the last
 * look each drawing kind was given. A new indicator or drawing of that kind starts from its template, so a change made once is the
 * one a reader gets next time, not the default.
 *
 * Kept with the chart settings, so they follow the account (and a visitor's cookie) like the rest of them.
 */
export interface IndicatorTemplate {
  params: Record<string, number>;
  style?: IndicatorStyle;
}

export interface ChartTemplates {
  indicators: Partial<Record<IndicatorKind, IndicatorTemplate>>;
  drawings: Partial<Record<DrawingKind, DrawingStyle>>;
}

export function emptyTemplates(): ChartTemplates {
  return { indicators: {}, drawings: {} };
}

/** A template's style, with only the parts its kind has: the RSI's levels and zone colours are the RSI's alone. */
function styleFor(kind: IndicatorKind, value: unknown): IndicatorStyle | undefined {
  if (!hasLineStyle(kind)) return undefined;
  const style = sanitizeStyle(value);
  if (!style || kind === 'rsi') return style;
  const { levels: _levels, lowColor: _low, highColor: _high, ...rest } = style;
  return Object.keys(rest).length > 0 ? rest : undefined;
}

/** The templates from anywhere untrusted (the account, a cookie), keeping only what checks out. */
export function sanitizeTemplates(value: unknown): ChartTemplates {
  const templates = emptyTemplates();
  if (typeof value !== 'object' || value === null) return templates;
  const raw = value as Record<string, unknown>;
  const indicators = typeof raw.indicators === 'object' && raw.indicators !== null ? (raw.indicators as Record<string, unknown>) : {};
  for (const [kind, template] of Object.entries(indicators)) {
    if (!isIndicatorKind(kind) || typeof template !== 'object' || template === null) continue;
    const { params, style } = template as Record<string, unknown>;
    const looks = styleFor(kind, style);
    templates.indicators[kind] = { params: sanitizeParams(kind, params), ...(looks ? { style: looks } : {}) };
  }
  const drawings = typeof raw.drawings === 'object' && raw.drawings !== null ? (raw.drawings as Record<string, unknown>) : {};
  for (const kind of DRAWING_KINDS) {
    const style = sanitizeDrawingStyle(drawings[kind]);
    if (style) templates.drawings[kind] = style;
  }
  return templates;
}

/** Whether nothing has been remembered yet. */
export function templatesAreEmpty(templates: ChartTemplates): boolean {
  return Object.keys(templates.indicators).length === 0 && Object.keys(templates.drawings).length === 0;
}

/** The template an indicator kind was last given, if any. */
export function indicatorTemplate(templates: ChartTemplates, kind: IndicatorKind): IndicatorTemplate | undefined {
  return templates.indicators[kind];
}

/** Remembers an indicator's parameters and look as its kind's template. The style is kept only where it has one. */
export function withIndicatorTemplate(
  templates: ChartTemplates,
  kind: IndicatorKind,
  params: Record<string, number>,
  style: IndicatorStyle | undefined,
): ChartTemplates {
  const looks = styleFor(kind, style);
  return {
    ...templates,
    indicators: { ...templates.indicators, [kind]: { params: { ...params }, ...(looks ? { style: looks } : {}) } },
  };
}

/** Remembers a drawing's look as its kind's template; a look that is none forgets the template. */
export function withDrawingTemplate(templates: ChartTemplates, kind: DrawingKind, style: DrawingStyle | undefined): ChartTemplates {
  const drawings = { ...templates.drawings };
  if (style && Object.keys(style).length > 0) drawings[kind] = style;
  else delete drawings[kind];
  return { ...templates, drawings };
}

/**
 * The setting a new indicator of `kind` starts with: its template's parameters and look, else the defaults. A coloured line takes its
 * template's colour unless another line on the chart already has it, in which case it is given one no other line has.
 */
export function newIndicatorSetting(kind: IndicatorKind, templates: ChartTemplates, existing: readonly IndicatorSetting[]): IndicatorSetting {
  const template = indicatorTemplate(templates, kind);
  const params = template ? { ...defaultParams(kind), ...template.params } : defaultParams(kind);
  let style: IndicatorStyle | undefined = template?.style ? { ...template.style } : undefined;
  if (isColoredOverlay(kind)) {
    const wanted = style?.color;
    const taken = existing.some((other) => isColoredOverlay(other.kind) && other.style?.color === wanted);
    style = { ...(style ?? {}), color: wanted && !taken ? wanted : pickIndicatorColor(existing) };
  }
  return { kind, params, ...(style ? { style } : {}) };
}

/** The look a new drawing of `kind` starts with: its template, if the reader has adjusted one. */
export function newDrawingStyle(kind: DrawingKind, templates: ChartTemplates): DrawingStyle | undefined {
  const style = templates.drawings[kind];
  return style ? { ...style } : undefined;
}
