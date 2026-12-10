'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  HistogramSeries,
  LineSeries,
  type CandlestickData,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type HistogramData,
  type LineData,
  type Time,
  type WhitespaceData,
  type UTCTimestamp,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type IPanePrimitive,
  type IPrimitivePaneRenderer,
  type IPrimitivePaneView,
  createChart,
  createSeriesMarkers,
} from 'lightweight-charts';
import { type Candle, type Interval, intervalToMs } from '@stocky/core';
import type { ChartSyncGroup } from '@/hooks/use-chart-sync';
import { type LevelOverlay, keyLevelOverlays, levelSeriesOptions, syncLevelMarkers } from '@/lib/key-levels';
import { VIETNAM_LOCALIZATION, chartTimeOptions, vietnamTickMark } from '@/lib/chart-time';
import { PANE_ANCHOR_SCALE, paneAnchorPoints } from '@/lib/pane-anchor';
import { CHART_EVENT_KINDS, CHART_EVENT_LETTER, type ChartEvent, type ChartEventKind, EVENT_COLOR, placeEvents } from '@/lib/chart-events';
import {
  type EventMarker,
  type EventMarkerPrimitiveHandle,
  eventMarkY,
  eventMarkerAt,
  eventMarkerPrimitive,
} from '@/lib/event-marker-primitive';
import { measurePrimitive, type MeasureHandle } from '@/lib/measure-primitive';
import { timeMeasurePrimitive } from '@/lib/time-measure-primitive';
import { STRONG_BAR_COLORS, strongBarColors, strongBarParams, strongBars } from '@/lib/strong-bar';
import { timeMeasureLabel } from '@/lib/time-measure';
import { type PriceTag, type PriceTagHandle, priceTagPrimitive } from '@/lib/price-tag-primitive';
import { type IdeaNotesHandle, ideaNotesPrimitive } from '@/lib/idea-text-primitive';
import { type NoteEditRequest, centerOf, hitBodyAt, shiftDrawing } from '@/lib/drawing-move';
import type { ChartType } from '@/lib/chart-settings';
import { formatCompact, formatPercent, formatPrice, priceCurrency } from '@/lib/format';
import { type Drawing, type DrawingKind, type DrawingPoint, type DrawingStyle, sanitizeNoteText } from '@/lib/drawings';
import { nearestBarPrice } from '@/lib/magnet-mode';
import { shownAt } from '@/lib/visibility';
import { rectCorner } from '@/lib/shape-geometry';
import { isPositionHandle, movePositionHandle } from '@/lib/position-drawing';
import { lineLook, profileWidthOf, styleOf } from '@/lib/drawing-style';
import { type DrawingEnd, LINE_HIT_PX, isRectEdge, moveRectEdge, hitDrawingAt, hitDrawingEndAt, hitNoteBodyAt, hitRayAt, noteGrabAt } from '@/lib/drawing-hits';
import { drawingShapes } from '@/lib/drawing-shapes';
import { type PaneDrawingLayer, createPaneDrawingLayer } from '@/lib/pane-drawing-layer';
import { type PixelShape, shapePrimitive } from '@/lib/shape-primitive';
import {
  anchoredVwap,
  adr,
  adx,
  atr,
  bollingerBands,
  donchianChannel,
  ema,
  macd,
  obv,
  rsi,
  sma,
  rollingVwap,
  stochastic,
  utcDayAnchor,
  volumeProfile,
  vwap,
  wma,
  type OHLCV,
} from '@stocky/indicators';
import { indexIntervalFor, indexPaneData } from '@/lib/index-bars';
import { alignedIndexCloses, barsFor, oneilRelativeStrength, vnindexRelativeStrength } from '@/lib/relative-strength';
import { sectorRankSeries } from '@/lib/sector-rank-series';
import type { SectorRankPoint } from '@stocky/db/pure';
import { ATR_STOP_COLOR, DEFAULT_LINE_WIDTH, POC_COLOR, VN_AVERAGE_COLORS, type IndicatorInstance, type ProfileKind, indicatorDefinition, isProfileKind, lineOptions, overlayDefaultColor, vwapShownOn, embeddedVolume, isOverlay, rsiLevels, rsiZones, sectorRankLevel, vnAverages } from '@/lib/indicators';
import { DEFAULT_PROFILE_OPACITY, type ProfileLayout, type SessionPeriod, layoutProfile, profileAlphas, sessionProfileShown, vrvpBox, sessionShiftMs, sessionSpans } from '@/lib/volume-profile-chart';
import { type BandPrimitiveHandle, bandPrimitive } from '@/lib/band-primitive';
import { type ProfileInk, type ProfilePrimitiveHandle, profilePrimitive } from '@/lib/volume-profile-primitive';
import { ichimokuDrawing, type CloudSegment } from '@/lib/ichimoku-chart';
import { type CloudStyle, type IchimokuCloudHandle, ichimokuCloudPrimitive } from '@/lib/ichimoku-primitive';
import { atrStop } from '@/lib/atr-stop';

export type { ChartType };

/**
 * Price-axis behaviour shared by every pane: drag the axis to stretch or squash
 * the price scale, double-click it to hand scaling back to auto-fit. Dragging
 * the time axis zooms time, and double-clicking it resets that too.
 *
 * Exported because the quick chart is a chart too: a reader who can stretch an
 * oscillator's axis on the full chart expects the same gesture in a hover panel,
 * and one definition is what keeps the two from drifting apart.
 */
/**
 * The width of every chart's right price scale, the same on the price chart and on each pane under it. The time axis is shared by
 * the charts, so a bar sits at the same x in every pane only when their plot areas are the same width; a scale whose labels were
 * wider (say "-2000.00" under MACD) would make its plot narrower and its bars drift. Wide enough for the widest label they show.
 */
export const PRICE_SCALE_MIN_WIDTH = 76;

export const AXIS_INTERACTION = {
  handleScale: {
    axisPressedMouseMove: { time: true, price: true },
    axisDoubleClickReset: { time: true, price: true },
  },
} as const;

export type { IndicatorInstance };

/** A horizontal marker on the price pane, such as a position's entry or stop loss. */
export interface ChartPriceLine {
  id: string;
  price: number;
  title: string;
  /** A portfolio's cost line: its name and shares, and its profit or loss at the price the line was drawn at. */
  cost?: { head: string; pnl: { pnl: number; percent: number } | null };
  /** `danger`: a pure, heavy red for a level that wipes the trade out, like liquidation. */
  tone: 'up' | 'down' | 'primary' | 'muted' | 'danger' | 'cost' | 'warn' | 'alert';
  /** Solid unless given; large-dashed marks a level not yet reached, thin dashed a level that only informs (the cost). */
  style?: 'solid' | 'dashed' | 'largeDashed';
  /**
   * The label is drawn as a tag with a coloured background at the right edge of the pane, in place of the line's own title
   * (bare text in the line's colour). Its text and colour then come from `tagLabels`, or from `title` and `tagTone`.
   */
  tag?: boolean;
  /** The colour of a tag's background: green, red or the line's own. */
  tagTone?: 'up' | 'down' | 'cost';
  /** Drawn heavier, e.g. because its position or order is selected. */
  emphasized?: boolean;
  /** The position or order the line belongs to. Lines with an owner are clickable. */
  ownerId?: string;
  /** Whether the line can be dragged while its owner is selected. */
  draggable?: boolean;
  /** A position's or order's stop loss or take profit, which can be hidden as a group. */
  protection?: boolean;
  /** Draggable without selecting its owner first, e.g. an order being placed. */
  alwaysDraggable?: boolean;
  /** A dragged line stops at these prices instead of going beyond them, so it cannot be dropped where its order would be refused. */
  bounds?: { min?: number; max?: number };
  /**
   * Set on a line that can be removed, such as an alert: a right click, or a press and hold on a touch screen, offers this label
   * (see `onLineMenu`).
   */
  removeLabel?: string;
  /** More items for that menu, listed above `removeLabel` (Cancel order, Close position); picked through `onLineAction`. */
  menuItems?: { key: string; label: string }[];
  /**
   * For a tagged line: the price now. Its tag then says how far the line is from it, in % (e.g. a stop order's entry being
   * placed, "Buy stop +2.35%"), kept live while the line is dragged.
   */
  distanceFrom?: number;
  /**
   * For a stop loss or take profit: the trade it protects. When set, the label
   * also shows what closing at the line's price would gain or lose, and keeps
   * that figure live while the line is dragged.
   */
  pnlAt?: {
    side: 'LONG' | 'SHORT';
    entry: number;
    quantity: number;
    /**
     * The factor the entry and the line's price are shown at, when the prices are scaled (a replay hiding them): the money is worked out
     * from both divided by it. 1 when absent.
     */
    scale?: number;
    /**
     * For an order sized by risk, whose quantity follows its stop loss: the
     * quantity at a price is risk ÷ distance, at most `maxQuantity`. Used
     * instead of `quantity`, so a stop being dragged shows the loss it will
     * really have.
     */
    riskSized?: { risk: number; maxQuantity?: number };
  };
  /**
   * Dragging this line leaves it where it is and pulls a new level out of it
   * instead. A side is null when that level already exists.
   */
  spawn?: {
    above: SpawnKind | null;
    below: SpawnKind | null;
    trade: { side: 'LONG' | 'SHORT'; entry: number; quantity: number };
    /**
     * What `above` and `below` are measured from: the market price for a
     * filled position (SL and TP are checked against it), the line itself for
     * a pending order (they are checked against its entry).
     */
    pivot: 'market' | 'line';
    /**
     * `shift`: only a Shift+drag pulls a level out; a plain drag moves the
     * line as usual. Used where the line can move, like a pending order's entry.
     */
    modifier?: 'shift';
  };
}

/** A level that can be pulled out of an entry line. */
export type SpawnKind = 'sl' | 'tp';

/** A buy or a sell of the symbol: when and at what price. */
export interface ChartTradeMark {
  id: string;
  time: number;
  price: number;
  side: 'buy' | 'sell';
}

/** An open position's entry, marked on its bar: an arrow up for a long, down for a short. */
export interface ChartEntry {
  id: string;
  time: number;
  price: number;
  side: 'long' | 'short';
  /** The marker's text, e.g. "Buy 12,300". */
  label: string;
  /** Why the order was placed, when it said. */
  idea?: string | null;
}

/** The price pane's legend: what the chart is of, and the market's state. */
export interface ChartLegend {
  /** The symbol's name, e.g. "CTCP FPT". */
  title: string;
  /** The timeframe and the venue, e.g. "1D · HOSE". */
  detail: string;
  /** The market trading now or not; null to leave it out (e.g. in a replay). */
  status: 'open' | 'closed' | null;
}

/** A moment a chart first shows: its bar is centred, with `halfBars` bars each side, and marked. */
export interface ChartFocus {
  time: number;
  halfBars: number;
}

/** A closed trade, drawn from its entry to its exit. */
export interface ChartTrade {
  id: string;
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  pnl: number;
  /** The shares traded: with the entry price, the cost a profit or loss is a percentage of. */
  quantity?: number;
  /** Why the order was placed, when it said. */
  idea?: string | null;
  /** The stop loss and take profit it was opened with, drawn while it is picked; null or absent when it had none (or it is not known). */
  stopLoss?: number | null;
  takeProfit?: number | null;
}

/**
 * The role of a line within a pattern: what it means, and so how it is drawn. A `swing` is one leg of the zigzag
 * through the formation's own swing points, a `level` is a price the shape keeps coming back to (a rectangle's sides, a
 * triangle's flat side), a `slope` is a trend line, and a `neckline` is the line a shape breaks through. The two divergences are an
 * arrow between two swing lows (bullish, green) or two swing highs (bearish, red), where the price and RSI disagree.
 */
export type PatternRole = 'swing' | 'level' | 'slope' | 'neckline' | 'divergenceBullish' | 'divergenceBearish';

/** One line of a pattern: the two points it runs between, and what it is within the shape. */
export interface PatternLine {
  from: DrawingPoint;
  to: DrawingPoint;
  role: PatternRole;
}

/**
 * A chart pattern as the detector found it, to be drawn over the candles: the kind it is, the moments it runs between
 * and the lines that make it up.
 *
 * Structurally the same as the detection module's own `DetectedPattern`, which is deliberate: this pane only reads a
 * pattern, so the two never have to be woven together and the detection module needs to know nothing about canvases.
 */
export interface DetectedPattern {
  /**
   * The kind, e.g. `rectangle`. A string rather than a union, because the detector is the one that decides what kinds
   * there are: a pattern it learns to find tomorrow is drawn and named on the chart today, without this pane changing.
   */
  kind: string;
  /** How many times the price touched the shape: the detector's own count, and the confidence it read into it. */
  touches: number;
  /** The first bar of the structure, and the last, in epoch ms. */
  fromTime: number;
  toTime: number;
  /** The lines the shape is drawn with. */
  lines: readonly PatternLine[];
}

/** lightweight-charts' LineStyle values: Solid, LargeDashed. */
const LINE_STYLES = { solid: 0, dashed: 2, largeDashed: 3 } as const;

/** What closing the line's trade at `price` would gain or lose, in money and as a share of what the trade is worth at its entry. */
function outcomeAt(spec: ChartPriceLine, shownPrice: number): { pnl: number; percent: number } | null {
  if (!spec.pnlAt) return null;
  const { side, riskSized, scale = 1 } = spec.pnlAt;
  // In the real prices, whatever the screen shows.
  const price = shownPrice / scale;
  const entry = spec.pnlAt.entry / scale;
  const distance = Math.abs(price - entry);
  const quantity = riskSized
    ? distance > 0
      ? Math.min(riskSized.risk / distance, riskSized.maxQuantity ?? Number.POSITIVE_INFINITY)
      : 0
    : spec.pnlAt.quantity;
  const pnl = (side === 'LONG' ? price - entry : entry - price) * quantity;
  const worth = entry * quantity;
  return { pnl, percent: worth > 0 ? (pnl / worth) * 100 : 0 };
}

/** The line's label: its title, plus the money at stake when it has a trade. */
function lineLabel(spec: ChartPriceLine, price: number, symbolId: string): string {
  const outcome = outcomeAt(spec, price);
  if (!outcome) return spec.title;
  const sign = outcome.pnl > 0 ? '+' : outcome.pnl < 0 ? '−' : '';
  // In the instrument's own currency, so a dong stock shows dong and not "$…​.00".
  return `${spec.title} ${sign}${formatPrice(Math.abs(outcome.pnl), priceCurrency(symbolId))}`;
}

/** A tagged stop loss or take profit's tag: its title with the money and the percentage it would gain or lose, green or red. Null with no trade. */
function outcomeTag(spec: ChartPriceLine, price: number, symbolId: string): { text: string; tone: 'up' | 'down' | 'cost' } | null {
  if (spec.distanceFrom !== undefined && spec.distanceFrom > 0) {
    const percent = ((price - spec.distanceFrom) / spec.distanceFrom) * 100;
    const sign = percent > 0 ? '+' : percent < 0 ? '−' : '';
    return { text: `${spec.title} ${sign}${Math.abs(percent).toFixed(2)}%`, tone: 'cost' };
  }
  const outcome = outcomeAt(spec, price);
  if (!outcome) return null;
  const sign = outcome.pnl > 0 ? '+' : outcome.pnl < 0 ? '−' : '';
  const money = formatPrice(Math.abs(outcome.pnl), priceCurrency(symbolId));
  return {
    text: `${spec.title} ${sign}${money} (${sign}${Math.abs(outcome.percent).toFixed(2)}%)`,
    tone: outcome.pnl > 0 ? 'up' : outcome.pnl < 0 ? 'down' : 'cost',
  };
}

interface PriceChartProps {
  /** The bar under the crosshair on the chart (ms), or null when the pointer is off it: the panes beside it read their values there. */
  onHover?: (timeMs: number | null) => void;
  candles: Candle[];
  chartType: ChartType;
  /** Every indicator on the chart; this pane draws the overlays among them. */
  indicators: IndicatorInstance[];
  /** The interval `candles` are in. When it changes the view re-centres. */
  interval: Interval;
  /**
   * What `candles` are of, typically the symbol. When it changes, the price
   * scale goes back to auto-fit: a scale the user stretched for one market
   * would leave another market's prices entirely off-screen.
   */
  seriesKey?: string;
  height?: number;
  /** Locks this chart's time axis to the other panes on the page. */
  sync?: ChartSyncGroup;
  priceLines?: readonly ChartPriceLine[];
  /** The owner whose lines are selected, and so draggable. */
  selectedOwnerId?: string | null;
  /** A click on an owned line selects its owner; a click anywhere else passes null. */
  onSelectOwner?: (ownerId: string | null) => void;
  /** A click on a tag (a portfolio's cost label): its line's id and where on the screen the click was. */
  onTagClick?: (id: string, at: { x: number; y: number }) => void;
  /** A click on the chart away from any owned line, with the price under it. */
  onPriceClick?: (price: number) => void;
  /** A click on a closed trade's line (entry to exit): its id. */
  onTradeClick?: (id: string) => void;
  /**
   * A right click on the price pane, with the price under it and where on the
   * screen it was, e.g. to offer a price alert there. Without it, the
   * browser's own menu shows.
   */
  onContextMenu?: (at: { price: number; x: number; y: number }) => void;
  /** Whether the grid lines show. Shown unless it is given false. */
  showGrid?: boolean;
  /** The watermark behind the candles: the ticker, and the company name under it. Not drawn when not given. */
  watermark?: { ticker: string; name?: string; timeframe?: string } | null;
  /**
   * A right click, or a press and hold on a touch screen, on a line with a `removeLabel`: its menu, with where it opened. The line
   * is not drawn as the empty chart beside it would be.
   */
  onLineMenu?: (line: ChartPriceLine, at: { x: number; y: number }) => void;
  /** Closed trades to draw, entry to exit. */
  trades?: readonly ChartTrade[];
  /** The dividend dates to mark on the bars, and which kinds of them are shown. */
  events?: readonly ChartEvent[];
  eventKinds?: ReadonlySet<ChartEventKind>;
  /** The symbol's buys and sells, each drawn as a small triangle at its price on its bar: up and green for a buy, down and red for a sell. */
  tradeMarks?: readonly ChartTradeMark[];
  /** Open positions' entries, marked on their bars. */
  entries?: readonly ChartEntry[];
  /** Write each trade's idea, small, under its entry point (open positions' entries and the closed trades drawn). */
  showIdeas?: boolean;
  /** Whether drawings can be edited here: a double click on empty chart writes a note, a right click on a drawing offers Delete and Duplicate. */
  editable?: boolean;
  /** A note is to be written or reworded inline: where, and which (see `NoteEditRequest`). */
  onNoteEdit?: (request: NoteEditRequest) => void;
  /** A right click on a drawing, for its Delete and Duplicate menu. */
  onDrawingMenu?: (drawing: Drawing, at: { x: number; y: number }) => void;
  /** A copy of a drawing held by the pointer until a click pins it; `seq` makes a repeat count. */
  placing?: { drawing: Drawing; seq: number } | null;
  /** The copy was pinned or dropped. */
  onPlacingEnd?: () => void;
  /** Pending orders' ideas, written under their entry levels at the latest bar. */
  pendingIdeas?: readonly { id: string; price: number; idea: string }[];
  /** How many bars the chart first shows, e.g. just the span a filter's rules look at. */
  initialBars?: number;
  /** A moment to first show, centred with `halfBars` bars each side, and mark on its bar: a day a filter found a symbol. */
  focus?: ChartFocus;
  /** A legend over the price pane: the symbol, the market's state, and the OHLC of the bar under the pointer (else the latest). */
  legend?: ChartLegend;
  /** The trade picked in the list: drawn solid, and centred when picked. */
  selectedTradeId?: string | null;
  /** The open position picked in the list: centred on its entry, which runs on to the last bar. */
  selectedEntryId?: string | null;
  /** Line labels to show instead of their own, e.g. with live P&L. */
  titleOverrides?: ReadonlyMap<string, string>;
  /** Live text and colour for lines drawn as tags (`tag`), by line id, without redrawing the lines. */
  tagLabels?: ReadonlyMap<string, { text: string; tone: 'up' | 'down' | 'cost' }>;
  /** A tag above the right end of the current price line, e.g. a replay's total floating P&L across its open positions. */
  priceTag?: { text: string; tone: 'up' | 'down' | 'cost' } | null;
  /** Labels the time axis and crosshair, e.g. with bar numbers instead of dates. */
  timeFormatter?: (timeMs: number) => string;
  /**
   * The chart patterns a detector found on this market, drawn over the candles: each shape's levels, slopes and dashed
   * neckline, with its kind written beside it. Empty unless a caller hands some over, and drawn quietly — the patterns
   * are a reading of the bars, not a mark the user put there.
   */
  patterns?: readonly DetectedPattern[];
  /** Trend lines and key levels on this market's chart. */
  drawings?: readonly Drawing[];
  /** The drawing tool picked: the next drag on the chart draws with it. */
  activeTool?: DrawingKind | null;
  /** Drawings added, moved or removed. */
  onDrawingsChange?: (drawings: Drawing[]) => void;
  /** Drawings that cannot be touched: not grabbed, opened or given a menu. */
  frozenIds?: ReadonlySet<string>;
  /** The look a new drawing of each kind starts with: the reader's template for that kind. */
  drawingTemplates?: Partial<Record<DrawingKind, DrawingStyle>>;
  /** Magnetic mode: a drawing's points snap to the open, high, low or close of the bar under the pointer. */
  magnet?: boolean;
  /** A drawing was double-clicked: its settings are to be opened. */
  onDrawingOpen?: (id: string) => void;
  /** An indicator was double-clicked on its line: its settings are to be opened. */
  onIndicatorOpen?: (id: string) => void;
  /** The symbol's name in the legend was double-clicked: a search for another symbol is to open. */
  onSymbolSearch?: () => void;
  /** A drawing was completed with the active tool. */
  onToolDone?: () => void;
  /**
   * A draggable line was dropped at a new price. For a line with `spawn`,
   * `spawned` says which new level was pulled out of it.
   */
  onLineDrag?: (line: ChartPriceLine, price: number, spawned?: SpawnKind) => void;
  /** Hands out the chart the library made (null when it is taken down), for a caller that needs its picture. */
  onChart?: (chart: IChartApi | null) => void;
  /** The indicator to draw emphasised, as when its button in the indicator row is under the pointer. */
  highlightedIndicatorId?: string | null;
  /** The indicator under the pointer on the chart, or null when the pointer is on none. */
  onIndicatorHover?: (id: string | null) => void;
}

/**
 * Empty bars kept between the latest bar and the right edge, both when the
 * chart first loads and when ">>" brings it back, so the forming bar is never
 * jammed against the price axis.
 */
const RIGHT_GAP_BARS = 6;

/**
 * Empty bars appended after the latest candle. A series point, and so the end
 * of a drawing, can only sit on a time the axis already has; these give the
 * axis times in the future, so a trend line or key level can be drawn past
 * the latest bar. The views that should sit at "now" (the first view, ">>"
 * and following new bars) are anchored to the last real bar instead.
 */
const FUTURE_BARS = 300;

/**
 * How the bars moved on a new set of them: `added` bars after the previous last one, and `dropped` bars off the front of
 * a window that is full (a replay keeps only its latest bars, so each new bar pushes an old one out).
 */
export function barsMoved(
  previousLength: number,
  previousLastTime: number,
  times: readonly number[],
): { added: number; dropped: number } {
  let added = 0;
  for (const time of times) if (time > previousLastTime) added += 1;
  return { added, dropped: Math.max(0, previousLength + added - times.length) };
}

/** Times for the empty bars that follow `last`, `step` apart. */
function futureTimes(last: number, step: number): WhitespaceData<Time>[] {
  return Array.from({ length: FUTURE_BARS }, (_, k) => ({ time: toChartTime(last + (k + 1) * step) }));
}

/** How close, in pixels, the pointer must be to a line to hit it. */
/** How long a press on a removable line must last to open its menu, and how far it may wander first. */
const LINE_HOLD_MS = 500;
const HOLD_MOVE_PX = 8;
/** Movement below this is a click on the line, not a drag. */
const DRAG_THRESHOLD_PX = 3;

/** Index of the bar whose open time is closest to `time`. */
function nearestIndex(candles: readonly Candle[], time: number): number {
  let low = 0;
  let high = candles.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (candles[mid]!.time < time) low = mid + 1;
    else high = mid;
  }
  if (low > 0 && Math.abs(candles[low - 1]!.time - time) < Math.abs(candles[low]!.time - time)) {
    return low - 1;
  }
  return low;
}

/** Reads the CSS design tokens so the chart follows the app's theme exactly. */
/**
 * Liquidation and the like: a saturated red, unlike the softer `--down` used
 * for stop losses, so it reads as worse than a stop in either theme.
 */
const DANGER_COLOR = '#ff1a1a';
/** A limit price's line: yellow, apart from the blue entry and the amber cost lines. */
const WARN_COLOR = '#facc15';
/** A replay's price alert lines: orange, apart from the yellow of a stop-limit's limit. */
const ALERT_COLOR = '#f97316';
/** The average cost of a holding: orange, apart from the up, down and primary colours the other lines use. */
const COST_COLOR = '#f59e0b';
/** The text of a tag on a green, red or orange background. */
const TAG_TEXT_COLOR = '#ffffff';

export function readThemeColors(root?: Element) {
  if (typeof window === 'undefined') {
    return {
      text: '#9a9aaa',
      // The theme's own text colour: near-white on the dark theme, near-black on the light one.
      foreground: '#f4f4f7',
      grid: '#1e1e28',
      border: '#24242e',
      up: '#2dd4a0',
      down: '#f4737f',
      primary: '#8b5cf6',
      warning: '#f5b84a',
      surface: '#15151c',
    };
  }
  // Read from the element given, so a chart inside a scoped theme (the diary's chart snapshot) takes that theme's colours; the page's own
  // tokens come down to every element the same, so an ordinary chart reads exactly what the root holds.
  const style = getComputedStyle(root ?? document.documentElement);
  const read = (name: string, fallback: string) =>
    style.getPropertyValue(name).trim() || fallback;
  return {
    text: read('--text-muted', '#9a9aaa'),
    foreground: read('--text', '#f4f4f7'),
    grid: read('--grid', '#1e1e28'),
    border: read('--border', '#24242e'),
    up: read('--up', '#2dd4a0'),
    down: read('--down', '#f4737f'),
    primary: read('--primary', '#8b5cf6'),
    // A caution rather than a direction: the amber that marks a level on a detected chart pattern.
    warning: read('--warning', '#f5b84a'),
    // The surface a note's words sit on, so they read as a label of their own.
    surface: read('--surface', '#15151c'),
  };
}

/** lightweight-charts works in SECONDS; @stocky/core works in milliseconds. */
/** How near a click must come to a closed trade's line to pick it. */
const TRADE_HIT_PX = 6;

function toChartTime(ms: number): UTCTimestamp {
  return Math.floor(ms / 1000) as UTCTimestamp;
}

/**
 * Maps an indicator result onto the FULL candle series, emitting a whitespace
 * point (a time with no value) for every warm-up bar instead of omitting it.
 *
 * This matters for more than looks: panes are synchronised by logical index, and
 * an RSI series that silently starts 14 bars later would put index 100 on a
 * different bar in each pane, so scrolling the price chart would misalign the
 * oscillator beneath it.
 */
function alignToCandles(
  candles: readonly { time: number }[],
  values: readonly (number | null)[],
): (LineData<Time> | WhitespaceData<Time>)[] {
  return candles.map((candle, i) => {
    const value = values[i];
    const time = toChartTime(candle.time);
    return value == null ? { time } : { time, value };
  });
}

/**
 * A volume profile's colours: the theme's own up and down for the volume of up and down bars, red for the point of control (the
 * same red whatever the theme, as the ATR Stop's), and the warning colour for the value area's edges, a range's edges and its handles.
 */
/** How strong the RSI's oversold and overbought zones are shaded: light, so the line and the grid read through. */
const RSI_ZONE_ALPHA = 0.14;

/** The volume's moving average, on the price chart and in a pane: amber, whatever the theme. */
const VOLUME_AVERAGE_COLOR = '#f59e0b';

function profileInk(root?: Element, opacity = DEFAULT_PROFILE_OPACITY, highlighted = false, show: { bands?: number; poc?: number; valueArea?: number } = {}): ProfileInk {
  const colors = readThemeColors(root);
  return { up: colors.up, down: colors.down, line: colors.warning, poc: POC_COLOR, ...profileAlphas(opacity, highlighted), showBands: show.bands !== 0, showPoc: show.poc !== 0, showValueArea: show.valueArea !== 0 };
}

/**
 * Ichimoku's lines, in the colours its readers know: the conversion line blue, the base line red, the lagging span green, and
 * the cloud green where it is rising (span A over span B) and red where it is falling. The two cloud colours are the
 * theme's own up and down, so the cloud reads the way every other gain and loss on the chart does.
 */
function ichimokuColors(theme: { up: string; down: string }) {
  return { tenkan: '#2962ff', kijun: '#e53935', chikou: '#8bc34a', spanA: theme.up, spanB: theme.down };
}

// ---- patterns: the shapes a detector found, drawn quietly over the candles ----

/**
 * A chart with no patterns to draw: one shared empty list, so the effect that draws them does not take a fresh array
 * for a change on every render and repaint the pane for nothing.
 */
const NO_PATTERNS: readonly DetectedPattern[] = [];

/**
 * The pattern kinds in words, for the label drawn beside a shape. A chart that wrote `headShoulders` across its
 * candles would read as code; every kind the repo detects is named here, and one this map has not been taught is still
 * written out in words rather than left off the chart.
 */
const PATTERN_WORDS: Readonly<Record<string, string>> = {
  ascendingTriangle: 'Ascending triangle',
  descendingTriangle: 'Descending triangle',
  symmetricalTriangle: 'Symmetrical triangle',
  rectangle: 'Rectangle',
  doubleTop: 'Double top',
  doubleBottom: 'Double bottom',
  rsiDivergence: 'RSI divergence',
  headShoulders: 'Head and shoulders',
  inverseHeadShoulders: 'Inverse head and shoulders',
  higherLowPullback: 'Higher low pullback',
};

/** A pattern's lines: thin enough that the candles it was found in still read through it, heavy enough to see. */
const PATTERN_LINE_WIDTH = 1.25;
/** A neckline's dashes: long enough to read as a broken line, short enough to follow it. */
const PATTERN_NECKLINE_DASH = [5, 4];
/** The label's size, the gap between it and the shape it names, and the app's own sans face as much as a canvas can resolve. */
const PATTERN_FONT_PX = 11;
const PATTERN_LABEL_GAP_PX = 4;
const PATTERN_FONT = `${PATTERN_FONT_PX}px ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif`;

/**
 * A kind in words: `rectangle` reads "Rectangle", and a kind the map does not know is split at its capitals, so
 * `bullFlag` reads "Bull flag" rather than nothing at all.
 */
export function patternKindLabel(kind: string): string {
  const known = PATTERN_WORDS[kind];
  if (known !== undefined) return known;
  const words = kind.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  if (words.length === 0) return '';
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Whether a line is an RSI divergence's arrow: drawn between two swings exactly where it was given, never stretched like a level. */
function isDivergenceRole(role: PatternRole): role is 'divergenceBullish' | 'divergenceBearish' {
  return role === 'divergenceBullish' || role === 'divergenceBearish';
}

/** A divergence's arrow is thinner than a shape's lines and dotted, so the candles it joins read through it; its head is this long. */
const DIVERGENCE_LINE_WIDTH = 1;
const DIVERGENCE_DASH = [2, 3];
const DIVERGENCE_HEAD_PX = 7;

/** A point of a pattern line, if it is one: a moment or a price that is not a positive number is not drawn at all. */
function patternPoint(value: unknown): DrawingPoint | null {
  if (typeof value !== 'object' || value === null) return null;
  const { time, price } = value as Record<string, unknown>;
  if (typeof time !== 'number' || !Number.isFinite(time) || time <= 0) return null;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;
  return { time, price };
}

/**
 * The lines to draw for a pattern, from the lines it was detected with.
 *
 * A level and a neckline are horizontal, and the ends a detector reports for one are only where the price last touched
 * it: they are drawn across the structure the pattern is made of instead — its first bar to its last (the detector ends
 * it at the break, or where the order to break it expires), and never beyond — so a level found over sixty bars cannot
 * be read as a claim about the whole chart. A swing leg and a slope are the lines themselves, and are drawn exactly where
 * they were given.
 *
 * Each line comes back ordered by time, so a caller can feed its two ends straight to the canvas. Lines that cannot be
 * drawn — a moment or a price that is not a positive number, a "slope" with no slope in it, a shape with no span at
 * all — are dropped rather than drawn wrong.
 */
export function patternSegments(pattern: DetectedPattern): PatternLine[] {
  const segments: PatternLine[] = [];
  for (const line of pattern.lines) {
    const first = patternPoint(line.from);
    const last = patternPoint(line.to);
    if (!first || !last) continue;
    const a = first.time <= last.time ? first : last;
    const b = a === first ? last : first;
    if (line.role === 'slope' || line.role === 'swing' || isDivergenceRole(line.role)) {
      // A "slope" whose ends sit on the same bar is a level wearing the wrong role: there is nothing to draw for it.
      if (a.time === b.time) continue;
      segments.push({ role: line.role, from: a, to: b });
      continue;
    }
    // The structure the pattern was found in; a pattern that reports none falls back to the line's own span, so a
    // shape found by a simpler detector is still drawn.
    const structured = pattern.fromTime > 0 && pattern.toTime > pattern.fromTime;
    const from = structured ? pattern.fromTime : a.time;
    const to = structured ? pattern.toTime : b.time;
    if (from === to) continue;
    // Its price is the first end's, forced horizontal, the same way a key level the user drew is.
    segments.push({ role: line.role, from: { time: from, price: a.price }, to: { time: to, price: a.price } });
  }
  return segments;
}

/** How one kind of line is drawn: its colour, and whether it is broken into dashes. */
export interface PatternStyle {
  color: string;
  dashed: boolean;
}

/** All of a pattern's ink: one style per role, and the colour its name is written in. */
export interface PatternInk {
  styles: Readonly<Record<PatternRole, PatternStyle>>;
  label: string;
}

/**
 * A pattern's ink, from the theme tokens the chart already reads: a level in the warning amber, the swing legs and a slope
 * in the primary violet the app draws its lines in, and a neckline dashed in the muted text tone — a neckline is the line a shape
 * breaks through, and reading as a broken line is the whole point of it. The name wears the muted tone too, so it
 * labels the shape without competing with the candles. A bullish divergence is drawn in the theme's up colour and a bearish one in its
 * down colour, like every other gain and loss on the chart.
 */
export function patternInk(colors: { warning: string; primary: string; text: string; up?: string; down?: string }): PatternInk {
  return {
    styles: {
      swing: { color: colors.primary, dashed: false },
      level: { color: colors.warning, dashed: false },
      slope: { color: colors.primary, dashed: false },
      neckline: { color: colors.text, dashed: true },
      divergenceBullish: { color: colors.up ?? '#2dd4a0', dashed: true },
      divergenceBearish: { color: colors.down ?? '#f4737f', dashed: true },
    },
    label: colors.text,
  };
}

/** Where a pattern's name is drawn: the x of its left edge, and how solid it is. */
export interface PatternLabelPlacement {
  x: number;
  alpha: number;
}

/**
 * Where a pattern's name sits in the pane: centred on the shape's right edge, pushed back inside the plot area so it
 * never runs over the price axis, and faded by how far it had to be pushed — a label with only just enough room reads
 * as a whisper rather than being cut off at the axis. Null when the pane has no room for it at all, so a narrow chart
 * shows the shape without a name instead of a name over the axis.
 */
export function patternLabelPlacement(options: {
  /** The x the label would like to be centred on: the pattern's right edge. */
  anchor: number;
  /** The label's width in pixels, as the canvas measures it. */
  width: number;
  /** The plot area's right edge, where the price axis begins. */
  axis: number;
  /** The gap kept between the label and the edges. */
  gap?: number;
}): PatternLabelPlacement | null {
  const gap = options.gap ?? PATTERN_LABEL_GAP_PX;
  const { anchor, axis, width } = options;
  if (!Number.isFinite(anchor) || !Number.isFinite(axis) || !Number.isFinite(width) || width <= 0) return null;
  if (axis - gap * 2 < width) return null;
  const wanted = anchor - width / 2;
  const x = Math.min(Math.max(wanted, gap), axis - gap - width);
  return { x, alpha: Math.max(0, 1 - Math.abs(wanted - x) / width) };
}

/**
 * A small solid head on the end of a line, pointing the way the line runs. Drawn undashed whatever the line itself is, so the
 * dots of a dotted arrow never break its point.
 */
function drawArrowHead(context: CanvasRenderingContext2D, from: { x: number; y: number }, to: { x: number; y: number }, color: string): void {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  if (!Number.isFinite(angle)) return;
  const spread = 0.45;
  context.setLineDash([]);
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(to.x, to.y);
  context.lineTo(to.x - DIVERGENCE_HEAD_PX * Math.cos(angle - spread), to.y - DIVERGENCE_HEAD_PX * Math.sin(angle - spread));
  context.lineTo(to.x - DIVERGENCE_HEAD_PX * Math.cos(angle + spread), to.y - DIVERGENCE_HEAD_PX * Math.sin(angle + spread));
  context.closePath();
  context.fill();
}

/** A pattern reduced to what is drawn: its name in words, and the lines that make it up. */
interface PatternShape {
  label: string;
  lines: readonly PatternLine[];
}

/** A pattern line as it is drawn: the role it wears, and the two pane coordinates it runs between. */
interface PaneLine {
  role: PatternRole;
  a: { x: number; y: number };
  b: { x: number; y: number };
}

export interface PatternPrimitiveHandle extends IPanePrimitive<Time> {
  /**
   * Replaces the shapes drawn and the ink they are drawn in, and asks the pane to paint again. The ink is handed in
   * rather than read inside the renderer: a repaint happens on every frame of a pan, and reading the theme's computed
   * styles on each of those would cost more than the drawing does.
   */
  setPatterns(patterns: readonly DetectedPattern[], ink: PatternInk): void;
}

/**
 * Every detected pattern, drawn as one pane primitive: thin levels, slopes and a dashed neckline, with the kind's name
 * beside each shape.
 *
 * A pane primitive rather than a series, as the price measure is, because none of a pattern is a price over time: it
 * is a shape laid over the candles, with dashed parts and a caption, and a series can draw none of that. It also keeps
 * a pattern out of the price scale — one found three months back must not squash today's candles into a corner — and,
 * since the library repaints primitives with the pane, a pan, a zoom, a resize and a theme change all bring the shapes
 * with them without any of that being tracked here.
 */
export function patternPrimitive(options: {
  /** Where a point of a pattern sits on the pane now: the chart's own time and price scales, through the bars it has. */
  toPixel: (point: DrawingPoint) => { x: number; y: number } | null;
}): PatternPrimitiveHandle {
  let shapes: readonly PatternShape[] = [];
  let ink: PatternInk = patternInk({ warning: '#f5b84a', primary: '#8b5cf6', text: '#9a9aaa' });
  // Given by the pane when the primitive is attached; the only way to ask for a repaint.
  let repaint: (() => void) | null = null;

  const renderer: IPrimitivePaneRenderer = {
    draw: (target) => {
      if (shapes.length === 0) return;
      target.useMediaCoordinateSpace(({ context, mediaSize }) => {
        context.save();
        // Clipped to the pane: a pattern half scrolled off the chart still has its ends mapped, and they would
        // otherwise land on the price axis or in the pane below this one.
        context.beginPath();
        context.rect(0, 0, mediaSize.width, mediaSize.height);
        context.clip();
        context.font = PATTERN_FONT;
        context.textAlign = 'left';
        context.textBaseline = 'alphabetic';
        for (const shape of shapes) {
          const lines: PaneLine[] = [];
          for (const line of shape.lines) {
            const a = options.toPixel(line.from);
            const b = options.toPixel(line.to);
            if (a && b) lines.push({ role: line.role, a, b });
          }
          if (lines.length === 0) continue;
          // The label's anchor: the furthest right of the lines' later ends, over the top of the shape, so it reads as
          // a caption on the pattern rather than across the candles it was found in.
          const first = lines[0]!;
          let right = first.b;
          let top = Math.min(first.a.y, first.b.y);
          let bottom = Math.max(first.a.y, first.b.y);
          for (const line of lines.slice(1)) {
            if (line.b.x > right.x) right = line.b;
            top = Math.min(top, line.a.y, line.b.y);
            bottom = Math.max(bottom, line.a.y, line.b.y);
          }
          for (const line of lines) {
            const style = ink.styles[line.role];
            const arrow = isDivergenceRole(line.role);
            context.strokeStyle = style.color;
            context.lineWidth = arrow ? DIVERGENCE_LINE_WIDTH : PATTERN_LINE_WIDTH;
            context.setLineDash(arrow ? DIVERGENCE_DASH : style.dashed ? PATTERN_NECKLINE_DASH : []);
            context.beginPath();
            context.moveTo(line.a.x, line.a.y);
            context.lineTo(line.b.x, line.b.y);
            context.stroke();
            if (arrow) drawArrowHead(context, line.a, line.b, style.color);
          }
          if (shape.label.length === 0) continue;
          const placement = patternLabelPlacement({
            anchor: right.x,
            width: Math.ceil(context.measureText(shape.label).width),
            axis: mediaSize.width,
          });
          if (!placement || placement.alpha <= 0) continue;
          // Above the shape, and under it when the pane's top leaves no room: a name pushed off the top reads as chart
          // furniture rather than as part of the pattern.
          const above = top - PATTERN_LABEL_GAP_PX;
          const baseline = above - PATTERN_FONT_PX >= 0 ? above : bottom + PATTERN_LABEL_GAP_PX + PATTERN_FONT_PX;
          context.globalAlpha = placement.alpha;
          context.fillStyle = ink.label;
          context.fillText(shape.label, placement.x, baseline);
          context.globalAlpha = 1;
        }
        // `restore` puts the dashes and the alpha back, so nothing drawn after this on the same context is broken.
        context.restore();
      });
    },
  };

  const view: IPrimitivePaneView = { renderer: () => renderer };
  return {
    attached: (param) => {
      repaint = param.requestUpdate;
    },
    detached: () => {
      repaint = null;
    },
    paneViews: () => [view],
    setPatterns: (patterns, next) => {
      // Worked out here rather than on every repaint: a pan repaints the pane on every frame, and the lines a pattern
      // is drawn with do not change while the view moves.
      shapes = patterns
        // A divergence is a mark between two swings, many on a chart: each carries no name, which would be written over the candles again and again.
        .map((pattern) => ({ label: pattern.kind === 'rsiDivergence' ? '' : patternKindLabel(pattern.kind), lines: patternSegments(pattern) }))
        .filter((shape) => shape.lines.length > 0);
      ink = next;
      repaint?.();
    },
  };
}

const NO_CHART_EVENTS: readonly ChartEvent[] = [];
const ALL_EVENT_KINDS: ReadonlySet<ChartEventKind> = new Set(CHART_EVENT_KINDS);

export function PriceChart({
  onHover,
  candles,
  events = NO_CHART_EVENTS,
  eventKinds = ALL_EVENT_KINDS,
  tradeMarks,
  chartType,
  indicators,
  interval,
  height = 460,
  sync,
  seriesKey,
  priceLines,
  selectedOwnerId = null,
  onSelectOwner,
  onTagClick,
  onTradeClick,
  onPriceClick,
  onContextMenu,
  showGrid = true,
  watermark,
  onLineMenu,
  onLineDrag,
  trades,
  entries,
  showIdeas = false,
  editable = false,
  onNoteEdit,
  onDrawingMenu,
  placing,
  onPlacingEnd,
  pendingIdeas,
  initialBars,
  focus,
  legend,
  selectedTradeId = null,
  selectedEntryId = null,
  titleOverrides,
  tagLabels,
  priceTag,
  timeFormatter,
  patterns = NO_PATTERNS,
  drawings,
  activeTool = null,
  onDrawingsChange,
  frozenIds,
  drawingTemplates,
  magnet = false,
  onDrawingOpen,
  onIndicatorOpen,
  onSymbolSearch,
  onToolDone,
  onChart,
  highlightedIndicatorId = null,
  onIndicatorHover,
}: PriceChartProps) {
  const t = useTranslations('Chart');
  const locale = useLocale();
  const containerRef = useRef<HTMLDivElement>(null);
  const onChartRef = useRef(onChart);
  onChartRef.current = onChart;
  const onIndicatorHoverRef = useRef(onIndicatorHover);
  onIndicatorHoverRef.current = onIndicatorHover;
  const highlightRef = useRef(highlightedIndicatorId);
  highlightRef.current = highlightedIndicatorId;
  /** Which indicator each overlay series belongs to, and the thickness it is drawn at before any emphasis. */
  const overlayOwnerRef = useRef<Map<string, { owner: string; width: number }>>(new Map());
  const chartRef = useRef<IChartApi | null>(null);
  const priceSeriesRef = useRef<ISeriesApi<'Candlestick' | 'Bar' | 'Line' | 'Area'> | null>(null);
  /** The tags drawn for the lines that ask for one. */
  const tagsRef = useRef<PriceTagHandle | null>(null);
  /** The tags as last set, for a dragged line's tag to move within. */
  const tagListRef = useRef<PriceTag[]>([]);
  const overlayRefs = useRef<Map<string, ISeriesApi<'Line'>>>(new Map());
  /** The Ichimoku clouds, by the span series each is drawn from. */
  const cloudRefs = useRef<Map<string, IchimokuCloudHandle>>(new Map());
  const volumeRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const volumeAverageRef = useRef<ISeriesApi<'Line'> | null>(null);
  /** The drawn price lines by id, with the spec each was drawn from. */
  const lineRefs = useRef<Map<string, { line: IPriceLine; spec: ChartPriceLine }>>(new Map());
  /** The series last fed in, to find the bar at the centre of the old view. */
  /**
   * The dividend dates on the bars: a row of letters above the time axis, one per date, each standing for its kind. The row is painted
   * over the chart and read again on every repaint, so it moves with the bars.
   */
  const eventsRef = useRef<{ events: readonly ChartEvent[]; kinds: ReadonlySet<ChartEventKind> }>({ events: [], kinds: ALL_EVENT_KINDS });
  const eventMarksRef = useRef<{ chart: unknown; mark: EventMarkerPrimitiveHandle } | null>(null);
  const eventMarks = (): EventMarker[] => {
    const chart = chartRef.current;
    const bars = previousSeriesRef.current?.candles;
    if (!chart || !bars) return [];
    const marks: EventMarker[] = [];
    for (const placed of placeEvents(eventsRef.current.events, bars, eventsRef.current.kinds)) {
      const x = chart.timeScale().timeToCoordinate(toChartTime(placed.time));
      if (x === null) continue;
      // Two or three dates on one bar stack up from the bottom, all centred on the bar.
      placed.kinds.forEach((kind, row) => {
        marks.push({
          x,
          row,
          letter: CHART_EVENT_LETTER[kind],
          color: EVENT_COLOR[kind],
          events: placed.events.filter((event) => event.kind === kind),
        });
      });
    }
    return marks;
  };
  const paintEvents = () => {
    const chart = chartRef.current;
    const pane = chart?.panes()[0];
    if (!chart || !pane) return;
    // A rebuilt chart has a new pane, so the marks are attached to it again.
    if (eventMarksRef.current?.chart !== chart) {
      const mark = eventMarkerPrimitive({ markers: eventMarks });
      pane.attachPrimitive(mark);
      eventMarksRef.current = { chart, mark };
    }
    eventMarksRef.current.mark.refresh();
  };

  /**
   * The symbol's buys and sells, marked the way charting platforms do: an up arrow under the bar for a buy and a down arrow over it for a
   * sell, with the price beside it. The library's own series markers, so they sit by the bar they belong to at any zoom, clear of the candle.
   */
  const tradeMarksRef = useRef<readonly ChartTradeMark[]>([]);
  const tradeMarkLayerRef = useRef<{ series: unknown; plugin: ISeriesMarkersPluginApi<Time> } | null>(null);
  const paintTradeMarks = () => {
    const series = priceSeriesRef.current;
    const bars = previousSeriesRef.current?.candles;
    if (!series) return;
    // A rebuilt chart has a new series, so the markers are attached to it again.
    if (tradeMarkLayerRef.current?.series !== series) {
      tradeMarkLayerRef.current = { series, plugin: createSeriesMarkers(series, []) };
    }
    const plugin = tradeMarkLayerRef.current.plugin;
    if (!bars || bars.length === 0) {
      plugin.setMarkers([]);
      return;
    }
    const theme = readThemeColors(containerRef.current ?? undefined);
    const first = bars[0]!.time;
    const markers: SeriesMarker<Time>[] = [];
    for (const trade of tradeMarksRef.current) {
      if (trade.time < first) continue;
      // The bar the transaction falls in: the nearest one, or the one before when that opens after it.
      const index = nearestIndex(bars, trade.time);
      const bar = bars[index]!;
      const barTime = bar.time > trade.time && index > 0 ? bars[index - 1]!.time : bar.time;
      const buy = trade.side === 'buy';
      markers.push({
        time: toChartTime(barTime),
        position: buy ? 'belowBar' : 'aboveBar',
        shape: buy ? 'arrowUp' : 'arrowDown',
        color: buy ? theme.up : theme.down,
        size: 2,
        text: `${buy ? 'B' : 'S'} ${trade.price.toLocaleString('en-US', { maximumFractionDigits: 2 })}`,
      });
    }
    markers.sort((x, y) => Number(x.time) - Number(y.time));
    plugin.setMarkers(markers);
  };

  // The mark under the pointer, and the events it stands for: shown in a small tooltip over the row.
  const [eventTip, setEventTip] = useState<{ x: number; y: number; events: ChartEvent[] } | null>(null);
  const eventTipKey = useRef('');
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const onMove = (event: PointerEvent) => {
      const mark = eventMarksRef.current?.mark;
      if (!mark) return;
      const box = element.getBoundingClientRect();
      const height = mark.height();
      const hit = eventMarkerAt(eventMarks(), event.clientX - box.left, event.clientY - box.top, height);
      const key = hit ? `${hit.x}|${hit.letter}` : '';
      if (key === eventTipKey.current) return;
      eventTipKey.current = key;
      setEventTip(hit ? { x: hit.x, y: eventMarkY(height, hit.row), events: hit.events } : null);
    };
    const onLeave = () => {
      eventTipKey.current = '';
      setEventTip(null);
    };
    element.addEventListener('pointermove', onMove);
    element.addEventListener('pointerleave', onLeave);
    return () => {
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerleave', onLeave);
    };
    // The marks are read from refs, so the listeners never need to change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const previousSeriesRef = useRef<{
    interval: Interval;
    candles: Candle[];
    seriesKey: string | undefined;
  } | null>(null);
  const candleCountRef = useRef(0);
  /** The latest price on the chart: the forming bar's close. */
  const lastPriceRef = useRef<number | null>(null);
  const updateLatestButtonRef = useRef<() => void>(() => {});

  /** One two-point line per drawn trade, plus the markers plugin for their labels. */
  const tradeSeriesRef = useRef<Map<string, ISeriesApi<'Line'>>>(new Map());
  const tradeMarkersRef = useRef<Map<string, ISeriesMarkersPluginApi<Time>>>(new Map());
  /** The counts and arrows of the Key levels indicator, by the series they are on. */
  const levelMarkerRefs = useRef<Map<string, { series: ISeriesApi<'Line'>; plugin: ISeriesMarkersPluginApi<Time> }>>(new Map());
  /** Open entries' markers, on the price series they were made for (a new chart type makes a new one). */
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const entryMarkersRef = useRef<{ series: unknown; plugin: ISeriesMarkersPluginApi<Time> } | null>(null);
  /** The timeframe the trade lines were drawn on. */
  const tradeIntervalRef = useRef<Interval | null>(null);
  /** The trade last centred on, so it is centred once per pick, not every tick. */
  const focusedTradeRef = useRef<string | null>(null);
  // Where each drawn trade runs (its bars' open times and prices), for a click on its line.
  const tradePathsRef = useRef<Map<string, { start: number; end: number; entry: number; exit: number }>>(new Map());
  // The picked trade's original stop loss and take profit segments, on the chart they were drawn on.
  const tradeLevelsRef = useRef<{ chart: IChartApi; series: ISeriesApi<'Line'>[] } | null>(null);

  /** One two-point line series per drawing, keyed by drawing id. */
  const drawingSeriesRef = useRef<Map<string, ISeriesApi<'Line'>>>(new Map());
  /** The fixed range volume profiles and the anchored VWAPs' anchors, drawn on the pane by drawing id. */
  const profiledRef = useRef<Map<string, { primitive: ProfilePrimitiveHandle; state: { drawing: Drawing } }>>(new Map());
  /** The profile indicators (visible range and sessions), by indicator id. */
  const profileIndicatorRef = useRef<Map<string, ProfilePrimitiveHandle>>(new Map());
  /**
   * The price measures, which are pane primitives rather than series: the drawing itself, the primitive, and the colour
   * it was built with (a theme flip rebuilds the chart, so the colour only has to be watched here).
   */
  const measureRef = useRef<Map<string, { primitive: MeasureHandle; state: { drawing: Drawing }; color: string }>>(
    new Map(),
  );
  /** Draws a set of drawings, adding, updating and removing series to match. */
  const renderDrawingsRef = useRef<(list: readonly Drawing[]) => void>(() => {});
  /** Draws a set of patterns, all of them through the one primitive the chart's pane holds. */
  const renderPatternsRef = useRef<(list: readonly DetectedPattern[]) => void>(() => {});

  // Latest props for the chart's event handlers, which are bound once per chart.
  const drawingsRef = useRef(drawings ?? []);
  const intervalRef = useRef(interval);
  const activeToolRef = useRef(activeTool);
  const onDrawingsChangeRef = useRef(onDrawingsChange);
  const frozenIdsRef = useRef(frozenIds);
  frozenIdsRef.current = frozenIds;
  const magnetRef = useRef(magnet);
  magnetRef.current = magnet;
  const drawingTemplatesRef = useRef(drawingTemplates);
  drawingTemplatesRef.current = drawingTemplates;
  /** The template a new drawing of this kind starts with, as the drawing's own style. */
  const templateStyleOf = (kind: DrawingKind): { style?: DrawingStyle } => {
    const style = drawingTemplatesRef.current?.[kind];
    return style ? { style: { ...style } } : {};
  };
  const onDrawingOpenRef = useRef(onDrawingOpen);
  onDrawingOpenRef.current = onDrawingOpen;
  const onIndicatorOpenRef = useRef(onIndicatorOpen);
  onIndicatorOpenRef.current = onIndicatorOpen;
  // The indicator whose line the pointer last crossed, for a double-click on it.
  const hoveredOwnerRef = useRef<string | null>(null);
  const onToolDoneRef = useRef(onToolDone);
  useEffect(() => {
    drawingsRef.current = drawings ?? [];
    intervalRef.current = interval;
    activeToolRef.current = activeTool;
    onDrawingsChangeRef.current = onDrawingsChange;
    onToolDoneRef.current = onToolDone;
    editableRef.current = editable;
    onNoteEditRef.current = onNoteEdit;
    onDrawingMenuRef.current = onDrawingMenu;
    onPlacingEndRef.current = onPlacingEnd;
  });
  const editableRef = useRef(editable);
  const onNoteEditRef = useRef(onNoteEdit);
  const onDrawingMenuRef = useRef(onDrawingMenu);
  const onPlacingEndRef = useRef(onPlacingEnd);
  // Starts holding a copy of a drawing at the pointer (set up by the chart's own effect, which owns its scales).
  const beginPlacingRef = useRef<((drawing: Drawing) => void) | null>(null);
  const placingSeq = placing?.seq;
  useEffect(() => {
    if (placing) beginPlacingRef.current?.(placing.drawing);
    // Only a new copy starts the holding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placingSeq]);
  const selectedOwnerRef = useRef(selectedOwnerId);
  const onSelectOwnerRef = useRef(onSelectOwner);
  const onTagClickRef = useRef(onTagClick);
  const onPriceClickRef = useRef(onPriceClick);
  const onTradeClickRef = useRef(onTradeClick);
  const onContextMenuRef = useRef(onContextMenu);
  const onLineMenuRef = useRef(onLineMenu);
  const onLineDragRef = useRef(onLineDrag);
  useEffect(() => {
    selectedOwnerRef.current = selectedOwnerId;
    onSelectOwnerRef.current = onSelectOwner;
    onTagClickRef.current = onTagClick;
    onPriceClickRef.current = onPriceClick;
    onTradeClickRef.current = onTradeClick;
    onContextMenuRef.current = onContextMenu;
    onLineMenuRef.current = onLineMenu;
    onLineDragRef.current = onLineDrag;
  });

  // Whether the latest bar is off-screen, and where the ">>" button sits:
  // just inside the corner formed by the price axis and the time axis.
  const [showLatest, setShowLatest] = useState(false);
  const [corner, setCorner] = useState({ right: 0, bottom: 0 });

  // Re-create the chart when the theme flips, so colours are read fresh.
  const [themeVersion, setThemeVersion] = useState(0);

  useEffect(() => {
    const observer = new MutationObserver(() => setThemeVersion((v) => v + 1));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  const ohlcv = useMemo<OHLCV[]>(
    () =>
      candles.map((c) => ({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      })),
    [candles],
  );
  // The bars a volume profile reads at every repaint: by ref, so a new tick repaints the profiles and does not rebuild them.
  const ohlcvRef = useRef(ohlcv);
  ohlcvRef.current = ohlcv;

  // ---- create the chart once per theme ----
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const colors = readThemeColors(containerRef.current ?? undefined);
    const chart = createChart(container, {
      height,
      localization: VIETNAM_LOCALIZATION,
      layout: {
        background: { color: 'transparent' },
        textColor: colors.text,
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: colors.grid },
        horzLines: { color: colors.grid },
      },
      rightPriceScale: {
        borderColor: colors.border,
        // Leave room at the bottom for the volume histogram.
        scaleMargins: { top: 0.1, bottom: 0.26 },
        minimumWidth: PRICE_SCALE_MIN_WIDTH,
      },
      timeScale: {
        borderColor: colors.border,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: vietnamTickMark,
      },
      crosshair: {
        mode: 0,
        vertLine: { color: colors.text, width: 1, style: 3, labelBackgroundColor: colors.primary },
        horzLine: { color: colors.text, width: 1, style: 3, labelBackgroundColor: colors.primary },
      },
      ...AXIS_INTERACTION,
    });

    chartRef.current = chart;
    onChartRef.current?.(chart);

    // v5 replaced addCandlestickSeries()/addAreaSeries() with addSeries(Definition).
    if (chartType === 'candlestick') {
      priceSeriesRef.current = chart.addSeries(CandlestickSeries, {
        upColor: colors.up,
        downColor: colors.down,
        borderUpColor: colors.up,
        borderDownColor: colors.down,
        wickUpColor: colors.up,
        wickDownColor: colors.down,
      });
    } else if (chartType === 'bar') {
      // OHLC bars: the tick on the left is the open, on the right the close.
      priceSeriesRef.current = chart.addSeries(BarSeries, {
        upColor: colors.up,
        downColor: colors.down,
        openVisible: true,
        thinBars: false,
      });
    } else if (chartType === 'line') {
      priceSeriesRef.current = chart.addSeries(LineSeries, {
        color: colors.primary,
        lineWidth: 2,
      });
    } else {
      priceSeriesRef.current = chart.addSeries(AreaSeries, {
        lineColor: colors.primary,
        topColor: `${colors.primary}44`,
        bottomColor: `${colors.primary}05`,
        lineWidth: 2,
      });
    }

    volumeRef.current = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
    });
    chart.priceScale('volume').applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });
    // The volume's moving average, on the same scale as its bars (fed, or left empty, by the effect below).
    volumeAverageRef.current = chart.addSeries(LineSeries, {
      color: VOLUME_AVERAGE_COLOR,
      lineWidth: 1,
      priceScaleId: 'volume',
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    const unregister = sync?.register(chart, () => priceSeriesRef.current);

    const resize = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) chart.applyOptions({ width });
    });
    resize.observe(container);

    // ---- the ">>" scroll-to-latest button ----
    const updateLatestButton = () => {
      const range = chart.timeScale().getVisibleLogicalRange();
      const last = candleCountRef.current - 1;
      setShowLatest(range !== null && last > 0 && range.to < last - 1);
      const right = chart.priceScale('right').width();
      const bottom = chart.timeScale().height();
      setCorner((previous) =>
        previous.right === right && previous.bottom === bottom ? previous : { right, bottom },
      );
    };
    updateLatestButtonRef.current = updateLatestButton;
    chart.timeScale().subscribeVisibleLogicalRangeChange(updateLatestButton);

    // ---- selecting and dragging order and position lines ----
    //
    // Price lines are drawn by the library but are not interactive, so hits
    // are tested here against each line's on-screen y. Points are relative to
    // the container, which is also the price pane's origin.

    const toLocal = (clientX: number, clientY: number) => {
      const rect = container.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top };
    };

    const hitLine = (x: number, y: number, draggableOnly: boolean): ChartPriceLine | null => {
      const series = priceSeriesRef.current;
      // Only the plot area: the price axis keeps its own drag-to-scale.
      if (!series || x < 0 || x > chart.timeScale().width()) return null;
      let best: ChartPriceLine | null = null;
      let bestDistance = LINE_HIT_PX;
      for (const { line, spec } of lineRefs.current.values()) {
        if (!spec.ownerId) continue;
        if (
          draggableOnly &&
          !(spec.draggable && (spec.alwaysDraggable || spec.ownerId === selectedOwnerRef.current))
        ) {
          continue;
        }
        const lineY = series.priceToCoordinate(line.options().price);
        if (lineY === null) continue;
        const distance = Math.abs(lineY - y);
        if (distance <= bestDistance) {
          best = spec;
          bestDistance = distance;
        }
      }
      return best;
    };

    let drag: {
      spec: ChartPriceLine;
      /** Moving the line itself, or pulling a new level out of it. */
      mode: 'move' | 'spawn';
      startY: number;
      moved: boolean;
      price: number;
      /** For a spawning drag: the level being pulled out, and its preview line. */
      spawned?: SpawnKind;
      ghost?: IPriceLine;
    } | null = null;

    // The preview of a level being pulled out of an entry line. The entry
    // itself stays put; this line follows the pointer instead.
    const showGhost = (price: number) => {
      const series = priceSeriesRef.current;
      if (drag?.mode !== 'spawn' || !drag.spec.spawn || !series) return;
      const { spawn } = drag.spec;
      // Which side of the market the pointer is on decides SL or TP, exactly
      // as the server will judge it, so a level shown here is never refused
      // for being on the wrong side. Between the entry and the market that
      // means a stop that protects profit, not a target that is already met.
      const pivot =
        spawn.pivot === 'market' ? (lastPriceRef.current ?? drag.spec.price) : drag.spec.price;
      const kind = price > pivot ? spawn.above : spawn.below;
      if (kind !== drag.spawned && drag.ghost) {
        series.removePriceLine(drag.ghost);
        drag.ghost = undefined;
      }
      drag.spawned = kind ?? undefined;
      if (!kind) return; // that side's level already exists
      const colors = readThemeColors(containerRef.current ?? undefined);
      const title = lineLabel(
        { id: 'spawn', price, title: kind === 'sl' ? 'SL' : 'TP', tone: 'muted', pnlAt: spawn.trade },
        price,
        seriesKey ?? '',
      );
      if (drag.ghost) {
        drag.ghost.applyOptions({ price, title });
      } else {
        drag.ghost = series.createPriceLine({
          price,
          color: kind === 'sl' ? colors.down : colors.up,
          lineWidth: 2,
          lineStyle: 0,
          axisLabelVisible: true,
          title,
        });
      }
    };

    const setCursor = (kind: 'drag' | 'pointer' | 'move' | null) => {
      container.classList.toggle('chart-cursor-drag', kind === 'drag');
      container.classList.toggle('chart-cursor-pointer', kind === 'pointer');
      container.classList.toggle('chart-cursor-move', kind === 'move');
    };

    const moveDrag = (clientX: number, clientY: number) => {
      const series = priceSeriesRef.current;
      if (!drag || !series) return;
      const { y } = toLocal(clientX, clientY);
      if (!drag.moved && Math.abs(y - drag.startY) < DRAG_THRESHOLD_PX) return;
      drag.moved = true;
      const raw = series.coordinateToPrice(y);
      if (raw === null || raw <= 0) return;
      // A line with bounds stops at them: what lies beyond would be refused.
      const { bounds } = drag.spec;
      const price = bounds ? Math.min(bounds.max ?? raw, Math.max(bounds.min ?? raw, raw)) : raw;
      drag.price = price;
      if (drag.mode === 'spawn') {
        showGhost(price);
        return;
      }
      // Look the line up each time: a data refresh mid-drag redraws the lines.
      // (A tagged line has no title of its own: its tag, below, says it.)
      lineRefs.current.get(drag.spec.id)?.line.applyOptions({
        price,
        ...(drag.spec.tag ? {} : { title: lineLabel(drag.spec, price, seriesKey ?? '') }),
      });
      // A tagged line takes its tag along, with the outcome at the new price.
      if (drag.spec.tag && tagsRef.current) {
        const colors = readThemeColors(containerRef.current ?? undefined);
        const background = { up: colors.up, down: colors.down, cost: COST_COLOR } as const;
        const moved = outcomeTag(drag.spec, price, seriesKey ?? '');
        const id = drag.spec.id;
        tagsRef.current.setTags(
          tagListRef.current.map((tag) =>
            tag.id === id ? { ...tag, price, ...(moved ? { text: moved.text, background: background[moved.tone] } : {}) } : tag,
          ),
        );
      }
    };

    const endDrag = () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', endDrag);
      window.removeEventListener('touchmove', onWindowTouchMove);
      window.removeEventListener('touchend', endDrag);
      window.removeEventListener('touchcancel', endDrag);
      const finished = drag;
      drag = null;
      setCursor(null);
      if (finished?.ghost) {
        try {
          priceSeriesRef.current?.removePriceLine(finished.ghost);
        } catch {
          // The chart was rebuilt mid-drag and took the preview with it.
        }
      }
      if (!finished?.moved || finished.price === finished.spec.price) return;
      if (finished.mode === 'spawn') {
        if (finished.spawned) {
          onLineDragRef.current?.(finished.spec, finished.price, finished.spawned);
        }
        return;
      }
      onLineDragRef.current?.(finished.spec, finished.price);
    };

    const onWindowMouseMove = (event: MouseEvent) => moveDrag(event.clientX, event.clientY);
    const onWindowTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      event.preventDefault();
      moveDrag(touch.clientX, touch.clientY);
    };

    // Captured before the chart sees the press, so grabbing a line does not
    // also start panning the chart underneath it.
    // A line with `spawn` pulls a new level out, unless its spawn needs Shift
    // and Shift is not held: then it is an ordinary move of the line.
    const dragMode = (spec: ChartPriceLine, shiftKey: boolean): 'move' | 'spawn' =>
      spec.spawn && (spec.spawn.modifier !== 'shift' || shiftKey) ? 'spawn' : 'move';

    // ---- drawings: trend lines and key levels ----
    //
    // Both are drawn as two-point line series whose ends sit on bars, the
    // only places a series point can go; so an end snaps to the nearest bar
    // and cannot go past the latest one.

    const bars = () => previousSeriesRef.current?.candles ?? [];

    /**
     * The pane the price is drawn in. A measure is attached here rather than to a series: it is a shape on the pane (an
     * arrow between two levels) and belongs to no single series.
     */
    const pricePane = () => chart.panes()[0] ?? null;

    /** The bar and price under a point on the pane. */
    /** A point at a screen position. Magnetic mode snaps it to the bar's prices unless `magnet` says otherwise (Ctrl held turns it off). */
    const pointAt = (x: number, y: number, magnet: boolean = magnetRef.current): DrawingPoint | null => {
      const list = bars();
      const series = priceSeriesRef.current;
      if (list.length === 0 || !series) return null;
      const logical = chart.timeScale().coordinateToLogical(x);
      const price = series.coordinateToPrice(y);
      if (logical === null || price === null || price <= 0) return null;
      const index = Math.min(list.length - 1 + FUTURE_BARS, Math.max(0, Math.round(logical)));
      const last = list[list.length - 1]!;
      const time =
        index < list.length
          ? list[index]!.time
          : last.time + (index - list.length + 1) * intervalToMs(intervalRef.current);
      // Magnetic mode: on a loaded bar, the point takes whichever of the bar's prices is nearest the pointer. Dragging goes through
      // here too, so a drag snaps as it moves.
      if (magnet && index < list.length) {
        const snapped = nearestBarPrice(list[index]!, { y, price }, (candidate) => series.priceToCoordinate(candidate));
        return { time, price: snapped };
      }
      return { time, price };
    };

    /**
     * The open time of the bar a moment falls in: a loaded bar, or one of the
     * empty bars after the latest when the moment is in the future.
     */
    const barTime = (time: number): number => {
      const list = bars();
      if (list.length === 0) return time;
      const last = list[list.length - 1]!;
      if (time > last.time) {
        const step = intervalToMs(intervalRef.current);
        const ahead = Math.min(FUTURE_BARS, Math.floor((time - last.time) / step));
        return last.time + ahead * step;
      }
      const index = nearestIndex(list, time);
      const bar = list[index]!;
      return bar.time > time && index > 0 ? list[index - 1]!.time : bar.time;
    };

    const toPixel = (point: DrawingPoint) => {
      const x = chart.timeScale().timeToCoordinate(toChartTime(barTime(point.time)));
      const y = priceSeriesRef.current?.priceToCoordinate(point.price) ?? null;
      return x === null || y === null ? null : { x, y };
    };

    /**
     * What the pane paints for a fixed range volume profile or an anchored VWAP: the profile of the bars between the two points,
     * growing right from the first of them across 70% of the range, with the range's edges; or just the anchor's dot.
     */
    const drawingProfileLayouts = (drawing: Drawing): ProfileLayout[] => {
      const list = bars();
      const series = priceSeriesRef.current;
      const a = toPixel(drawing.a);
      if (!series || list.length === 0 || !a) return [];
      const none = { direction: 1 as const, rows: [], pocY: null, valueTop: null, valueBottom: null };
      const hovered = hoveredDrawing === drawing.id;
      if (drawing.kind === 'avwap') return [{ ...none, anchorX: a.x, lineFrom: a.x, lineTo: a.x, handles: hovered ? [a] : [] }];
      const b = toPixel(drawing.b);
      if (!b) return [];
      const first = nearestIndex(list, barTime(drawing.a.time));
      const last = nearestIndex(list, barTime(drawing.b.time));
      const profile = volumeProfile(list.slice(Math.min(first, last), Math.max(first, last) + 1));
      const x0 = Math.min(a.x, b.x);
      const x1 = Math.max(a.x, b.x);
      const placed = profile
        ? layoutProfile(profile, { anchorX: x0, direction: 1, maxWidth: (x1 - x0) * (profileWidthOf(drawing.style) / 100), lineFrom: x0, lineTo: x1 }, (price) => series.priceToCoordinate(price))
        : null;
      return [{ ...(placed ?? { ...none, anchorX: x0, lineFrom: x0, lineTo: x1 }), frame: { x0, x1 }, handles: hovered ? [a, b] : [] }];
    };

    /** The rectangles, Fibonacci retracements, rays and notes, in pixels now: the caller maps each drawing's points through the scales. */
    const shapesOf = (list: readonly Drawing[]): PixelShape[] =>
      drawingShapes(list, toPixel, readThemeColors(containerRef.current ?? undefined), (price) => formatPrice(price, priceCurrency(seriesKey ?? '')), hoveredDrawing);
    // The drawings the shape layer paints: the ones renderDrawings was last given, which during a drag is the drawing being drawn,
    // so a rectangle or a retracement follows the pointer rather than appearing on release.
    let shownDrawings: readonly Drawing[] = drawingsRef.current;
    // The drawing the pointer is over: its anchors show, and no other's do.
    let hoveredDrawing: string | null = null;
    const shapeLayer = shapePrimitive({ shapes: () => shapesOf(shownDrawings) });
    pricePane()?.attachPrimitive(shapeLayer);

    const renderDrawings = (all: readonly Drawing[]) => {
      // Only the price pane's drawings on this timeframe are drawn and can be picked; the saved list keeps all of them, and an
      // indicator pane draws its own.
      const list = all.filter((drawing) => !drawing.pane && shownAt(drawing.visible, intervalRef.current));
      shownDrawings = list;
      const drawn = drawingSeriesRef.current;
      const measured = measureRef.current;
      const wanted = new Set(list.map((d) => d.id));
      for (const [id, series] of drawn) {
        if (!wanted.has(id)) {
          chart.removeSeries(series);
          drawn.delete(id);
        }
      }
      for (const [id, entry] of measured) {
        if (!wanted.has(id)) {
          pricePane()?.detachPrimitive(entry.primitive);
          measured.delete(id);
        }
      }
      const profiled = profiledRef.current;
      for (const [id, entry] of profiled) {
        if (!wanted.has(id)) {
          pricePane()?.detachPrimitive(entry.primitive);
          profiled.delete(id);
        }
      }
      // Until bars have loaded there is nothing to snap to, and a point off
      // the bars would add a stray time to the axis.
      if (bars().length === 0) return;
      const colors = readThemeColors(containerRef.current ?? undefined);
      for (const drawing of list) {
        if (drawing.kind === 'frvp' || drawing.kind === 'avwap') {
          // The profile of the bars between two points, or the anchor of a VWAP: shapes on the pane, with the profile or the
          // line worked out from the bars at every repaint.
          const entry = profiled.get(drawing.id);
          if (entry) {
            entry.state.drawing = drawing;
            entry.primitive.refresh();
          } else {
            const state = { drawing };
            const primitive = profilePrimitive({
              layouts: () => drawingProfileLayouts(state.drawing),
              ink: () => profileInk(containerRef.current ?? undefined),
            });
            pricePane()?.attachPrimitive(primitive);
            profiled.set(drawing.id, { primitive, state });
          }
          if (drawing.kind === 'avwap') {
            // The line itself is a series, from the anchor bar on.
            let line = drawn.get(drawing.id);
            if (!line) {
              line = chart.addSeries(LineSeries, {
                color: colors.warning,
                lineWidth: 2,
                priceLineVisible: false,
                lastValueVisible: false,
                crosshairMarkerVisible: false,
                autoscaleInfoProvider: () => null,
              });
              drawn.set(drawing.id, line);
            } else {
              const look = lineLook(styleOf(drawing), colors.warning);
              line.applyOptions({ color: look.color, lineWidth: look.width, lineStyle: look.dash });
            }
            const list = bars();
            const anchor = nearestIndex(list, barTime(drawing.a.time));
            const values = anchoredVwap(list, anchor);
            line.setData(
              values.flatMap((value, at) => (value === null ? [] : [{ time: toChartTime(list[at]!.time), value }])),
            );
          }
          continue;
        }
        if (drawing.kind === 'measure' || drawing.kind === 'timemeasure') {
          // A measure is drawn on the pane, not as a series: the arrow is vertical, and no series can be that.
          const leftOver = drawn.get(drawing.id);
          if (leftOver) {
            chart.removeSeries(leftOver);
            drawn.delete(drawing.id);
          }
          const entry = measured.get(drawing.id);
          const look = lineLook(styleOf(drawing), colors.foreground);
          const key = `${drawing.kind}|${look.color}|${look.width}|${look.dash}`;
          if (entry && entry.color === key) {
            entry.state.drawing = drawing;
            // Its numbers have changed and the pane is not looking: ask it to draw again, as a drag steps.
            entry.primitive.refresh();
            continue;
          }
          if (entry) pricePane()?.detachPrimitive(entry.primitive);
          const state = { drawing };
          const primitive =
            drawing.kind === 'timemeasure'
              ? timeMeasurePrimitive({
                  drawing: () => state.drawing,
                  toPixel,
                  label: (aMs, bMs) =>
                    timeMeasureLabel(bars(), aMs, bMs, intervalToMs(intervalRef.current), (count) => t('timeMeasureBars', { count })),
                  color: look.color,
                  width: look.width,
                  dash: look.dash,
                })
              : measurePrimitive({
                  drawing: () => state.drawing,
                  toPixel,
                  label: formatPercent,
                  color: look.color,
                  width: look.width,
                  dash: look.dash,
                });
          pricePane()?.attachPrimitive(primitive);
          measured.set(drawing.id, { primitive, state, color: key });
          continue;
        }
        if (drawing.kind === 'rect' || drawing.kind === 'circle' || drawing.kind === 'arc' || drawing.kind === 'fib' || drawing.kind === 'note' || drawing.kind === 'ray' || drawing.kind === 'long' || drawing.kind === 'short') {
          // Drawn by the shape layer from the points, so no series of its own; one left from an earlier kind goes.
          const left = drawn.get(drawing.id);
          if (left) {
            chart.removeSeries(left);
            drawn.delete(drawing.id);
          }
          continue;
        }
        // A drawing that changed kind leaves the other sort behind: a trend line that became a measure, or the reverse.
        const staleMeasure = measured.get(drawing.id);
        if (staleMeasure) {
          pricePane()?.detachPrimitive(staleMeasure.primitive);
          measured.delete(drawing.id);
        }
        let series = drawn.get(drawing.id);
        if (!series) {
          series = chart.addSeries(LineSeries, {
            // Thin, and the theme's own colour — white on the dark theme, black on the light one — as the measure is.
            color: colors.foreground,
            lineWidth: 1,
            pointMarkersVisible: false,
            pointMarkersRadius: 2,
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
            // Drawings never stretch the price scale.
            autoscaleInfoProvider: () => null,
          });
          drawn.set(drawing.id, series);
        }
        const look = lineLook(styleOf(drawing), colors.foreground);
        // The small circles at the ends show only while the pointer is over the drawing.
        series.applyOptions({ color: look.color, lineWidth: look.width, lineStyle: look.dash, pointMarkersVisible: hoveredDrawing === drawing.id });
        const start = { time: barTime(drawing.a.time), value: drawing.a.price };
        const end = { time: barTime(drawing.b.time), value: drawing.b.price };
        const points = start.time === end.time ? [end] : start.time < end.time ? [start, end] : [end, start];
        series.setData(points.map((p) => ({ time: toChartTime(p.time), value: p.value })));
      }
      shapeLayer.refresh();
    };
    renderDrawingsRef.current = renderDrawings;
    renderDrawings(drawingsRef.current);

    // ---- detected patterns: one primitive for all of them ----
    //
    // Attached to the price pane rather than given a series each, as the measure is: the shapes are read from the
    // chart's own time and price scales on every repaint, so a pan, a zoom and a resize move them without anything
    // here having to follow. A theme flip or a new chart type rebuilds the chart, and so makes the layer again.
    const patternLayer = patternPrimitive({ toPixel });
    pricePane()?.attachPrimitive(patternLayer);
    const renderPatterns = (list: readonly DetectedPattern[]) => {
      patternLayer.setPatterns(list, patternInk(readThemeColors(containerRef.current ?? undefined)));
    };
    renderPatternsRef.current = renderPatterns;
    renderPatterns(patterns);

    /** The drawings a press can take: all but the frozen ones (a finished replay's own). */
    const liveDrawings = (): readonly Drawing[] => {
      const frozen = frozenIdsRef.current;
      return frozen && frozen.size > 0 ? shownDrawings.filter((drawing) => !frozen.has(drawing.id)) : shownDrawings;
    };
    /** The drawing end within reach of a point, if any. */
    const hitDrawingEnd = (x: number, y: number) => hitDrawingEndAt(liveDrawings(), toPixel, x, y);
    /** Where a note's body is under a point: its offset from its marker, so a drag keeps the grab point under the pointer. */
    const noteGrab = (drawing: Drawing, x: number, y: number) => noteGrabAt(drawing, toPixel, x, y);
    const hitNoteBody = (x: number, y: number) => hitNoteBodyAt(liveDrawings(), toPixel, x, y);
    /** The trend ray a point is on, if any: the one a press there moves whole. */
    const hitRay = (x: number, y: number) => hitRayAt(liveDrawings(), toPixel, chart.timeScale().width(), x, y);
    /** The drawing whose line passes within reach of a point, if any. */
    const hitDrawing = (x: number, y: number) => hitDrawingAt(liveDrawings(), toPixel, chart.timeScale().width(), x, y);
    /** The drawing whose body is under a point: its line, or anywhere inside a rectangle, a retracement, a measure or a range profile. */
    const hitBody = (x: number, y: number) => hitBodyAt(liveDrawings(), toPixel, chart.timeScale().width(), x, y);
    /** Whatever drawing is under a point, by its handle, its words or its body. */
    const drawingUnder = (x: number, y: number): Drawing | null =>
      hitDrawingEnd(x, y)?.drawing ?? hitNoteBody(x, y)?.drawing ?? hitBody(x, y);
    const hoverDrawing = (id: string | null) => {
      if (id === hoveredDrawing) return;
      hoveredDrawing = id;
      renderDrawings(drawingsRef.current);
    };

    let sketch: {
      drawing: Drawing;
      /** 'all': the drawing is moved whole, from `grab`, the point it was taken at. */
      end: DrawingEnd | 'all';
      creating: boolean;
      moved: boolean;
      offset?: { x: number; y: number };
      grab?: DrawingPoint;
      base?: Drawing;
      /** A new circle or arc placed by a click: it follows the pointer until the next click. */
      clicked?: boolean;
    } | null = null;

    const moveSketch = (clientX: number, clientY: number, ctrl = false) => {
      if (!sketch) return;
      const { x, y } = toLocal(clientX, clientY);
      // A grab keeps the point it was taken at under the pointer, so a note does not jump to the pointer by its marker.
      // Ctrl held: the point is free, not snapped, so a line can run past the bars (an extended trend line, say).
      // A circle's border point is never snapped to a bar's price: it only sets the radius.
      const free = (sketch.drawing.kind === 'circle' && sketch.end === 'b') || (sketch.drawing.kind === 'arc' && sketch.end === 'c');
      const point = pointAt(x - (sketch.offset?.x ?? 0), y - (sketch.offset?.y ?? 0), magnetRef.current && !ctrl && !free);
      if (!point) return;
      sketch.moved = true;
      const { drawing, end } = sketch;
      let next: Drawing;
      if (end === 'all') {
        // Moved whole: both points shift by how far the pointer has gone from where it took hold.
        const free = pointAt(x, y, false);
        if (!free || !sketch.grab || !sketch.base) return;
        const shifted = shiftDrawing(sketch.base, free.time - sketch.grab.time, free.price - sketch.grab.price);
        if (!shifted) return;
        next = shifted;
      } else if (isPositionHandle(end)) {
        // A level or a corner of a long or short position, worked out from the position as it was when the drag began.
        next = movePositionHandle(sketch.base ?? drawing, end, point);
      } else if (isRectEdge(end)) {
        // An edge of a rectangle: only that side moves, computed from the rectangle as it was when the drag began.
        next = moveRectEdge(sketch.base ?? drawing, end, point);
      } else if (drawing.kind === 'arc' && end === 'b' && sketch.creating) {
        // A new arc's end is still being placed: its third point goes with it, so the preview is the straight line between them.
        next = { ...drawing, b: point, c: point };
      } else if (drawing.kind === 'avwap') {
        // An anchored VWAP has the one point, the bar it starts at.
        next = { ...drawing, a: point, b: point };
      } else if (drawing.kind === 'rect' && (end === 'c1' || end === 'c2')) {
        // A corner: the corner across from it stays where it is, and the dragged one goes to the pointer.
        next = { ...drawing, a: rectCorner(drawing.a, drawing.b, end === 'c1' ? 'c2' : 'c1'), b: point };
        // From now on the dragged corner is the drawing's own `b`: the rectangle is re-derived from the anchors, not from the corner again.
        sketch.end = 'b';
      } else if (drawing.kind === 'note') {
        // A note has the one point: moving it moves the note.
        next = { ...drawing, a: point, b: point };
      } else if (drawing.kind === 'level') {
        // A key level stays horizontal at A's price: moving A moves the level,
        // moving B only changes where it ends.
        next =
          end === 'a'
            ? { ...drawing, a: point, b: { time: drawing.b.time, price: point.price } }
            : { ...drawing, b: { time: point.time, price: drawing.a.price } };
      } else {
        next = { ...drawing, [end]: point };
      }
      sketch.drawing = next;
      const others = drawingsRef.current.filter((d) => d.id !== next.id);
      renderDrawings([...others, next]);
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
      // A new arc takes three clicks: the start, the end, then the third point that sets its curvature. A drag from the start to the
      // end (released there) counts as the first two, so the next click is the third.
      if (sketch && sketch.creating && sketch.drawing.kind === 'arc' && !sketch.clicked) {
        sketch.clicked = true;
        if (sketch.moved) sketch.end = 'c';
        window.addEventListener('mousedown', onCircleClick, true);
        window.addEventListener('keydown', onCircleKey);
        return;
      }
      window.removeEventListener('mousemove', onSketchMouseMove);
      window.removeEventListener('mousedown', onCircleClick, true);
      window.removeEventListener('keydown', onCircleKey);
      const finished = sketch;
      sketch = null;
      setCursor(null);
      if (!finished) return;
      const others = drawingsRef.current.filter((d) => d.id !== finished.drawing.id);
      // A new long or short with no risk (released at the stop loss's own price) is no position: nothing is drawn, the tool stays on.
      if (finished.creating && (finished.drawing.kind === 'long' || finished.drawing.kind === 'short') && finished.drawing.a.price === finished.drawing.b.price) {
        renderDrawings(drawingsRef.current);
        return;
      }
      // A new arc whose points are not three different ones is no arc: nothing is drawn, the tool stays on.
      if (finished.creating && finished.drawing.kind === 'arc' && finished.moved) {
        const { a, b, c } = finished.drawing;
        const same = (p: DrawingPoint, q: DrawingPoint) => p.time === q.time && p.price === q.price;
        if (!c || same(a, b) || same(a, c) || same(b, c)) {
          renderDrawings(drawingsRef.current);
          return;
        }
      }
      if (!finished.moved) {
        // A click with a tool, not a drag: nothing drawn, the tool stays on.
        renderDrawings(drawingsRef.current);
        return;
      }
      onDrawingsChangeRef.current?.([...others, finished.drawing]);
      if (finished.creating) onToolDoneRef.current?.();
    };

    const onSketchMouseMove = (event: MouseEvent) => moveSketch(event.clientX, event.clientY, event.ctrlKey);
    // The click that finishes a circle: taken before the chart sees it, so it neither pans nor starts another drawing.
    const onCircleClick = (event: MouseEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      moveSketch(event.clientX, event.clientY, event.ctrlKey);
      // An arc's second click places its end; the third point is still to come.
      if (sketch && sketch.drawing.kind === 'arc' && sketch.end === 'b') {
        sketch.end = 'c';
        return;
      }
      endSketch();
    };
    // Escape drops a circle being drawn by clicks; the tool stays on.
    const onCircleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !sketch) return;
      sketch.moved = false;
      endSketch();
    };

    const startSketch = (event: MouseEvent, next: NonNullable<typeof sketch>) => {
      event.preventDefault();
      event.stopPropagation();
      sketch = next;
      // The drawing being drawn or moved shows its anchors.
      hoveredDrawing = next.drawing.id;
      setCursor('move');
      window.addEventListener('mousemove', onSketchMouseMove);
      window.addEventListener('mouseup', endSketch);
    };

    const onDoubleClick = (event: MouseEvent) => {
      const { x, y } = toLocal(event.clientX, event.clientY);
      const drawing = drawingUnder(x, y);
      if (drawing) {
        event.preventDefault();
        // A note is reworded in place; any other drawing opens its settings.
        if (drawing.kind === 'note' && editableRef.current && onNoteEditRef.current) {
          onNoteEditRef.current({ at: { x: event.clientX, y: event.clientY }, drawingId: drawing.id });
        } else {
          onDrawingOpenRef.current?.(drawing.id);
        }
        return;
      }
      const owner = hoveredOwnerRef.current;
      if (owner) {
        event.preventDefault();
        onIndicatorOpenRef.current?.(owner);
        return;
      }
      // Empty chart: a text note is started there.
      if (editableRef.current && onNoteEditRef.current && !activeToolRef.current && !hitLine(x, y, false)) {
        // Not on the price scale (right of the plot) or the time axis (below it).
        if (x < 0 || x > chart.timeScale().width()) return;
        const point = pointAt(x, y);
        if (!point) return;
        event.preventDefault();
        onNoteEditRef.current({ at: { x: event.clientX, y: event.clientY }, point });
      }
    };

    // ---- the temporary measurement: Shift+drag draws a price and time measure that goes when Shift is let go ----
    let temp: { a: DrawingPoint; b: DrawingPoint; dragging: boolean } | null = null;
    let tempPrimitives: { price: MeasureHandle; time: ReturnType<typeof timeMeasurePrimitive> } | null = null;
    const clearTemp = () => {
      window.removeEventListener('mousemove', onTempMove);
      window.removeEventListener('mouseup', onTempUp);
      window.removeEventListener('keyup', onTempKey);
      window.removeEventListener('blur', clearTemp);
      temp = null;
      if (tempPrimitives) {
        pricePane()?.detachPrimitive(tempPrimitives.price);
        pricePane()?.detachPrimitive(tempPrimitives.time);
        tempPrimitives = null;
      }
    };
    const onTempMove = (event: MouseEvent) => {
      if (!temp?.dragging || !tempPrimitives) return;
      if (!event.shiftKey) {
        clearTemp();
        return;
      }
      const { x, y } = toLocal(event.clientX, event.clientY);
      const point = pointAt(x, y, magnetRef.current && !event.ctrlKey);
      if (!point) return;
      temp.b = point;
      tempPrimitives.price.refresh();
      tempPrimitives.time.refresh();
    };
    const onTempUp = () => {
      if (temp) temp.dragging = false;
    };
    const onTempKey = (event: KeyboardEvent) => {
      if (event.key === 'Shift') clearTemp();
    };
    const startTemp = (event: MouseEvent, a: DrawingPoint) => {
      clearTemp();
      const pane = pricePane();
      if (!pane) return;
      const state = { a, b: a, dragging: true };
      temp = state;
      const color = readThemeColors(containerRef.current ?? undefined).foreground;
      const price = measurePrimitive({ drawing: () => (temp ? { a: temp.a, b: temp.b } : null), toPixel, label: formatPercent, color });
      const time = timeMeasurePrimitive({
        drawing: () => (temp ? { a: temp.a, b: temp.b } : null),
        toPixel,
        label: (aMs, bMs) => timeMeasureLabel(bars(), aMs, bMs, intervalToMs(intervalRef.current), (count) => t('timeMeasureBars', { count })),
        color,
      });
      pane.attachPrimitive(price);
      pane.attachPrimitive(time);
      tempPrimitives = { price, time };
      window.addEventListener('mousemove', onTempMove);
      window.addEventListener('mouseup', onTempUp);
      window.addEventListener('keyup', onTempKey);
      window.addEventListener('blur', clearTemp);
      event.preventDefault();
      event.stopPropagation();
    };

    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return;
      // A click pins the copy being held, where the pointer is.
      if (placing) {
        event.preventDefault();
        event.stopPropagation();
        placeAt(event.clientX, event.clientY);
        endPlacing(true);
        return;
      }
      const { x, y } = toLocal(event.clientX, event.clientY);
      if (x < 0 || x > chart.timeScale().width()) return;

      // With a tool picked, a press starts a new drawing at A.
      const tool = activeToolRef.current;
      if (tool) {
        // Ctrl held: the point is placed free of the bars, as the drag that follows it is.
        const point = pointAt(x, y, magnetRef.current && !event.ctrlKey);
        if (!point) return;
        if (tool === 'note') {
          // A note takes its words first: cancelled, nothing is placed and the tool stays on.
          event.preventDefault();
          event.stopPropagation();
          const text = sanitizeNoteText(window.prompt(t('notePrompt'), ''));
          if (!text) return;
          onDrawingsChangeRef.current?.([...drawingsRef.current, { id: crypto.randomUUID(), kind: tool, a: point, b: point, text, ...templateStyleOf(tool) }]);
          onToolDoneRef.current?.();
          return;
        }
        if (tool === 'avwap') {
          // One click places it: the bar it starts at, with nothing to drag out.
          event.preventDefault();
          event.stopPropagation();
          onDrawingsChangeRef.current?.([...drawingsRef.current, { id: crypto.randomUUID(), kind: tool, a: point, b: point, ...templateStyleOf(tool) }]);
          onToolDoneRef.current?.();
          return;
        }
        startSketch(event, {
          drawing: { id: crypto.randomUUID(), kind: tool, a: point, b: point, ...(tool === 'arc' ? { c: point } : {}), ...templateStyleOf(tool) },
          end: 'b',
          creating: true,
          moved: false,
        });
        return;
      }

      const spec = hitLine(x, y, true);
      if (!spec && event.shiftKey) {
        // Shift+drag on the plain chart: a temporary measurement, gone when Shift is released.
        const start = pointAt(x, y, magnetRef.current && !event.ctrlKey);
        if (start) {
          startTemp(event, start);
          return;
        }
      }
      if (!spec) {
        // Not an order line: maybe the end of a drawing, to move it (not when the drawings are frozen, as in a finished replay).
        if (!editableRef.current) return;
        // A note is moved by its words, not only its marker.
        const body = hitNoteBody(x, y);
        if (body) {
          startSketch(event, { drawing: body.drawing, end: 'a', creating: false, moved: false, offset: body.offset });
          return;
        }
        const hit = hitDrawingEnd(x, y);
        if (hit) {
          startSketch(event, { drawing: hit.drawing, base: hit.drawing, end: hit.end, creating: false, moved: false });
          return;
        }
        // Any other point along a trend ray swings it about its start: the start stays where it is, and the second point follows the pointer.
        const ray = hitRay(x, y);
        if (ray) {
          startSketch(event, { drawing: ray, end: 'b', creating: false, moved: false });
          return;
        }
        // Anything else on a drawing's body takes it whole: a line by the line, a rectangle, retracement, measure or profile from inside.
        const body2 = hitBody(x, y);
        const grab = body2 ? pointAt(x, y, false) : null;
        if (body2 && grab) startSketch(event, { drawing: body2, base: body2, grab, end: 'all', creating: false, moved: false });
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      drag = { spec, mode: dragMode(spec, event.shiftKey), startY: y, moved: false, price: spec.price };
      setCursor('drag');
      window.addEventListener('mousemove', onWindowMouseMove);
      window.addEventListener('mouseup', endDrag);
    };

    const beginTouchDrag = (spec: ChartPriceLine, startY: number) => {
      // Touch has no Shift, so a touch drag is always the line's plain drag.
      drag = { spec, mode: dragMode(spec, false), startY, moved: false, price: spec.price };
      window.addEventListener('touchmove', onWindowTouchMove, { passive: false });
      window.addEventListener('touchend', endDrag);
      window.addEventListener('touchcancel', endDrag);
    };

    // A removable line is held before it is dragged: a press that stays put for a moment opens its menu, and a move starts the drag.
    let hold: { spec: ChartPriceLine; clientX: number; clientY: number; x: number; y: number; timer: number } | null = null;
    const endHold = () => {
      if (!hold) return;
      window.clearTimeout(hold.timer);
      hold = null;
      window.removeEventListener('touchmove', onHoldMove);
      window.removeEventListener('touchend', endHold);
      window.removeEventListener('touchcancel', endHold);
    };
    const onHoldMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!hold || !touch) return;
      const { x, y } = toLocal(touch.clientX, touch.clientY);
      if (Math.hypot(x - hold.x, y - hold.y) < HOLD_MOVE_PX) return;
      const { spec, y: startY } = hold;
      endHold();
      event.preventDefault();
      beginTouchDrag(spec, startY);
    };
    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch || event.touches.length > 1) return;
      const { x, y } = toLocal(touch.clientX, touch.clientY);
      const spec = hitLine(x, y, true);
      if (!spec) return;
      event.preventDefault();
      event.stopPropagation();
      if ((spec.removeLabel || spec.menuItems?.length) && onLineMenuRef.current) {
        const timer = window.setTimeout(() => {
          const pressed = hold;
          endHold();
          if (pressed) onLineMenuRef.current?.(pressed.spec, { x: pressed.clientX, y: pressed.clientY });
        }, LINE_HOLD_MS);
        hold = { spec, clientX: touch.clientX, clientY: touch.clientY, x, y, timer };
        window.addEventListener('touchmove', onHoldMove, { passive: false });
        window.addEventListener('touchend', endHold);
        window.addEventListener('touchcancel', endHold);
        return;
      }
      beginTouchDrag(spec, y);
    };

    // A copy of a drawing held by the pointer (Duplicate): it follows the pointer by its middle until a click pins it; Escape drops it.
    let lastPointer: { clientX: number; clientY: number } | null = null;
    let placing: { base: Drawing; grab: DrawingPoint; drawing: Drawing } | null = null;
    const placeAt = (clientX: number, clientY: number) => {
      if (!placing) return;
      const { x, y } = toLocal(clientX, clientY);
      const free = pointAt(x, y, false);
      if (!free) return;
      const moved = shiftDrawing(placing.base, free.time - placing.grab.time, free.price - placing.grab.price);
      if (!moved) return;
      placing.drawing = moved;
      renderDrawings([...drawingsRef.current, moved]);
    };
    const onPlaceMove = (event: MouseEvent) => placeAt(event.clientX, event.clientY);
    const onPlaceKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') endPlacing(false);
    };
    function endPlacing(pin: boolean): void {
      if (!placing) return;
      const done = placing;
      placing = null;
      window.removeEventListener('mousemove', onPlaceMove);
      window.removeEventListener('keydown', onPlaceKey);
      setCursor(null);
      if (pin) onDrawingsChangeRef.current?.([...drawingsRef.current, done.drawing]);
      else renderDrawings(drawingsRef.current);
      onPlacingEndRef.current?.();
    }
    beginPlacingRef.current = (drawing) => {
      if (placing) endPlacing(false);
      placing = { base: drawing, drawing, grab: centerOf(drawing) };
      window.addEventListener('mousemove', onPlaceMove);
      window.addEventListener('keydown', onPlaceKey);
      setCursor('move');
      if (lastPointer) placeAt(lastPointer.clientX, lastPointer.clientY);
      else renderDrawings([...drawingsRef.current, drawing]);
    };

    const onHover = (event: MouseEvent) => {
      lastPointer = { clientX: event.clientX, clientY: event.clientY };
      if (placing) return;
      if (drag || sketch) return;
      const { x, y } = toLocal(event.clientX, event.clientY);
      hoverDrawing(activeToolRef.current ? null : (drawingUnder(x, y)?.id ?? null));
      if (activeToolRef.current) setCursor(null);
      else if (hitLine(x, y, true)) setCursor('drag');
      else if (hitDrawingEnd(x, y) || hitNoteBody(x, y) || hitBody(x, y)) setCursor('move');
      else if (hitLine(x, y, false) || hitDrawing(x, y)) setCursor('pointer');
      else setCursor(null);
    };

    container.addEventListener('mousedown', onMouseDown, { capture: true });
    container.addEventListener('touchstart', onTouchStart, { capture: true, passive: false });
    container.addEventListener('mousemove', onHover);
    const onLeave = () => {
      if (!sketch) hoverDrawing(null);
    };
    container.addEventListener('mouseleave', onLeave);
    container.addEventListener('dblclick', onDoubleClick);
    const onRightClick = (event: MouseEvent) => {
      const pointer = toLocal(event.clientX, event.clientY);
      const line = hitLine(pointer.x, pointer.y, false);
      if (placing) {
        event.preventDefault();
        endPlacing(false);
        return;
      }
      if ((line?.removeLabel || line?.menuItems?.length) && onLineMenuRef.current) {
        event.preventDefault();
        onLineMenuRef.current(line, { x: event.clientX, y: event.clientY });
        return;
      }
      // A drawing: its own menu, Delete and Duplicate.
      if (editableRef.current && onDrawingMenuRef.current) {
        const drawing = drawingUnder(pointer.x, pointer.y);
        if (drawing) {
          event.preventDefault();
          onDrawingMenuRef.current(drawing, { x: event.clientX, y: event.clientY });
          return;
        }
      }
      if (!onContextMenuRef.current) return;
      const rect = container.getBoundingClientRect();
      const price = priceSeriesRef.current?.coordinateToPrice(event.clientY - rect.top);
      if (price == null || !(price > 0)) return;
      event.preventDefault();
      onContextMenuRef.current({ price, x: event.clientX, y: event.clientY });
    };
    container.addEventListener('contextmenu', onRightClick);

    // Which indicator's line is under the pointer, reported to the row of buttons: a line is hovered when the pointer is near it.
    let hoveredIndicator: string | null = null;
    chart.subscribeCrosshairMove((param) => {
      let owner: string | null = null;
      const hovered = param.hoveredSeries;
      if (hovered) {
        for (const [key, series] of overlayRefs.current) {
          if (series === hovered) {
            owner = overlayOwnerRef.current.get(key)?.owner ?? null;
            break;
          }
        }
      }
      hoveredOwnerRef.current = owner;
      if (owner !== hoveredIndicator) {
        hoveredIndicator = owner;
        onIndicatorHoverRef.current?.(owner);
      }
    });

    // The closed trade whose entry-to-exit line passes within a few pixels of a point, the nearest one.
    const hitTrade = (x: number, y: number): string | null => {
      const series = priceSeriesRef.current;
      if (!onTradeClickRef.current || !series) return null;
      let best: { id: string; distance: number } | null = null;
      for (const [id, path] of tradePathsRef.current) {
        const x1 = chart.timeScale().timeToCoordinate(toChartTime(path.start));
        const x2 = chart.timeScale().timeToCoordinate(toChartTime(path.end));
        const y1 = series.priceToCoordinate(path.entry);
        const y2 = series.priceToCoordinate(path.exit);
        if (x1 === null || x2 === null || y1 === null || y2 === null) continue;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const length = dx * dx + dy * dy;
        const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / length));
        const distance = Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
        if (distance <= TRADE_HIT_PX && (!best || distance < best.distance)) best = { id, distance };
      }
      return best?.id ?? null;
    };

    // The library only reports a click when the press was not a pan.
    chart.subscribeClick((param) => {
      if (!param.point) return;
      const tagId = tagsRef.current?.hitTag(param.point.x, param.point.y);
      if (tagId) {
        const event = param.sourceEvent as MouseEvent | undefined;
        onTagClickRef.current?.(tagId, { x: event?.clientX ?? param.point.x, y: event?.clientY ?? param.point.y });
        return;
      }
      const spec = hitLine(param.point.x, param.point.y, false);
      onSelectOwnerRef.current?.(spec?.ownerId ?? null);
      // A click on empty chart also reports its price, e.g. to fill in the
      // order ticket; a click on a line only selects that line's owner.
      if (spec) return;
      const tradeId = hitTrade(param.point.x, param.point.y);
      if (tradeId) {
        // Picked where it is already in view: the chart stays put rather than centring on it.
        focusedTradeRef.current = tradeId;
        onTradeClickRef.current?.(tradeId);
        return;
      }
      const price = priceSeriesRef.current?.coordinateToPrice(param.point.y);
      if (price != null && price > 0) onPriceClickRef.current?.(price);
    });

    return () => {
      container.removeEventListener('mousedown', onMouseDown, { capture: true });
      container.removeEventListener('touchstart', onTouchStart, { capture: true });
      container.removeEventListener('mousemove', onHover);
      container.removeEventListener('dblclick', onDoubleClick);
      container.removeEventListener('mouseleave', onLeave);
      container.removeEventListener('contextmenu', onRightClick);
      window.removeEventListener('mousemove', onPlaceMove);
      window.removeEventListener('keydown', onPlaceKey);
      placing = null;
      beginPlacingRef.current = null;
      endDrag();
      clearTemp();
      // A circle half drawn by clicks is finished, not left waiting for a click on a chart that is gone.
      if (sketch) sketch.clicked = true;
      endSketch();
      drawingSeriesRef.current.clear();
      measureRef.current.clear();
      profiledRef.current.clear();
      profileIndicatorRef.current.clear();
      renderDrawingsRef.current = () => {};
      renderPatternsRef.current = () => {};
      unregister?.();
      resize.disconnect();
      overlayRefs.current.clear();
      overlayOwnerRef.current.clear();
      lineRefs.current.clear();
      tradeSeriesRef.current.clear();
      tradeMarkersRef.current.clear();
      tradeIntervalRef.current = null;
      focusedTradeRef.current = null;
      // The new chart has no view of its own to preserve.
      previousSeriesRef.current = null;
      updateLatestButtonRef.current = () => {};
      priceSeriesRef.current = null;
      volumeRef.current = null;
      volumeAverageRef.current = null;
      chartRef.current = null;
      onChartRef.current?.(null);
      chart.remove();
    };
    // Built at the height it has then; later heights are applied below, so a
    // resize (e.g. fullscreen) keeps the view instead of rebuilding the chart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartType, themeVersion, sync]);

  useEffect(() => {
    chartRef.current?.applyOptions({ height });
  }, [height]);

  // Dong are whole (60,600) and index points have two decimals; crypto keeps
  // the library's default. A rebuilt chart needs it again.
  useEffect(() => {
    const series = priceSeriesRef.current;
    if (!series || !seriesKey) return;
    const currency = priceCurrency(seriesKey);
    if (currency === 'USD') return;
    series.applyOptions({
      priceFormat: currency === 'VND' ? { type: 'price', precision: 0, minMove: 1 } : { type: 'price', precision: 2, minMove: 0.01 },
    });
  }, [seriesKey, chartType, themeVersion]);

  // The buys and sells follow the transactions given, and a new theme's colours.
  useEffect(() => {
    tradeMarksRef.current = tradeMarks ?? [];
    paintTradeMarks();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tradeMarks, themeVersion, chartType]);

  // The dividend dates follow the chart's own events and the kinds the reader shows.
  useEffect(() => {
    eventsRef.current = { events, kinds: eventKinds };
    paintEvents();
  }, [events, eventKinds]);

  // A chart rebuilt for a new type or theme needs its labels again.
  useEffect(() => {
    chartRef.current?.applyOptions(chartTimeOptions(timeFormatter));
  }, [timeFormatter, chartType, themeVersion]);

  // The grid lines follow the reader's choice (applied in place, so the chart is not rebuilt).
  useEffect(() => {
    chartRef.current?.applyOptions({ grid: { vertLines: { visible: showGrid }, horzLines: { visible: showGrid } } });
  }, [showGrid, chartType, themeVersion]);

  // ---- feed the volume: its bars under the candles, and their moving average ----
  //
  // Only when the volume is embedded in the price chart and shown; in a pane of its own, or hidden, the price takes the room.
  const volumeShown = embeddedVolume(indicators, interval);
  const volumeAverageLength = volumeShown.average;
  const volumeBars = volumeShown.bars;
  // The Strong bar indicator, if the chart has one shown: the bars that pass it are painted in its colours (see `lib/strong-bar.ts`).
  const strongRule = indicators.find((i) => i.kind === 'strongBar' && !i.hidden && shownAt(i.visible, interval));
  const strongKey = strongRule ? JSON.stringify([strongRule.params, strongRule.style]) : '';
  const strongRuleRef = useRef(strongRule);
  strongRuleRef.current = strongRule;
  /** The candles as the price series takes them, a strong bar carrying its own colours. */
  const candleData = (list: typeof candles): CandlestickData<Time>[] => {
    const rule = strongRuleRef.current;
    const strong = rule ? strongBars(list, strongBarParams(rule.params)) : null;
    return list.map((c, i) => {
      const point: CandlestickData<Time> = { time: toChartTime(c.time), open: c.open, high: c.high, low: c.low, close: c.close };
      if (!strong?.[i]) return point;
      const color = c.close >= c.open ? (rule?.style?.upColor ?? STRONG_BAR_COLORS.up) : (rule?.style?.downColor ?? STRONG_BAR_COLORS.down);
      return { ...point, color, borderColor: color, wickColor: color };
    });
  };

  useEffect(() => {
    const volume = volumeRef.current;
    const average = volumeAverageRef.current;
    const chart = chartRef.current;
    if (!volume || !average || !chart) return;
    chart.priceScale('right').applyOptions({ scaleMargins: { top: 0.1, bottom: volumeBars ? 0.26 : 0.08 } });
    if (!volumeBars || candles.length === 0) {
      volume.setData([]);
      average.setData([]);
      return;
    }
    const colors = readThemeColors(containerRef.current ?? undefined);
    const strongOf = strongRuleRef.current ? strongBarColors(candles, strongRuleRef.current) : [];
    volume.setData(
      candles.map((c, i) => ({
        time: toChartTime(c.time),
        value: c.volume,
        // Tint each bar by whether the candle closed up, at 45% so volume never
        // competes visually with price; a strong bar's volume is in its strong colour, in full.
        color: strongOf[i] ?? (c.close >= c.open ? `${colors.up}73` : `${colors.down}73`),
      })),
    );
    average.setData(volumeAverageLength === null ? [] : alignToCandles(candles, sma(candles.map((c) => c.volume), volumeAverageLength)));
  }, [candles, volumeBars, volumeAverageLength, chartType, themeVersion, sync, strongKey]);

  // ---- feed price ----
  useEffect(() => {
    const series = priceSeriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart || candles.length === 0) return;

    // On a new timeframe, note which moment sat at the centre of the old view
    // and how many bars were showing, so the new view can be centred on it.
    const previous = previousSeriesRef.current;
    let recenter: { time: number; halfBars: number } | null = null;
    if (previous && previous.interval !== interval && previous.candles.length > 0) {
      const range = chart.timeScale().getVisibleLogicalRange();
      if (range) {
        const centre = Math.round((range.from + range.to) / 2);
        const index = Math.min(Math.max(centre, 0), previous.candles.length - 1);
        recenter = { time: previous.candles[index]!.time, halfBars: (range.to - range.from) / 2 };
      }
    }
    const newSeries = previous !== null && previous.seriesKey !== seriesKey;
    // Whether to (re)anchor the view at the latest bar: on first data and on
    // a new market; or to follow it, when it was in view and new bars came.
    const firstData = previous === null || newSeries;
    const range = chart.timeScale().getVisibleLogicalRange();
    const previousLast = (previous?.candles.length ?? 0) - 1;
    const following =
      !firstData && !recenter && range !== null && range.to >= previousLast;
    const moved =
      previous && !newSeries && !recenter
        ? barsMoved(previous.candles.length, previous.candles.at(-1)?.time ?? -Infinity, candles.map((c) => c.time))
        : { added: 0, dropped: 0 };
    // Following the latest bar moves the view by the bars it gained net of those lost off the front; with the window full
    // that is none, and the view is still set, since the chart would otherwise shift it on its own.
    const newBars = moved.added - moved.dropped;
    previousSeriesRef.current = { interval, candles, seriesKey };
    paintEvents();
    paintTradeMarks();
    candleCountRef.current = candles.length;
    lastPriceRef.current = candles[candles.length - 1]?.close ?? null;

    if (chartType === 'candlestick' || chartType === 'bar') {
      // Candlestick and bar series take the same OHLC points.
      const data = candleData(candles);
      const future = futureTimes(candles[candles.length - 1]!.time, intervalToMs(interval));
      (series as ISeriesApi<'Candlestick'>).setData([...data, ...future]);
    } else {
      // Line and area both plot the close.
      const data: LineData<Time>[] = candles.map((c) => ({
        time: toChartTime(c.time),
        value: c.close,
      }));
      const future = futureTimes(candles[candles.length - 1]!.time, intervalToMs(interval));
      (series as ISeriesApi<'Line'>).setData([...data, ...future]);
    }

    if (newSeries) chart.priceScale('right').applyOptions({ autoScale: true });

    const lastIndex = candles.length - 1;
    if (firstData) {
      // Start at "now": the latest bar, a small gap after it, as many bars as
      // the chart would show by default.
      const width = initialBars ?? (range ? range.to - range.from : 120);
      if (focus) {
        const at = nearestIndex(candles, focus.time);
        chart.timeScale().setVisibleLogicalRange({ from: at - focus.halfBars, to: at + focus.halfBars });
      } else {
        chart.timeScale().setVisibleLogicalRange({
          from: lastIndex + RIGHT_GAP_BARS - width,
          to: lastIndex + RIGHT_GAP_BARS,
        });
      }
    } else if (range && (following || moved.dropped > 0)) {
      // Keep following the latest bar as new ones form; otherwise, with the oldest bars dropping off, keep the same bars in view.
      const shift = following ? newBars : -moved.dropped;
      chart.timeScale().setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
    }

    if (recenter) {
      // "Try to": a moment older than the new series' first bar centres on the
      // nearest bar there is.
      const index = nearestIndex(candles, recenter.time);
      chart.timeScale().setVisibleLogicalRange({
        from: index - recenter.halfBars,
        to: index + recenter.halfBars,
      });
    }
    updateLatestButtonRef.current();
  }, [candles, chartType, themeVersion, interval, seriesKey]);

  // A change to the Strong bar (added, adjusted, hidden, removed) repaints the candles without moving the view.
  useEffect(() => {
    const series = priceSeriesRef.current;
    if (!series || candles.length === 0 || (chartType !== 'candlestick' && chartType !== 'bar')) return;
    const future = futureTimes(candles[candles.length - 1]!.time, intervalToMs(interval));
    (series as ISeriesApi<'Candlestick'>).setData([...candleData(candles), ...future]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strongKey]);

  // ---- overlay indicators on the price pane ----
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || ohlcv.length === 0) return;

    const closes = ohlcv.map((c) => c.close);
    const colors = readThemeColors(containerRef.current ?? undefined);
    const wanted = new Map<
      string,
      {
        data: (LineData<Time> | WhitespaceData<Time>)[];
        color: string;
        level?: LevelOverlay;
        /** The thickness and the line style of the series, where the reader's style or the indicator sets them. */
        width?: 1 | 2 | 3 | 4;
        dash?: 0 | 1 | 2;
        /** The indicator the series belongs to, for emphasis and for hover. */
        owner?: string;
        /** The cloud to fill, for the span the primitive is attached to. */
        cloud?: { segments: CloudSegment[]; style: CloudStyle };
      }
    >();

    // Panes (RSI, MACD and the like) are rendered separately below the chart.
    // A level not yet violated runs on through the empty bars after the last one, so it reaches the price scale.
    const levelData = (overlay: LevelOverlay): (LineData<Time> | WhitespaceData<Time>)[] => {
      const data = alignToCandles(ohlcv, overlay.values);
      const last = ohlcv[ohlcv.length - 1];
      const price = overlay.values[ohlcv.length - 1];
      if (!overlay.extend || !last || price == null) return data;
      const step = intervalToMs(interval);
      const ahead = Array.from({ length: FUTURE_BARS }, (_, k) => ({ time: toChartTime(last.time + (k + 1) * step), value: price }));
      return [...data, ...ahead];
    };
    const overlays = indicators.filter((i) => isOverlay(i.kind));
    overlays.forEach((indicator, index) => {
      // Colour by position among all overlays, hidden ones included, so
      // toggling one off does not repaint the others.
      const look = lineOptions(indicator.style, overlayDefaultColor(indicator.kind, index));
      const color = look.color;
      if (indicator.hidden || !shownAt(indicator.visible, interval)) return;
      const { params } = indicator;

      // No `title`: the library draws a series' title as a label beside its last value on the price scale, and an
      // indicator's name there sits on top of the very candles it is meant to be read against. The app names its
      // indicators in the row of pills above the chart instead, which is where a reader looks for them.
      const pushLine = (key: string, values: (number | null)[]) => {
        wanted.set(key, { data: alignToCandles(ohlcv, values), color, width: look.lineWidth, dash: look.lineStyle, owner: indicator.id });
      };

      switch (indicator.kind) {
        case 'sma':
          pushLine(indicator.id, sma(closes, params.period!));
          break;
        case 'ema':
          pushLine(indicator.id, ema(closes, params.period!));
          break;
        case 'wma':
          pushLine(indicator.id, wma(closes, params.period!));
          break;
        case 'vwap':
          // Restarted each session (a UTC day, which is a Vietnamese stock's session too), and drawn on intraday bars only.
          if (vwapShownOn(intervalToMs(interval))) pushLine(indicator.id, vwap(ohlcv, utcDayAnchor));
          break;
        case 'rvwap':
          pushLine(indicator.id, rollingVwap(ohlcv, params.period!));
          break;
        case 'donchian': {
          const channel = donchianChannel(ohlcv, params.period!);
          pushLine(`${indicator.id}-u`, channel.upper);
          pushLine(`${indicator.id}-m`, channel.middle);
          pushLine(`${indicator.id}-l`, channel.lower);
          break;
        }
        case 'bollinger': {
          const bands = bollingerBands(closes, params.period!, params.stdDev!);
          pushLine(`${indicator.id}-u`, bands.upper);
          pushLine(`${indicator.id}-m`, bands.middle);
          pushLine(`${indicator.id}-l`, bands.lower);
          break;
        }
        case 'atrStop':
          pushLine(indicator.id, atrStop(ohlcv, params.period!, params.multiplier!));
          break;
        case 'ichimoku': {
          // Five lines on one axis that runs past the last bar (the spans are drawn ahead), and the cloud between the spans.
          const drawing = ichimokuDrawing(ohlcv, params);
          const onAxis = (values: ReadonlyArray<number | null>): (LineData<Time> | WhitespaceData<Time>)[] =>
            values.map((value, at) => {
              const time = drawing.times[at] as UTCTimestamp;
              return value == null ? { time } : { time, value };
            });
          // The bars' own part of the axis for the lines that stop at the last bar.
          const ownLine = (values: ReadonlyArray<number | null>) => onAxis(values.slice(0, ohlcv.length));
          const ichimoku = ichimokuColors(colors);
          wanted.set(`${indicator.id}-t`, { data: ownLine(drawing.tenkan), color: ichimoku.tenkan, width: 1, owner: indicator.id });
          wanted.set(`${indicator.id}-k`, { data: ownLine(drawing.kijun), color: ichimoku.kijun, width: 1, owner: indicator.id });
          wanted.set(`${indicator.id}-c`, { data: ownLine(drawing.chikou), color: ichimoku.chikou, width: 1, owner: indicator.id });
          wanted.set(`${indicator.id}-b`, { data: onAxis(drawing.senkouB), color: ichimoku.spanB, width: 1, owner: indicator.id });
          wanted.set(`${indicator.id}-a`, {
            data: onAxis(drawing.senkouA),
            color: ichimoku.spanA,
            width: 1,
            owner: indicator.id,
            cloud: { segments: drawing.cloud, style: { bullish: ichimoku.spanA, bearish: ichimoku.spanB, alpha: 0.16 } },
          });
          break;
        }
        case 'levels':
          // What the level rules detect, as they saw it bar by bar, and the swings it is made of.
          for (const overlay of keyLevelOverlays(ohlcv, params, indicator.id)) {
            wanted.set(overlay.key, { data: levelData(overlay), color, level: overlay });
          }
          break;
        default:
          break;
      }
    });

    // Remove overlays no longer requested.
    for (const [key, series] of overlayRefs.current) {
      if (!wanted.has(key)) {
        chart.removeSeries(series);
        overlayRefs.current.delete(key);
        overlayOwnerRef.current.delete(key);
        levelMarkerRefs.current.delete(key);
        cloudRefs.current.delete(key);
      }
    }

    // The line's thickness, two steps thicker while its indicator is the one being pointed at (see `highlightedIndicatorId`).
    const emphasised = (config: { width?: 1 | 2 | 3 | 4; owner?: string }): 1 | 2 | 3 | 4 =>
      Math.min(4, (config.width ?? DEFAULT_LINE_WIDTH) + (config.owner && config.owner === highlightRef.current ? 2 : 0)) as 1 | 2 | 3 | 4;
    for (const [key, config] of wanted) {
      let series = overlayRefs.current.get(key);
      if (!series) {
        series = chart.addSeries(
          LineSeries,
          config.level
            ? levelSeriesOptions(config.level)
            : { color: config.color, lineWidth: emphasised(config), lineStyle: config.dash ?? 0, priceLineVisible: false, lastValueVisible: false },
        );
        overlayRefs.current.set(key, series);
      } else {
        series.applyOptions(config.level ? levelSeriesOptions(config.level) : { color: config.color, lineWidth: emphasised(config), lineStyle: config.dash ?? 0 });
      }
      if (config.owner) overlayOwnerRef.current.set(key, { owner: config.owner, width: config.width ?? DEFAULT_LINE_WIDTH });
      series.setData(config.data);
      if (config.cloud) {
        let cloud = cloudRefs.current.get(key);
        if (!cloud) {
          cloud = ichimokuCloudPrimitive();
          series.attachPrimitive(cloud);
          cloudRefs.current.set(key, cloud);
        }
        cloud.setCloud(config.cloud.segments, config.cloud.style);
      }
      if (config.level) syncLevelMarkers(levelMarkerRefs.current, key, series, config.level, (index) => toChartTime(ohlcv[index]!.time));
    }
  }, [indicators, ohlcv, themeVersion, interval, chartType, t]);

  // ---- volume profiles: the visible range, and one a day, week or month ----
  //
  // Each is a primitive on the price pane that makes its layouts afresh at every repaint, from the chart's own scales, so a pan, a
  // zoom or a resize moves the histograms with it. A profile is of the bars alone: nothing is kept but the primitive.
  useEffect(() => {
    const chart = chartRef.current;
    const series = priceSeriesRef.current;
    const pane = chart?.panes()[0];
    if (!chart || !series || !pane) return;
    const held = profileIndicatorRef.current;
    const wanted = indicators.filter(
      (indicator): indicator is IndicatorInstance & { kind: ProfileKind } =>
        !indicator.hidden && isProfileKind(indicator.kind) && shownAt(indicator.visible, interval),
    );
    // Made again each time: the settings are in the closure, and a profile is cheap to attach.
    for (const [id, primitive] of held) {
      pane.detachPrimitive(primitive);
      held.delete(id);
    }
    const barMs = intervalToMs(interval);
    const toX = (time: number) => chart.timeScale().timeToCoordinate(toChartTime(time));
    for (const indicator of wanted) {
      const rows = indicator.params.rows!;
      const valueArea = indicator.params.valueArea!;
      const layouts = (): ProfileLayout[] => {
        const ohlcv = ohlcvRef.current;
        const range = chart.timeScale().getVisibleLogicalRange();
        const count = ohlcv.length;
        if (!range || count === 0) return [];
        const priceToY = (price: number) => series.priceToCoordinate(price);
        const first = Math.max(0, Math.ceil(range.from));
        const last = Math.min(count - 1, Math.floor(range.to));
        if (indicator.kind === 'vrvp') {
          if (last < first) return [];
          const profile = volumeProfile(ohlcv.slice(first, last + 1), rows, valueArea);
          const width = chart.timeScale().width();
          const placed = profile ? layoutProfile(profile, vrvpBox(indicator.params.side ?? 0, width, indicator.params.width! / 100), priceToY) : null;
          return placed ? [placed] : [];
        }
        const period: SessionPeriod = indicator.kind === 'dailyVp' ? 'daily' : indicator.kind === 'weeklyVp' ? 'weekly' : 'monthly';
        if (!sessionProfileShown(period, barMs)) return [];
        const times = ohlcv.map((bar) => bar.time);
        const spans = sessionSpans(times, period, sessionShiftMs(times[0]!, barMs));
        const out: ProfileLayout[] = [];
        const spacing = chart.timeScale().options().barSpacing;
        for (const span of spans) {
          // Only the sessions in view.
          if (span.to < first || span.from > last) continue;
          const left = toX(ohlcv[span.from]!.time);
          if (left === null) continue;
          const right = left + (span.to - span.from + 1) * spacing;
          const profile = volumeProfile(ohlcv.slice(span.from, span.to + 1), rows, valueArea);
          const placed = profile ? layoutProfile(profile, { anchorX: left, direction: 1, maxWidth: (right - left) * 0.9, lineFrom: left, lineTo: right }, priceToY) : null;
          if (placed) out.push(placed);
        }
        return out;
      };
      const primitive = profilePrimitive({
        layouts,
        // The bands at the opacity the reader chose; stronger while its button is under the pointer.
        ink: () => profileInk(containerRef.current ?? undefined, indicator.params.opacity, highlightRef.current === indicator.id, {
          bands: indicator.params.showBands,
          poc: indicator.params.showPoc,
          valueArea: indicator.params.showValueArea,
        }),
      });
      pane.attachPrimitive(primitive);
      held.set(indicator.id, primitive);
    }
  }, [indicators, themeVersion, interval, chartType]);

  // New bars, or a tick on the last one: the profiles are painted again from them.
  useEffect(() => {
    for (const primitive of profileIndicatorRef.current.values()) primitive.refresh();
  }, [ohlcv]);

  // The indicator whose button is under the pointer is drawn thicker on the chart: its lines two steps up, its profile stronger.
  useEffect(() => {
    for (const [key, series] of overlayRefs.current) {
      const own = overlayOwnerRef.current.get(key);
      if (!own) continue;
      series.applyOptions({ lineWidth: Math.min(4, own.width + (own.owner === highlightedIndicatorId ? 2 : 0)) as 1 | 2 | 3 | 4 });
    }
    for (const primitive of profileIndicatorRef.current.values()) primitive.refresh();
  }, [highlightedIndicatorId]);

  // ---- closed trades: a thin line from entry to exit, labelled with its P&L ----
  //
  // Each end is snapped to the open time of the bar it falls in, so the lines
  // add no new points to the time axis and never skew the bar spacing. The
  // snapping only needs redoing when the bars themselves change, not on
  // every tick that moves the last one.
  const barsKey = `${candles.length}:${candles[0]?.time ?? 0}:${interval}`;
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const drawn = tradeSeriesRef.current;
    const markers = tradeMarkersRef.current;
    const wanted = new Map((trades ?? []).map((trade) => [trade.id, trade]));

    // A new timeframe draws every trade afresh. Reusing a line and its label
    // across timeframes left the labels at stale positions (pushed up and
    // clipped at the top of the pane), even after switching back; a first
    // draw has always placed them right.
    const newTimeframe = tradeIntervalRef.current !== interval;
    const paths = tradePathsRef.current;
    if (newTimeframe) {
      tradeIntervalRef.current = interval;
      for (const series of drawn.values()) chart.removeSeries(series);
      drawn.clear();
      markers.clear();
      paths.clear();
    }

    for (const [id, series] of drawn) {
      if (!wanted.has(id)) {
        chart.removeSeries(series);
        drawn.delete(id);
        markers.delete(id);
      }
    }
    for (const id of paths.keys()) if (!wanted.has(id)) paths.delete(id);
    if (candles.length === 0) return;

    const colors = readThemeColors(containerRef.current ?? undefined);
    const barOf = (time: number) => {
      const index = nearestIndex(candles, time);
      const bar = candles[index]!;
      // nearestIndex rounds; a time belongs to the bar that opened before it.
      return bar.time > time && index > 0 ? candles[index - 1]!.time : bar.time;
    };

    const paint = () => {
      for (const trade of wanted.values()) {
        // Outside the loaded bars, a trade cannot be placed. Its line and label
        // are cleared, not left where the previous bars had them: after a
        // timeframe change those points sit at times the new bars do not have,
        // adding stray times to the axis and floating the labels out of place.
        if (trade.exitTime < candles[0]!.time) {
          drawn.get(trade.id)?.setData([]);
          markers.get(trade.id)?.setMarkers([]);
          paths.delete(trade.id);
          continue;
        }
        const selected = trade.id === selectedTradeId;
        const color = trade.pnl >= 0 ? colors.up : colors.down;
        let series = drawn.get(trade.id);
        if (!series) {
          series = chart.addSeries(LineSeries, {
            priceLineVisible: false,
            lastValueVisible: false,
            crosshairMarkerVisible: false,
            // The trade's own prices must not stretch the price scale.
            autoscaleInfoProvider: () => null,
          });
          drawn.set(trade.id, series);
          markers.set(trade.id, createSeriesMarkers(series, []));
        }
        series.applyOptions({ color, lineWidth: selected ? 2 : 1, lineStyle: selected ? 0 : 1 });

        const start = barOf(trade.entryTime);
        const end = barOf(trade.exitTime);
        paths.set(trade.id, { start, end, entry: start === end ? trade.exitPrice : trade.entryPrice, exit: trade.exitPrice });
        series.setData(
          start === end
            ? [{ time: toChartTime(end), value: trade.exitPrice }]
            : [
                { time: toChartTime(start), value: trade.entryPrice },
                { time: toChartTime(end), value: trade.exitPrice },
              ],
        );
        const sign = trade.pnl > 0 ? '+' : trade.pnl < 0 ? '−' : '';
        markers.get(trade.id)!.setMarkers([
          {
            time: toChartTime(end),
            position: 'atPriceMiddle',
            price: trade.exitPrice,
            shape: 'circle',
            color,
            size: selected ? 1 : 0.5,
            text: `${sign}${formatPrice(Math.abs(trade.pnl), priceCurrency(seriesKey ?? ''))}${
              trade.quantity && trade.entryPrice * trade.quantity > 0
                ? ` (${sign}${Math.abs((trade.pnl / (trade.entryPrice * trade.quantity)) * 100).toFixed(2)}%)`
                : ''
            }`,
          },
        ]);
      }
    };
    paint();

    // Right after a timeframe change the chart has yet to lay out the new bars,
    // and labels placed now can land against the old layout (pushed up and
    // clipped at the top) until something draws them again, which a finished
    // replay never does. So they are drawn once more after it has rendered.
    if (!newTimeframe) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(paint);
    });
    return () => cancelAnimationFrame(frame);
    // barsKey stands in for candles: the lines only move when the bars do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trades, selectedTradeId, barsKey, chartType, themeVersion]);

  // ---- the picked trade's original stop loss and take profit: dashed, from its entry bar to its exit bar ----
  useEffect(() => {
    const chart = chartRef.current;
    const old = tradeLevelsRef.current;
    if (old) {
      // A rebuilt chart took its series with it.
      if (old.chart === chart) for (const series of old.series) chart.removeSeries(series);
      tradeLevelsRef.current = null;
    }
    const trade = selectedTradeId ? trades?.find((t) => t.id === selectedTradeId) : undefined;
    if (!chart || !trade || candles.length === 0 || trade.exitTime < candles[0]!.time) return;
    const levels = [
      { price: trade.stopLoss, label: 'SL', tone: 'down' as const },
      { price: trade.takeProfit, label: 'TP', tone: 'up' as const },
    ].filter((level): level is { price: number; label: string; tone: 'up' | 'down' } => typeof level.price === 'number' && level.price > 0);
    if (levels.length === 0) return;
    const colors = readThemeColors(containerRef.current ?? undefined);
    // Each end on the bar it falls in, as the trade's own line is.
    const barIndex = (time: number) => {
      const index = nearestIndex(candles, time);
      return candles[index]!.time > time && index > 0 ? index - 1 : index;
    };
    const fromIndex = barIndex(trade.entryTime);
    // A trade opened and closed in one bar still gets a segment to see: to the next bar.
    const toIndex = Math.max(barIndex(trade.exitTime), Math.min(candles.length - 1, fromIndex + 1));
    const from = candles[fromIndex]!.time;
    const to = candles[toIndex]!.time;
    const currency = priceCurrency(seriesKey ?? '');
    const series = levels.map((level) => {
      const line = chart.addSeries(LineSeries, {
        color: colors[level.tone],
        lineWidth: 1,
        lineStyle: 2,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        autoscaleInfoProvider: () => null,
      });
      line.setData(
        from === to
          ? [{ time: toChartTime(from), value: level.price }]
          : [
              { time: toChartTime(from), value: level.price },
              { time: toChartTime(to), value: level.price },
            ],
      );
      createSeriesMarkers(line, [
        {
          time: toChartTime(from),
          position: 'atPriceMiddle',
          price: level.price,
          shape: 'square',
          size: 0.3,
          color: colors[level.tone],
          text: `${level.label} ${formatPrice(level.price, currency)}`,
        },
      ]);
      return line;
    });
    tradeLevelsRef.current = { chart, series };
    // barsKey stands in for candles: the segments only move when the bars do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trades, selectedTradeId, barsKey, chartType, themeVersion, seriesKey]);

  // ---- open entries: an arrow on the bar each position was opened on ----
  useEffect(() => {
    const series = priceSeriesRef.current;
    if (!series) return;
    let holder = entryMarkersRef.current;
    if (!holder || holder.series !== series) {
      holder = { series, plugin: createSeriesMarkers(series, []) };
      entryMarkersRef.current = holder;
    }
    if (candles.length === 0 || !entries || entries.length === 0) {
      holder.plugin.setMarkers([]);
      return;
    }
    const colors = readThemeColors(containerRef.current ?? undefined);
    const first = candles[0]!.time;
    const barOf = (time: number) => {
      const index = nearestIndex(candles, time);
      const bar = candles[index]!;
      return bar.time > time && index > 0 ? candles[index - 1]!.time : bar.time;
    };
    holder.plugin.setMarkers(
      entries
        .filter((entry) => entry.time >= first)
        .map((entry) => ({
          time: toChartTime(barOf(entry.time)),
          position: entry.side === 'long' ? ('belowBar' as const) : ('aboveBar' as const),
          shape: entry.side === 'long' ? ('arrowUp' as const) : ('arrowDown' as const),
          color: entry.side === 'long' ? colors.primary : colors.down,
          text: entry.label,
        }))
        // The plugin wants them in time order.
        .sort((a, b) => Number(a.time) - Number(b.time)),
    );
    // barsKey stands in for candles: markers only move when the bars do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, barsKey, chartType, themeVersion]);

  // ---- trade ideas: small text under each entry point, right-aligned to it ----
  const ideaNotesRef = useRef<{ series: unknown; handle: IdeaNotesHandle } | null>(null);
  useEffect(() => {
    const series = priceSeriesRef.current;
    if (!series) return;
    let holder = ideaNotesRef.current;
    if (!holder || holder.series !== series) {
      holder = { series, handle: ideaNotesPrimitive() };
      series.attachPrimitive(holder.handle);
      ideaNotesRef.current = holder;
    }
    if (!showIdeas || candles.length === 0) {
      holder.handle.setNotes([], '#000');
      return;
    }
    const first = candles[0]!.time;
    const barOf = (time: number) => {
      const index = nearestIndex(candles, time);
      const bar = candles[index]!;
      return bar.time > time && index > 0 ? candles[index - 1]!.time : bar.time;
    };
    const points = [
      ...(entries ?? []).map((e) => ({ time: e.time, price: e.price, idea: e.idea })),
      ...(trades ?? []).map((t) => ({ time: t.entryTime, price: t.entryPrice, idea: t.idea })),
    ];
    const latest = toChartTime(candles[candles.length - 1]!.time);
    holder.handle.setNotes(
      [...pendingIdeas ?? []].map((o) => ({ time: latest, price: o.price, text: o.idea })).concat(
      points
        .filter((p) => p.idea && p.time >= first)
        .map((p) => ({ time: toChartTime(barOf(p.time)), price: p.price, text: p.idea! }))),
      readThemeColors(containerRef.current ?? undefined).foreground,
    );
    // barsKey stands in for candles: notes only move when the bars do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, trades, pendingIdeas, showIdeas, barsKey, chartType, themeVersion]);

  // ---- the focused day, marked on its bar ----
  const focusMarkerRef = useRef<{ series: unknown; plugin: ISeriesMarkersPluginApi<Time> } | null>(null);
  useEffect(() => {
    const series = priceSeriesRef.current;
    if (!series) return;
    let holder = focusMarkerRef.current;
    if (!holder || holder.series !== series) {
      holder = { series, plugin: createSeriesMarkers(series, []) };
      focusMarkerRef.current = holder;
    }
    if (!focus || candles.length === 0) {
      holder.plugin.setMarkers([]);
      return;
    }
    holder.plugin.setMarkers([
      { time: toChartTime(candles[nearestIndex(candles, focus.time)]!.time), position: 'aboveBar', shape: 'arrowDown', color: readThemeColors(containerRef.current ?? undefined).primary, text: '' },
    ]);
    // barsKey stands in for candles: the marker only moves when the bars do.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.time, barsKey, chartType, themeVersion]);

  // The bar under the crosshair, reported beside the chart: the indicator panes' headings read their values at it. Only a pointer on the
  // chart reports it; the panes' own crosshairs report theirs.
  const reportHoverRef = useRef(onHover);
  reportHoverRef.current = onHover;
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const onMove = (param: { time?: unknown; point?: unknown }) => {
      reportHoverRef.current?.(param.point && typeof param.time === 'number' ? param.time * 1000 : null);
    };
    chart.subscribeCrosshairMove(onMove);
    return () => {
      if (chartRef.current === chart) chart.unsubscribeCrosshairMove(onMove);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeVersion, chartType]);

  // ---- legend: the bar under the pointer ----
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !legend) return;
    const onMove = (param: { time?: unknown; point?: unknown }) => {
      setHoverTime(param.point && typeof param.time === 'number' ? param.time * 1000 : null);
    };
    chart.subscribeCrosshairMove(onMove);
    return () => {
      // The chart may be gone already (a new theme or chart type rebuilds it).
      if (chartRef.current === chart) chart.unsubscribeCrosshairMove(onMove);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeVersion, chartType, !!legend]);

  // Centre the chart on a trade or an open position when it is picked, once per pick.
  useEffect(() => {
    const chart = chartRef.current;
    const picked = selectedTradeId ?? selectedEntryId ?? null;
    if (!picked) {
      focusedTradeRef.current = null;
      return;
    }
    if (!chart || candles.length === 0 || focusedTradeRef.current === picked) return;
    const trade = trades?.find((t) => t.id === selectedTradeId);
    const entry = trade ? null : entries?.find((e) => e.id === selectedEntryId);
    // A pick from another market's list -- the symbol was switched since -- has nothing to centre on.
    if (!trade && !entry) return;
    // A trade runs entry to exit; a position is still open, so it runs entry to the last bar.
    const from = nearestIndex(candles, trade ? trade.entryTime : entry!.time);
    const to = trade ? nearestIndex(candles, trade.exitTime) : candles.length - 1;
    const range = chart.timeScale().getVisibleLogicalRange();
    const width = Math.max(range ? range.to - range.from : 80, to - from + 20);
    const middle = (from + to) / 2;
    chart.timeScale().setVisibleLogicalRange({ from: middle - width / 2, to: middle + width / 2 });
    focusedTradeRef.current = picked;
    // barsKey: once the trade's market has loaded, centring can happen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTradeId, selectedEntryId, trades, entries, barsKey]);

  // Drawings follow the saved list, and move with the bars they snap to.
  useEffect(() => {
    renderDrawingsRef.current(drawings ?? []);
    // barsKey: re-snap when the bars change, not on every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawings, barsKey, chartType, themeVersion, interval]);

  // Patterns follow the detected list, through the same key and triggers the drawings use.
  useEffect(() => {
    renderPatternsRef.current(patterns);
    // barsKey: re-map the bars a pattern's lines sit on when they change, not on every tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patterns, barsKey, chartType, themeVersion]);

  // ---- price lines: entries, stops, targets ----
  useEffect(() => {
    const series = priceSeriesRef.current;
    if (!series || !priceLines || priceLines.length === 0) return;

    const colors = readThemeColors(containerRef.current ?? undefined);
    const toneColor = {
      up: colors.up,
      down: colors.down,
      primary: colors.primary,
      muted: colors.text,
      danger: DANGER_COLOR,
      cost: COST_COLOR,
      warn: WARN_COLOR,
      alert: ALERT_COLOR,
    };
    const drawn = lineRefs.current;
    const lines: IPriceLine[] = priceLines.map((spec) => {
      const line = series.createPriceLine({
        price: spec.price,
        color: toneColor[spec.tone],
        lineWidth: spec.emphasized || spec.tone === 'danger' ? 2 : 1,
        lineStyle: LINE_STYLES[spec.style ?? 'solid'],
        axisLabelVisible: true,
        // A tagged line's label is the tag's, below.
        title: spec.tag ? '' : lineLabel(spec, spec.price, seriesKey ?? ''),
      });
      drawn.set(spec.id, { line, spec });
      return line;
    });

    // The tags of the lines that have one, at the right edge of the pane.
    const tagged = priceTagPrimitive();
    series.attachPrimitive(tagged);
    tagsRef.current = tagged;

    return () => {
      drawn.clear();
      tagsRef.current = null;
      // If the chart was rebuilt, its old series went with it.
      if (priceSeriesRef.current !== series) return;
      series.detachPrimitive(tagged);
      for (const line of lines) series.removePriceLine(line);
    };
  }, [priceLines, chartType, themeVersion]);

  // The tags' text and colour: the line's own, or live ones that follow the price without redrawing the lines.
  useEffect(() => {
    if (!priceLines || !tagsRef.current) return;
    const colors = readThemeColors(containerRef.current ?? undefined);
    const background = { up: colors.up, down: colors.down, cost: COST_COLOR } as const;
    const tags = priceLines
      .filter((spec) => spec.tag)
      .map((spec) => {
        // The live tag when there is one; else a stop loss or take profit's own outcome; else the line's title.
        const live = tagLabels?.get(spec.id) ?? outcomeTag(spec, spec.price, seriesKey ?? '') ?? undefined;
        return {
          id: spec.id,
          price: spec.price,
          text: live?.text ?? spec.title,
          background: background[live?.tone ?? spec.tagTone ?? 'cost'],
          color: TAG_TEXT_COLOR,
        };
      });
    // The total floating P&L, above the right end of the current price line, left of the lines' tags so it never covers one (not clickable: it has no id).
    const last = candles.at(-1)?.close;
    const shown =
      priceTag && last !== undefined
        ? [...tags, { price: last, text: priceTag.text, background: background[priceTag.tone], color: TAG_TEXT_COLOR, inset: true }]
        : tags;
    tagListRef.current = tags;
    tagsRef.current.setTags(shown);
  }, [priceLines, tagLabels, chartType, themeVersion, priceTag, candles]);

  // Live labels, e.g. an open position's P&L, without redrawing the lines.
  // After the effect above, so lines it has just rebuilt get them too.
  useEffect(() => {
    if (!titleOverrides) return;
    for (const [id, title] of titleOverrides) lineRefs.current.get(id)?.line.applyOptions({ title });
  }, [titleOverrides, priceLines, chartType, themeVersion]);

  return (
    <div className="relative w-full [container-type:size]" style={{ height }}>
      {/* Behind the chart: its background is transparent, so the watermark shows through the candles' gaps. Sized to the chart's own box. */}
      {watermark && (
        <div className="pointer-events-none absolute inset-0 flex select-none flex-col items-center justify-center overflow-hidden px-[5%] text-center text-text opacity-[0.08]" aria-hidden="true">
          <span className="font-semibold leading-none" style={{ fontSize: 'min(9cqw, 22cqh)' }}>
            {watermark.ticker}
          </span>
          {watermark.name && (
            <span className="mt-[0.5em] font-medium leading-tight" style={{ fontSize: 'min(3.4cqw, 8.5cqh)' }}>
              {watermark.name}
            </span>
          )}
          {watermark.timeframe && (
            <span className="mt-[0.4em] font-medium leading-tight" style={{ fontSize: 'min(3.4cqw, 8.5cqh)' }}>
              {watermark.timeframe}
            </span>
          )}
        </div>
      )}
      <div ref={containerRef} className="w-full" style={{ height }} />
      {eventTip && (
        <div
          role="tooltip"
          className="pointer-events-none absolute z-20 max-w-[260px] -translate-x-1/2 -translate-y-full rounded-inner border border-border-subtle bg-surface px-2.5 py-2 text-[12px] shadow-xl"
          style={{ left: eventTip.x, top: eventTip.y - 12 }}
        >
          {eventTip.events.map((event) => (
            <div key={`${event.kind}-${event.date}`} className="flex flex-col">
              <span className="font-medium">
                {t(`eventKind.${event.kind}`)} · {new Date(`${event.date}T00:00:00Z`).toLocaleDateString(locale === 'vi' ? 'vi-VN' : 'en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' })}
              </span>
              {event.description && <span className="text-text-muted">{event.description}</span>}
            </div>
          ))}
        </div>
      )}
      {legend && (
        <Legend
          legend={legend}
          candles={candles}
          hoverTime={hoverTime}
          focusTime={focus?.time}
          seriesKey={seriesKey}
          onSearch={onSymbolSearch}
        />
      )}
      {showLatest && (
        <button
          type="button"
          onClick={() => {
            const scale = chartRef.current?.timeScale();
            const range = scale?.getVisibleLogicalRange();
            if (!scale || !range) return;
            const last = candleCountRef.current - 1;
            scale.setVisibleLogicalRange({
              from: last + RIGHT_GAP_BARS - (range.to - range.from),
              to: last + RIGHT_GAP_BARS,
            });
          }}
          aria-label={t('scrollToLatest')}
          title={t('scrollToLatest')}
          style={{ right: corner.right + 6, bottom: corner.bottom + 6 }}
          className="absolute z-10 rounded-md border border-border-subtle bg-surface/90 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-text-muted shadow-sm transition-colors hover:border-border-strong hover:text-text"
        >
          &gt;&gt;
        </button>
      )}
    </div>
  );
}

/** The scale VN-Index's volume bars are drawn on, apart from its price. */
const VNINDEX_VOLUME_SCALE = 'vnindex-volume';

/** The series an indicator pane draws, keyed by role. */
type PaneSeries = Partial<Record<'main' | 'second' | 'third' | 'histogram', ISeriesApi<'Line'> | ISeriesApi<'Histogram'>>> & { candle?: ISeriesApi<'Candlestick'> };

/**
 * A separate pane below the price chart for an indicator with its own scale:
 * RSI, MACD, Stochastic, ATR or OBV.
 *
 * The chart is built once per kind and theme, and new candles or parameters
 * only replace the series data. Rebuilding it on every candle would throw away
 * the user's own price-axis scaling on each live tick.
 */
export function OscillatorPane({
  candles,
  indexCandles,
  sectorRanks,
  indicator,
  height = 130,
  sync,
  seriesKey,
  timeFormatter,
  initialBars,
  focus,
  onChart,
  onOpen,
  onHover,
  drawings,
  drawingTool,
  interval = '1d',
  drawingTemplates,
  onDrawingsChange,
  frozenIds,
  onToolDone,
  onDrawingOpen,
  editable = false,
  onNoteEdit,
  onDrawingMenu,
  placing,
  onPlacingEnd,
  showGrid = true,
  strongBar,
}: {
  candles: Candle[];
  /** The Strong bar indicator on the chart, if one is shown: a volume pane paints the volume of its strong bars in its colours. */
  strongBar?: IndicatorInstance | null;
  /** Whether the grid lines show. Shown unless it is given false. */
  showGrid?: boolean;
  /** VN-Index's candles on the same interval, for the VN-Index relative-strength pane; null until they load. */
  indexCandles?: Candle[] | null;
  /** The stock's sector ranks, for the sector rank pane (daily charts only); null until they load. */
  sectorRanks?: SectorRankPoint[] | null;
  indicator: IndicatorInstance;
  height?: number;
  sync?: ChartSyncGroup;
  /** As on the price chart: a new market resets a hand-stretched scale. */
  seriesKey?: string;
  timeFormatter?: (timeMs: number) => string;
  /** As on the price chart: the bars first shown, so a synced pane does not reset them. */
  initialBars?: number;
  /** As on the price chart: the moment first shown, centred. */
  focus?: ChartFocus;
  /** As on the price chart: the chart the library made, or null when it is taken down. */
  onChart?: (chart: IChartApi | null) => void;
  /** Double-clicked: the indicator's settings are to be opened. */
  onOpen?: (id: string) => void;
  /** The bar under the crosshair (ms), or null when it is off the pane: the heading's value follows it. */
  onHover?: (timeMs: number | null) => void;
  /** Every drawing of the chart: the ones on this pane are drawn and can be changed here. */
  drawings?: readonly Drawing[];
  /** The tool picked, when the pane takes it (see PANE_DRAWING_KINDS); null otherwise. */
  drawingTool?: DrawingKind | null;
  /** The chart's timeframe, which decides which drawings are shown. */
  interval?: Interval;
  /** The looks a new drawing of each kind starts with, as the price pane's. */
  drawingTemplates?: Partial<Record<DrawingKind, DrawingStyle>>;
  /** The whole drawing list, with this pane's drawing changed or added. */
  onDrawingsChange?: (drawings: Drawing[]) => void;
  /** Drawings that cannot be touched: not grabbed, opened or given a menu. */
  frozenIds?: ReadonlySet<string>;
  onToolDone?: () => void;
  /** A drawing on this pane double-clicked: its settings are to be opened. */
  onDrawingOpen?: (id: string) => void;
  /** As on the price chart: whether drawings can be edited here. */
  editable?: boolean;
  onNoteEdit?: (request: NoteEditRequest) => void;
  onDrawingMenu?: (drawing: Drawing, at: { x: number; y: number }) => void;
  /** A copy of a drawing of this pane held by the pointer until a click pins it. */
  placing?: { drawing: Drawing; seq: number } | null;
  onPlacingEnd?: () => void;
}) {
  const t = useTranslations('Chart');
  const containerRef = useRef<HTMLDivElement>(null);
  // The drawing layer reads these as they are at each event, so it is made once per chart and not again for each change.
  const drawingsRef = useRef(drawings ?? []);
  drawingsRef.current = drawings ?? [];
  const toolRef = useRef(drawingTool ?? null);
  toolRef.current = drawingTool ?? null;
  const intervalRef = useRef(interval);
  intervalRef.current = interval;
  const candlesRef = useRef(candles);
  candlesRef.current = candles;
  const templatesRef = useRef(drawingTemplates);
  templatesRef.current = drawingTemplates;
  const onDrawingsChangeRef = useRef(onDrawingsChange);
  const frozenIdsRef = useRef(frozenIds);
  frozenIdsRef.current = frozenIds;
  onDrawingsChangeRef.current = onDrawingsChange;
  const onToolDoneRef = useRef(onToolDone);
  onToolDoneRef.current = onToolDone;
  const onDrawingOpenRef = useRef(onDrawingOpen);
  onDrawingOpenRef.current = onDrawingOpen;
  const editableRef = useRef(editable);
  editableRef.current = editable;
  const onNoteEditRef = useRef(onNoteEdit);
  onNoteEditRef.current = onNoteEdit;
  const onDrawingMenuRef = useRef(onDrawingMenu);
  onDrawingMenuRef.current = onDrawingMenu;
  const onPlacingEndRef = useRef(onPlacingEnd);
  onPlacingEndRef.current = onPlacingEnd;
  const paneLayerRef = useRef<PaneDrawingLayer | null>(null);
  // A copy of this pane's drawing, held by the pointer until a click pins it.
  const placingSeq = placing?.seq;
  useEffect(() => {
    if (placing && placing.drawing.pane === indicator.id) paneLayerRef.current?.beginPlacing(placing.drawing);
    // Only a new copy starts the holding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placingSeq]);
  const onChartRef = useRef(onChart);
  onChartRef.current = onChart;
  const reportCrosshairRef = useRef(onHover);
  reportCrosshairRef.current = onHover;
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const paneChartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<PaneSeries>({});
  const lastSeriesKeyRef = useRef(seriesKey);
  // A hidden line with a value on every candle, so the pane's window is measured from the same last bar as the price chart's (see `paneAnchorPoints`).
  const anchorRef = useRef<ISeriesApi<'Line'> | null>(null);
  const initialRangeSetRef = useRef(false);
  const [themeVersion, setThemeVersion] = useState(0);
  const syncUnregisterRef = useRef<(() => void) | null>(null);
  const { kind, params } = indicator;
  // Parameters as a stable dependency, so a re-render with equal values is free.
  const paramsKey = JSON.stringify(params);
  const strongBarKey = strongBar ? JSON.stringify([strongBar.params, strongBar.style]) : '';
  // The VN-Index pane's averages are worked out again when one changes its length or kind (SMA or EMA); their colours and thickness are not.
  const averagesKey = kind === 'vnindex' ? JSON.stringify(vnAverages(indicator.style).map((a) => [a.period, a.type])) : '';
  // The RSI's levels and zones, read by the pane's shading at every repaint and by the effect that draws the level lines.
  const rsiLookRef = useRef({ params, style: indicator.style });
  rsiLookRef.current = { params, style: indicator.style };
  const zonesRef = useRef<BandPrimitiveHandle | null>(null);
  const levelsKey = kind === 'rsi' ? JSON.stringify(rsiLevels(params, indicator.style)) : '';
  const zonesKey = kind === 'rsi' ? JSON.stringify(rsiZones(params, indicator.style)) : '';

  useEffect(() => {
    const observer = new MutationObserver(() => setThemeVersion((v) => v + 1));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  // ---- create the pane once per kind and theme ----
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const colors = readThemeColors(containerRef.current ?? undefined);
    const chart = createChart(container, {
      height,
      localization: VIETNAM_LOCALIZATION,
      layout: {
        background: { color: 'transparent' },
        textColor: colors.text,
        fontSize: 11,
        attributionLogo: false,
      },
      grid: { vertLines: { color: colors.grid }, horzLines: { color: colors.grid } },
      rightPriceScale: { borderColor: colors.border, minimumWidth: PRICE_SCALE_MIN_WIDTH },
      timeScale: {
        borderColor: colors.border,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: RIGHT_GAP_BARS,
        tickMarkFormatter: vietnamTickMark,
        // The price chart's time axis, at its foot, is the one every pane lines up with: a pane has none of its own.
        visible: false,
      },
      ...AXIS_INTERACTION,
    });

    paneChartRef.current = chart;
    onChartRef.current?.(chart);

    // Thin and solid, as every line indicator is until the reader changes it (the effect below applies what they chose).
    const line = (color: string, extra: Record<string, unknown> = {}) =>
      chart.addSeries(LineSeries, { color, lineWidth: DEFAULT_LINE_WIDTH, priceLineVisible: false, ...extra });

    // Conventional overbought/oversold guides for the bounded oscillators.
    const guides = (series: ISeriesApi<'Line'>, levels: number[]) => {
      for (const level of levels) {
        series.createPriceLine({
          price: level,
          color: colors.border,
          lineWidth: 1,
          lineStyle: 2,
          axisLabelVisible: true,
          title: '',
        });
      }
    };

    // Added first and hidden, on a price scale of its own: it holds the pane's last bar where the price chart's is, and draws nothing.
    anchorRef.current = chart.addSeries(LineSeries, {
      visible: false,
      priceScaleId: PANE_ANCHOR_SCALE,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    });

    switch (kind) {
      case 'rsi': {
        // Its level lines and its zones come from the settings (effects below), not from fixed guides.
        const main = line(colors.primary);
        seriesRef.current = { main };
        const zones = bandPrimitive({
          bands: () => rsiZones(rsiLookRef.current.params, rsiLookRef.current.style),
          priceToY: (price) => seriesRef.current.main?.priceToCoordinate(price) ?? null,
          alpha: RSI_ZONE_ALPHA,
        });
        chart.panes()[0]?.attachPrimitive(zones);
        zonesRef.current = zones;
        break;
      }
      case 'sectorRank':
      case 'relativeStrengthRank':
        // The rank of the stock within its sector (or among the whole market), 0 to 100: guides at 20 and 80, as the stochastic's.
        seriesRef.current = { main: line(colors.primary) };
        guides(seriesRef.current.main as ISeriesApi<'Line'>, [80, 20]);
        break;
      case 'stochastic': {
        // The histogram is added first, so it is drawn under the two lines.
        const histogram = chart.addSeries(HistogramSeries, { priceFormat: { type: 'price' } });
        const main = line(colors.primary);
        guides(main, [80, 20]);
        seriesRef.current = { histogram, main, second: line('#f59e0b') };
        break;
      }
      case 'adx': {
        // The ADX, with +DI (rising colour) and -DI (falling colour) beside it; a guide at 25, where a trend is taken to be strong.
        const main = line(colors.primary);
        guides(main, [25]);
        seriesRef.current = { main, second: line(colors.up), third: line(colors.down) };
        break;
      }
      case 'macd':
        seriesRef.current = {
          histogram: chart.addSeries(HistogramSeries, { priceFormat: { type: 'price' } }),
          main: line(colors.primary),
          second: line('#f59e0b'),
        };
        break;
      case 'obv':
        seriesRef.current = { main: line(colors.primary, { priceFormat: { type: 'volume' } }) };
        break;
      case 'vnindex': {
        // VN-Index: candles, its volume along the foot of the pane (on a scale of its own), and its 20, 50 and 200 bar averages.
        const histogram = chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: VNINDEX_VOLUME_SCALE, lastValueVisible: false, priceLineVisible: false });
        chart.priceScale(VNINDEX_VOLUME_SCALE).applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
        const candle = chart.addSeries(CandlestickSeries, {
          upColor: colors.up,
          downColor: colors.down,
          wickUpColor: colors.up,
          wickDownColor: colors.down,
          borderVisible: false,
          priceLineVisible: false,
        });
        seriesRef.current = {
          candle,
          histogram,
          main: line(VN_AVERAGE_COLORS[0], { lastValueVisible: false }),
          second: line(VN_AVERAGE_COLORS[1], { lastValueVisible: false }),
          third: line(VN_AVERAGE_COLORS[2], { lastValueVisible: false }),
        };
        break;
      }
      case 'volume':
        // The bars, and their moving average over them.
        seriesRef.current = {
          histogram: chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' } }),
          main: line(VOLUME_AVERAGE_COLOR, { priceFormat: { type: 'volume' }, lastValueVisible: false }),
        };
        break;
      default:
        seriesRef.current = { main: line(colors.primary) };
    }

    // Joined to the sync group only once it has its first data (see the feed effect): a pane's first data can move its own zoom, and
    // a zoom that moves is passed on to every chart in the group, the price chart included.
    // The drawings this pane takes, on the chart it has now: made again with the chart, so a theme flip or a new kind follows.
    paneLayerRef.current = createPaneDrawingLayer({
      chart,
      container,
      paneId: indicator.id,
      reference: () => seriesRef.current.main ?? seriesRef.current.histogram,
      bars: () => candlesRef.current,
      interval: () => intervalRef.current,
      barsLabel: (count) => t('timeMeasureBars', { count }),
      drawings: () => drawingsRef.current,
      tool: () => toolRef.current,
      templateStyle: (kind) => {
        const style = templatesRef.current?.[kind];
        return style ? { style: { ...style } } : {};
      },
      colors: () => readThemeColors(container),
      priceLabel: (value) => value.toFixed(2),
      notePrompt: t('notePrompt'),
      onChange: (list) => onDrawingsChangeRef.current?.(list),
      onToolDone: () => onToolDoneRef.current?.(),
      onDrawingOpen: (id) => onDrawingOpenRef.current?.(id),
      onIndicatorOpen: () => onOpenRef.current?.(indicator.id),
      editable: () => editableRef.current,
      frozen: () => frozenIdsRef.current,
      onMenu: (drawing, at) => onDrawingMenuRef.current?.(drawing, at),
      onNoteEdit: (request) => onNoteEditRef.current?.(request),
      onPlacingEnd: () => onPlacingEndRef.current?.(),
    });
    paneLayerRef.current.render();
    // The crosshair is shared with every pane, so this fires for the bar under it wherever the pointer is.
    const onCrosshair = (param: { time?: unknown; point?: unknown }) => {
      reportCrosshairRef.current?.(param.point && typeof param.time === 'number' ? param.time * 1000 : null);
    };
    chart.subscribeCrosshairMove(onCrosshair);

    const resize = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) chart.applyOptions({ width });
    });
    resize.observe(container);

    return () => {
      syncUnregisterRef.current?.();
      syncUnregisterRef.current = null;
      resize.disconnect();
      paneLayerRef.current?.dispose();
      paneLayerRef.current = null;
      seriesRef.current = {};
      anchorRef.current = null;
      zonesRef.current = null;
      paneChartRef.current = null;
      onChartRef.current?.(null);
      chart.unsubscribeCrosshairMove(onCrosshair);
      chart.remove();
    };
    // Built at the height it has then; later heights are applied below, so dragging a pane's edge does not rebuild it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, themeVersion, sync]);

  useEffect(() => {
    paneChartRef.current?.applyOptions({ height });
  }, [height]);

  // The ADR's reference line: dashed, at the value the reader set (none at 0).
  const adrRef = kind === 'adr' ? (params.refLine ?? 0) : 0;
  useEffect(() => {
    if (kind !== 'adr' || !(adrRef > 0)) return;
    const main = seriesRef.current.main as ISeriesApi<'Line'> | undefined;
    if (!main) return;
    const colors = readThemeColors(containerRef.current ?? undefined);
    const line = main.createPriceLine({ price: adrRef, color: colors.text, lineWidth: 1, lineStyle: 2, axisLabelVisible: true, title: '' });
    return () => {
      try {
        main.removePriceLine(line);
      } catch {
        // The pane was taken down first, and the line went with it.
      }
    };
  }, [kind, adrRef, themeVersion, sync]);

  // The RSI's level lines: the oversold and overbought ones thick, the others thin; and its zones painted again when they change.
  useEffect(() => {
    if (kind !== 'rsi') return;
    const main = seriesRef.current.main as ISeriesApi<'Line'> | undefined;
    if (!main) return;
    const colors = readThemeColors(containerRef.current ?? undefined);
    const lines = (JSON.parse(levelsKey) as { value: number; thick: boolean }[]).map((level) =>
      main.createPriceLine({
        price: level.value,
        color: level.thick ? colors.text : colors.border,
        lineWidth: level.thick ? 2 : 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: '',
      }),
    );
    zonesRef.current?.refresh();
    return () => {
      for (const line of lines) {
        try {
          main.removePriceLine(line);
        } catch {
          // The pane was taken down first, and the lines went with it.
        }
      }
    };
  }, [kind, levelsKey, zonesKey, themeVersion, sync]);

  // What the reader chose for the lines (colour, thickness, style), and the emphasis while the indicator's button is under the
  // pointer. After the pane is made, so a new pane is given them too; the second line (the signal, %D) keeps its own colour.
  useEffect(() => {
    const { main, second, third } = seriesRef.current;
    // The volume's average keeps its own colour.
    if (!main || kind === 'volume' || kind === 'vnindex') return;
    const base = lineOptions(indicator.style, readThemeColors(containerRef.current ?? undefined).primary);
    (main as ISeriesApi<'Line'>).applyOptions({ color: base.color, lineWidth: base.lineWidth, lineStyle: base.lineStyle });
    (second as ISeriesApi<'Line'> | undefined)?.applyOptions({ lineWidth: base.lineWidth, lineStyle: base.lineStyle });
    (third as ISeriesApi<'Line'> | undefined)?.applyOptions({ lineWidth: base.lineWidth, lineStyle: base.lineStyle });
  }, [indicator.style, kind, height, themeVersion, sync]);

  // The VN-Index pane's averages: each one's colour, thickness and whether it is drawn (hidden ones keep their data, so they come back as they were).
  useEffect(() => {
    if (kind !== 'vnindex') return;
    const { main, second, third } = seriesRef.current;
    const averages = vnAverages(indicator.style);
    const lines = [main, second, third] as (ISeriesApi<'Line'> | undefined)[];
    averages.forEach((average, i) => {
      lines[i]?.applyOptions({ color: average.color, lineWidth: average.width as 1 | 2 | 3 | 4, visible: !average.hidden });
    });
  }, [indicator.style, kind, height, themeVersion, sync]);

  useEffect(() => {
    paneChartRef.current?.applyOptions(chartTimeOptions(timeFormatter));
  }, [timeFormatter, kind, height, themeVersion, sync]);

  // The grid lines follow the reader's choice, as on the price chart.
  useEffect(() => {
    paneChartRef.current?.applyOptions({ grid: { vertLines: { visible: showGrid }, horzLines: { visible: showGrid } } });
  }, [showGrid, kind, height, themeVersion, sync]);

  // ---- feed it ----
  useEffect(() => {
    const { main, second, third, histogram, candle } = seriesRef.current;
    // Loading the data may reset this pane's window: held while it loads, so the reset is not taken for the reader's zoom (see `release`).
    const paneChart = paneChartRef.current;
    if (sync && paneChart) sync.hold(paneChart);
    if (lastSeriesKeyRef.current !== seriesKey) {
      lastSeriesKeyRef.current = seriesKey;
      paneChartRef.current?.priceScale('right').applyOptions({ autoScale: true });
    }
    // The anchor first: whatever the indicator has on the last bars (nothing, for a sector rank of an index), the pane ends where the price chart does.
    anchorRef.current?.setData(paneAnchorPoints(candles));
    const ohlcv: OHLCV[] = candles;
    const closes = candles.map((c) => c.close);
    const setLine = (
      series: ISeriesApi<'Line'> | ISeriesApi<'Histogram'> | undefined,
      values: (number | null)[],
    ) => {
      if (!series) return;
      series.setData(alignToCandles(candles, values));
    };

    switch (kind) {
      case 'rsi':
        setLine(main, rsi(closes, params.period!));
        break;
      case 'atr':
        setLine(main, atr(ohlcv, params.period!));
        break;
      case 'adr':
        setLine(main, adr(ohlcv, params.period!, params.unit === 1));
        break;
      case 'obv':
        setLine(main, obv(ohlcv));
        break;
      case 'oneilRs':
        setLine(main, oneilRelativeStrength(closes, interval));
        break;
      case 'vnindexRs':
        // Nothing until VN-Index's candles are in: a line drawn against no index would be a wrong one.
        if (indexCandles) setLine(main, vnindexRelativeStrength(closes, alignedIndexCloses(candles, indexCandles), barsFor(params.period!, interval)));
        break;
      case 'vnindex': {
        // Nothing until the index's bars are in.
        if (!indexCandles) break;
        const data = indexPaneData(candles, indexCandles, indexIntervalFor(interval), vnAverages(indicator.style));
        const colors = readThemeColors(containerRef.current ?? undefined);
        candle?.setData(
          candles.map((c, i): CandlestickData<Time> | WhitespaceData<Time> => {
            const bar = data.bars[i];
            const time = toChartTime(c.time);
            return bar ? { time, open: bar.open, high: bar.high, low: bar.low, close: bar.close } : { time };
          }),
        );
        (histogram as ISeriesApi<'Histogram'> | undefined)?.setData(
          candles.map((c, i): HistogramData<Time> | WhitespaceData<Time> => {
            const bar = data.bars[i];
            const time = toChartTime(c.time);
            return bar ? { time, value: bar.volume, color: bar.close >= bar.open ? `${colors.up}99` : `${colors.down}99` } : { time };
          }),
        );
        setLine(main, data.averages[0]!);
        setLine(second, data.averages[1]!);
        setLine(third, data.averages[2]!);
        break;
      }
      case 'sectorRank':
        // Nothing until the stock's ranks are in: a line drawn from no ranks would read as a rank of zero.
        if (sectorRanks) setLine(main, sectorRankSeries(candles, sectorRanks, sectorRankLevel(params)));
        break;
      case 'relativeStrengthRank':
        if (sectorRanks) setLine(main, sectorRankSeries(candles, sectorRanks, 'market'));
        break;
      case 'volume': {
        const colors = readThemeColors(containerRef.current ?? undefined);
        (histogram as ISeriesApi<'Histogram'> | undefined)?.setData(
          (() => {
            const strongOf = strongBar ? strongBarColors(candles, strongBar) : [];
            return candles.map((c, i) => ({ time: toChartTime(c.time), value: c.volume, color: strongOf[i] ?? (c.close >= c.open ? `${colors.up}99` : `${colors.down}99`) }));
          })(),
        );
        setLine(main, params.showAverage === 0 ? candles.map(() => null) : sma(candles.map((c) => c.volume), params.average!));
        break;
      }
      case 'stochastic': {
        const result = stochastic(ohlcv, params.period!, params.smoothK!, params.smoothD!);
        // The histogram is %K less %D: up while %K is above its smoothed line, down while below, like MACD's.
        const colors = readThemeColors(containerRef.current ?? undefined);
        (histogram as ISeriesApi<'Histogram'> | undefined)?.setData(
          candles.map((candle, i): HistogramData<Time> | WhitespaceData<Time> => {
            const k = result.k[i];
            const d = result.d[i];
            const time = toChartTime(candle.time);
            if (k == null || d == null) return { time };
            const value = k - d;
            return { time, value, color: value >= 0 ? `${colors.up}99` : `${colors.down}99` };
          }),
        );
        setLine(main, result.k);
        setLine(second, result.d);
        break;
      }
      case 'adx': {
        const result = adx(ohlcv, params.period!);
        // A line the reader switched off gets no data (the lines are kept, so they come back as they were).
        const none = candles.map(() => null);
        setLine(main, params.showAdx === 0 ? none : result.adx);
        setLine(second, params.showPlusDi === 0 ? none : result.plusDi);
        setLine(third, params.showMinusDi === 0 ? none : result.minusDi);
        break;
      }
      case 'macd': {
        const colors = readThemeColors(containerRef.current ?? undefined);
        const result = macd(closes, params.fast!, params.slow!, params.signal!);
        (histogram as ISeriesApi<'Histogram'> | undefined)?.setData(
          candles.map((candle, i): HistogramData<Time> | WhitespaceData<Time> => {
            const value = result.histogram[i];
            const time = toChartTime(candle.time);
            if (value == null) return { time };
            return { time, value, color: value >= 0 ? `${colors.up}99` : `${colors.down}99` };
          }),
        );
        setLine(main, result.macd);
        setLine(second, result.signal);
        break;
      }
      default:
        break;
    }
    // Loading data resets a chart's zoom, which the sync would pass on to the
    // price chart: the span asked for is set again, on both, once.
    // The chart takes new data on its next frame, so the span is set after it.
    // The first data is in: the pane joins the sync group now, adopting the group's window, so its own first zoom is not passed on.
    const hasData = candles.length > 0 && ((kind !== 'vnindexRs' && kind !== 'vnindex') || indexCandles != null) && ((kind !== 'sectorRank' && kind !== 'relativeStrengthRank') || sectorRanks != null);
    if (hasData && sync && paneChartRef.current && !syncUnregisterRef.current) {
      syncUnregisterRef.current =
        sync.register(paneChartRef.current, () => seriesRef.current.main ?? seriesRef.current.histogram) ?? null;
    }
    // The frames the chart takes the new data in are over before it is released, so the reset is not passed on.
    if (sync && paneChart) requestAnimationFrame(() => requestAnimationFrame(() => sync.release(paneChart)));
    if ((initialBars || focus) && !initialRangeSetRef.current && candles.length > 0) {
      initialRangeSetRef.current = true;
      const last = candles.length - 1;
      const at = focus ? nearestIndex(candles, focus.time) : last;
      const range = focus
        ? { from: at - focus.halfBars, to: at + focus.halfBars }
        : { from: last + RIGHT_GAP_BARS - initialBars!, to: last + RIGHT_GAP_BARS };
      requestAnimationFrame(() => requestAnimationFrame(() => paneChartRef.current?.timeScale().setVisibleLogicalRange(range)));
    }
    // paramsKey stands in for params, whose identity changes on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles, indexCandles, sectorRanks, kind, paramsKey, averagesKey, themeVersion, sync, seriesKey, t, interval, strongBarKey]);

  // The drawings on this pane, drawn again when they, the bars or the timeframe change (after the pane's data is set above).
  useEffect(() => {
    paneLayerRef.current?.render();
  }, [drawings, candles, interval, kind, themeVersion]);

  return <div ref={containerRef} className="w-full" style={{ height }} />;
}

/** A bar's volume for the legend: 1.23M, 45.6K, and small crypto amounts as they are. */
function volumeText(volume: number): string {
  if (volume >= 1000) return formatCompact(volume);
  return volume.toLocaleString('en-US', { maximumFractionDigits: volume >= 100 ? 0 : 2 });
}

/**
 * The price pane's legend, as trading charts have it: the symbol, the
 * timeframe and venue, whether the market is open, then the open, high, low
 * and close of the bar under the pointer (else the latest), its change on
 * the bar before, coloured by the way it went, and its volume.
 */
function Legend({
  legend,
  candles,
  hoverTime,
  focusTime,
  seriesKey,
  onSearch,
}: {
  legend: ChartLegend;
  candles: readonly Candle[];
  hoverTime: number | null;
  /** The bar shown while the pointer is elsewhere, instead of the latest. */
  focusTime?: number;
  seriesKey?: string;
  /** Clicking the symbol's name opens a search for another symbol. */
  onSearch?: () => void;
}) {
  const t = useTranslations('Chart');
  if (candles.length === 0) return null;
  const resting = focusTime === undefined ? candles.length - 1 : nearestIndex(candles, focusTime);
  const index = hoverTime === null ? resting : nearestIndex(candles, hoverTime);
  const bar = candles[index]!;
  const previous = candles[index - 1];
  const change = previous ? bar.close - previous.close : bar.close - bar.open;
  const base = previous ? previous.close : bar.open;
  const pct = base > 0 ? (change / base) * 100 : 0;
  const tone = change > 0 ? 'text-up' : change < 0 ? 'text-down' : 'text-text-muted';
  // Bare numbers, as trading charts show them: whole dong, or the price's own decimals.
  const money = (v: number) =>
    seriesKey && priceCurrency(seriesKey) === 'VND' ? Math.round(v).toLocaleString('en-US') : formatPrice(v, 'PTS');
  const sign = change > 0 ? '+' : change < 0 ? '−' : '';
  return (
    <div className="pointer-events-none absolute left-3 top-1.5 z-10 flex max-w-[calc(100%-80px)] flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] leading-5">
      {/* The name takes the pointer when it can be searched for; the rest of the legend stays out of the way of the chart. */}
      <span
        className={`truncate font-medium text-text ${onSearch ? 'pointer-events-auto cursor-pointer' : ''}`}
        onClick={onSearch}
        title={onSearch ? t('searchSymbolHint') : undefined}
      >
        {legend.title}
      </span>
      <span className="text-text-muted">· {legend.detail}</span>
      {legend.status && (
        <span
          title={t(legend.status === 'open' ? 'marketOpen' : 'marketClosed')}
          className={`inline-block h-2 w-2 rounded-full ${legend.status === 'open' ? 'bg-up' : 'bg-text-subtle'}`}
          aria-label={t(legend.status === 'open' ? 'marketOpen' : 'marketClosed')}
        />
      )}
      <span className="tabular flex flex-wrap gap-x-2">
        <span>
          <span className="text-text-muted">{t('legendOpen')}</span>
          <span className={tone}>{money(bar.open)}</span>
        </span>
        <span>
          <span className="text-text-muted">{t('legendHigh')}</span>
          <span className={tone}>{money(bar.high)}</span>
        </span>
        <span>
          <span className="text-text-muted">{t('legendLow')}</span>
          <span className={tone}>{money(bar.low)}</span>
        </span>
        <span>
          <span className="text-text-muted">{t('legendClose')}</span>
          <span className={tone}>{money(bar.close)}</span>
        </span>
        <span className={tone}>
          {sign}
          {money(Math.abs(change))} ({sign}
          {Math.abs(pct).toFixed(2)}%)
        </span>
        {bar.volume != null && (
          <span title={t('legendVolumeTitle')}>
            <span className="text-text-muted">{t('legendVolume')}</span>
            <span className={tone}>{volumeText(bar.volume)}</span>
          </span>
        )}
      </span>
    </div>
  );
}
