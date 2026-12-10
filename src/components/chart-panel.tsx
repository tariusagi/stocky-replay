'use client';

import { VIETNAM_TIME_ZONE } from '@/lib/vietnam-time';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Candle, Interval } from '@stocky/core';
import { INTERVALS, intervalToMs } from '@stocky/core';
import { publishCrosshairBar } from '@/lib/crosshair-bar';
import {
  type ChartPriceLine,
  type ChartEntry,
  type ChartTradeMark,
  type ChartTrade,
  OscillatorPane,
  PriceChart,
  type SpawnKind,
  readThemeColors,
} from './price-chart';
import { useChartSync } from '@/hooks/use-chart-sync';
import { useShowIdeas } from '@/hooks/use-show-ideas';
import {
  CHART_TYPES,
  type ChartSettings,
  type ChartType,
  saveChartSettingsCookie,
  serializeChartSettings,
} from '@/lib/chart-settings';
import {
  type IndicatorInstance,
  type IndicatorKind,
  type IndicatorStyle,
  countAddable,
  defaultParams,
  drawnOn,
  hasPane,
  indicatorDefinition,
  indicatorLabel,
  isColoredOverlay,
  isOverlay,
  movePane,
  overlayDefaultColor,
  pickIndicatorColor,
  pillTextColor,
  withVolume,
} from '@/lib/indicators';
import { oscillatorReadout } from '@/lib/oscillator-readout';
import { type ReplayIndexSource, useIndexCandles, useReplayIndexCandles } from '@/hooks/use-index-candles';
import { indexIntervalFor } from '@/lib/index-bars';
import { useSectorRank } from '@/hooks/use-sector-rank';
import { saveChartSettingsToAccount } from '@/app/actions/chart-settings';
import { saveChartPinnedTimeframes, saveChartToolbarLayout, saveChartToolbarsOpen } from '@/app/chart-preferences';
import {
  DEFAULT_PINNED_TIMEFRAMES,
  DEFAULT_TOOLBAR_LAYOUT,
  NARROW_SCREEN_QUERY,
  readPinnedTimeframes,
  readToolbarLayout,
  togglePinnedTimeframe,
  writePinnedTimeframes,
  readToolbarsPreference,
  type ToolbarId,
  type ToolbarLayout,
  writeToolbarLayout,
  writeToolbarsPreference,
} from '@/lib/chart-toolbars';
import { MovableToolbars } from './movable-toolbars';
import { TimeframeMenu } from './timeframe-menu';
import { carryFullscreen, readCarriedFullscreen } from '@/lib/chart-fullscreen';
import { IndicatorMenu } from './indicator-menu';
import { useChartLook } from '@/lib/chart-look-context';
import { newIndicatorSetting } from '@/lib/chart-templates';
import { TradesMenu, type TradeItem } from './trades-menu';
import { CHART_EVENT_KINDS, type ChartEvent, type ChartEventKind } from '@/lib/chart-events';
import { type CostTag } from '@/lib/cost-lines';
import { DrawingToolsMenu } from './drawing-tools-menu';
import { DrawingDialog } from './drawing-dialog';
import { DRAWING_NAME_KEY, type NoteEditRequest } from '@/lib/drawing-move';
import { type DrawingHistory, EMPTY_HISTORY, record as recordStep, redo as redoStep, undo as undoStep } from '@/lib/drawing-history';
import { DrawingToolIcon } from './drawing-tool-icon';
import { DEFAULT_PINNED_TOOLS, DRAWING_TOOL_KINDS, readPinnedTools, writePinnedTools } from '@/lib/drawing-tools-pinned';
import { readMagnetMode, writeMagnetMode } from '@/lib/magnet-mode';
import { ChartVisibilityMenu } from '@/components/chart-visibility-menu';
import {
  CHART_VISIBILITY_KINDS,
  type ChartVisibility,
  DEFAULT_CHART_VISIBILITY,
  readChartVisibility,
  writeChartVisibility,
} from '@/lib/chart-visibility';
import { readChartGrid, writeChartGrid } from '@/lib/chart-grid';
import { readChartWatermark, writeChartWatermark } from '@/lib/chart-watermark';
import { type TimeframeGroup, shownAt } from '@/lib/visibility';
import { ChartTypeIcon } from './chart-type-icon';
import { PaneResizeHandle } from './pane-resize-handle';
import { PANE_DEFAULT_HEIGHT, PRICE_DEFAULT_HEIGHT, PRICE_PANE, type PaneHeights, clampPaneHeight, readPaneHeights, writePaneHeights } from '@/lib/pane-heights';
import { BellIcon } from './alerts-provider';
import { alertLevel } from '@/lib/alert-level';
import { type PositionAlertApi, type PositionAlertKey, reconcilePositionAlerts } from '@/lib/position-alerts';
import { positionLevels } from '@/lib/position-drawing';
import { displayTicker, formatPrice, priceCurrency } from '@/lib/format';
import { HIDDEN_SYMBOL_LABEL } from '@/lib/hidden-symbol';
import { useHiddenSymbol } from '@/lib/hidden-symbol-context';
import { intervalLabel, isMarketOpen, venueOf } from '@/lib/market-status';
import { IndicatorDialog } from './indicator-dialog';
import { PatternDialog } from './pattern-dialog';
import { PatternPill } from './pattern-pill';
import { PatternsMenu } from './patterns-menu';
import { type RankLevel, type StagedPattern, detectPatterns } from '@stocky/db/pure';
import { type DivergencePattern, divergencePatterns } from '@/lib/divergence-patterns';
import { MAX_PATTERNS, MAX_PATTERN_LIBRARY, type PatternSettings, type PatternSpec, cloneName, isDivergenceKind } from '@/lib/patterns';
import Link from 'next/link';
import { type Drawing, type DrawingKind, type DrawingPoint, PANE_DRAWING_KINDS, sanitizeDrawings, sanitizeNoteText } from '@/lib/drawings';

/** Long enough to tell a click from the first half of a double-click. */

export interface ChartStore {
  /** The drawings kept for a market (its `seriesKey`), unchecked. */
  drawingsFor: (seriesKey: string) => unknown;
  saveSettings: (settings: ChartSettings) => void;
  saveDrawings: (drawings: Drawing[], seriesKey: string) => void;
  /**
   * Whether what is set on this chart is kept at all. False (or absent) for a chart that shows a record — a run's, which
   * is drawn with the strategy's own rules and remembers nothing — and no drawing tool is offered there: a mark that
   * cannot be kept is worse than no mark.
   */
  keeps?: boolean;
  /** Drawings already there that cannot be moved, edited or removed (a finished replay's); new ones can still be added. */
  frozenIds?: ReadonlySet<string>;
}

interface ChartPanelProps {
  /** A replay's VN-Index bars and clock, for its VNINDEX pane and VN-Index relative strength; absent on a chart of the real market. */
  indexSource?: ReplayIndexSource;
  candles: Candle[];
  interval: Interval;
  /** The interval `candles` are in; lags `interval` while a new one loads. */
  candlesInterval: Interval;
  /** What the candles are of (the symbol); a change resets the price scales. */
  seriesKey?: string;
  onIntervalChange: (interval: Interval) => void;
  /** The remembered chart type, indicators and patterns to start from. */
  initialSettings: Pick<ChartSettings, 'chartType' | 'indicators' | 'history' | 'sltp' | 'cost' | 'patterns' | 'patternLibrary'>;
  /** Where changes are remembered: the account when signed in, else a cookie. */
  signedIn: boolean;
  /**
   * Keeps the settings and drawings somewhere else instead, e.g. in a bar
   * replay session: its drawings to start with, and where changes go.
   */
  store?: ChartStore;
  /** Labels the time axis and crosshair instead of dates, e.g. bar numbers. */
  timeFormatter?: (time: number) => string;
  loading?: boolean;
  priceLines?: readonly ChartPriceLine[];
  /**
   * Average-cost lines of the user's holdings of the symbol. When given, a "Show cost" checkbox appears in the toolbar and
   * the lines are drawn while it is checked (a saved preference).
   */
  costLines?: readonly ChartPriceLine[];
  selectedOwnerId?: string | null;
  onSelectOwner?: (ownerId: string | null) => void;
  /** A click on a portfolio's cost tag: its line id and the screen point of the click. */
  onCostTagClick?: (id: string, at: { x: number; y: number }) => void;
  onPriceClick?: (price: number) => void;
  onLineDrag?: (line: ChartPriceLine, price: number, spawned?: SpawnKind) => void;
  height?: number;
  /** Shown above everything while fullscreen, e.g. the replay controls. */
  fullscreenBar?: React.ReactNode;
  /** Rendered inside the card above the toolbar, e.g. a symbol picker. */
  header?: React.ReactNode;
  /** Whether the toolbars offer Reset layout once they have been moved. */
  showLayoutReset?: boolean;
  /** Shown at the left of the toolbar row, e.g. the symbol page's portfolio and watchlist dropdowns. */
  toolbarStart?: React.ReactNode;
  /** The timeframes offered; every one by default. A replay offers its base and coarser. */
  intervals?: readonly Interval[];
  /**
   * Offers "Alert me at this price" on a right click, and sets the alert when
   * picked. Absent where alerts make no sense, e.g. in a replay.
   */
  onCreateAlert?: (price: number) => void;
  /**
   * How the long and short positions drawn here keep price alerts at their stop loss, entry and target (see `position-alerts`). Absent
   * where alerts make no sense or the drawings are frozen: positions then keep none.
   */
  positionAlerts?: PositionAlertApi;
  /** The menu item that sets an alert reads "Price alert at …" (a replay's own alerts) rather than "Alert me at …". */
  priceAlertLabel?: boolean;
  /**
   * Removes a line's alert, offered as the menu of a line with a `removeLabel` (a right click, or a press and hold on a touch screen).
   * Absent where lines cannot be removed.
   */
  onLineRemove?: (line: ChartPriceLine) => void;
  /** Picks one of a line's `menuItems` from its right-click menu. */
  onLineAction?: (line: ChartPriceLine, key: string) => void;
  /**
   * Closed trades for the chart's market. When given, a "History" checkbox
   * appears in the toolbar to show or hide them.
   */
  trades?: readonly ChartTrade[];
  /** Every buy and sell of the symbol, from all the reader's portfolios: a triangle each on the chart while "Show trades" is checked. */
  tradeMarks?: readonly ChartTradeMark[];
  /** The dividend dates to mark on the chart: ex-dates, record dates and payment dates from the last three years. */
  events?: readonly ChartEvent[];
  /** The trade picked in the list; shown and centred even with History off. */
  selectedTradeId?: string | null;
  /** A click on a closed trade's line on the chart: its id. */
  onTradeClick?: (id: string) => void;
  /** The open position picked in the list: its entry marker, and the chart centred on it. */
  selectedEntryId?: string | null;
  /** Open positions' entries, marked on their bars. */
  entries?: readonly ChartEntry[];
  /** Pending orders' ideas, written under their entry levels at the latest bar. */
  pendingIdeas?: readonly { id: string; price: number; idea: string }[];
  /** Line labels to show instead of their own, e.g. with live P&L. */
  titleOverrides?: ReadonlyMap<string, string>;
  /** Live text and colour for lines drawn as tags, e.g. the cost lines' gain or loss. */
  tagLabels?: ReadonlyMap<string, CostTag>;
  /** A tag above the right end of the current price line (see PriceChart). */
  priceTag?: { text: string; tone: 'up' | 'down' | 'cost' } | null;
  /** The trades list is one "Show trades" checkbox (closed trades on the chart or not), in place of the dropdown: a replay's. */
  tradesCheckbox?: boolean;
  /** The symbol's name in the legend was double-clicked: a search for another symbol is to open. */
  onSymbolSearch?: () => void;
  /** Whether the toolbars are open, as the account remembers it; undefined when it never has been set. */
  toolbarsOpen?: boolean;
  /** Where the toolbars sit, as the account keeps it; undefined when it never has been set. */
  toolbarLayout?: ToolbarLayout;
  /** The timeframes pinned to the timeframe toolbar, as the account keeps them; undefined when it never has been set. */
  pinnedTimeframes?: Interval[];
  /** Shown over the price pane's top-left corner, e.g. a warning. */
  overlay?: React.ReactNode;
  /** The symbol's name for the chart's legend; its ticker when absent. */
  symbolName?: string;
  /** Whether to show the market's open or closed state: not in a replay, whose clock is its own. */
  liveMarket?: boolean;
  emptyMessage?: string;
}

/**
 * The technical chart as a self-contained card: interval and chart-type
 * switches, the indicator row (add with "fx", double-click one to edit or
 * remove it), the price pane and the indicator panes below it.
 *
 * The candle data comes in from outside (see `useCandles`) so the page keeps a
 * single live connection; everything about how it is drawn lives here.
 */
/** A closed trade in the Show trades list: its dates and what it made, signed. */
function tradeLabel(trade: ChartTrade): { label: string; result: TradeItem['result'] } {
  const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { timeZone: VIETNAM_TIME_ZONE, day: '2-digit', month: 'short', year: '2-digit' });
  const signed = (value: number, digits: number) =>
    `${value > 0 ? '+' : ''}${value.toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: 0 })}`;
  // Its percentage is the profit or loss over what was paid for the shares, when the shares are known.
  const cost = trade.entryPrice * (trade.quantity ?? 0);
  const percent = cost > 0 ? (trade.pnl / cost) * 100 : null;
  return {
    label: `${day(trade.entryTime)} → ${day(trade.exitTime)}`,
    result: {
      amount: signed(trade.pnl, 2),
      percent: percent === null ? null : `${signed(Number(percent.toFixed(2)), 2)}%`,
      tone: trade.pnl > 0 ? 'up' : trade.pnl < 0 ? 'down' : 'flat',
    },
  };
}

const NO_EVENTS: readonly ChartEvent[] = [];
const ALL_EVENT_KINDS: ReadonlySet<ChartEventKind> = new Set(CHART_EVENT_KINDS);
const NO_EVENT_KINDS: ReadonlySet<ChartEventKind> = new Set();

/** Stable empty lists for what a hidden kind leaves the chart: a new array each render would redraw it each time. */
const NO_PATTERNS: never[] = [];
const NO_DRAWINGS: Drawing[] = [];

export function ChartPanel({
  indexSource,
  candles,
  interval,
  candlesInterval,
  seriesKey,
  onIntervalChange,
  initialSettings,
  signedIn,
  store,
  timeFormatter,
  loading = false,
  priceLines,
  costLines,
  selectedOwnerId,
  onSelectOwner,
  onCostTagClick,
  onPriceClick,
  onLineDrag,
  height,
  header,
  showLayoutReset = true,
  toolbarStart,
  intervals = INTERVALS,
  onCreateAlert,
  positionAlerts,
  priceAlertLabel = false,
  onLineRemove,
  onLineAction,
  fullscreenBar,
  overlay,
  symbolName,
  liveMarket = true,
  trades,
  tradeMarks,
  events = NO_EVENTS,
  selectedTradeId = null,
  onTradeClick,
  selectedEntryId = null,
  entries,
  pendingIdeas,
  titleOverrides,
  tagLabels,
  priceTag,
  tradesCheckbox = false,
  onSymbolSearch,
  toolbarsOpen: toolbarsOpenSaved,
  toolbarLayout: toolbarLayoutSaved,
  pinnedTimeframes: pinnedTimeframesSaved,
  emptyMessage,
}: ChartPanelProps) {
  const t = useTranslations('Chart');
  const visibilityText = useTranslations('ChartVisibility');
  const indicatorNames = useTranslations('Indicators');
  const patternT = useTranslations('PatternDialog');
  const auth = useTranslations('Auth');
  // The market's open or closed dot follows the clock.
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!liveMarket) return;
    const timer = setInterval(() => setClock(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [liveMarket]);
  const [chartType, setChartType] = useState<ChartType>(initialSettings.chartType);
  const [showHistory, setShowHistory] = useState(initialSettings.history);
  // Trade ideas under the entries (a replay's).
  const [showIdeas, setShowIdeas] = useShowIdeas();
  const [showSlTp, setShowSlTp] = useState(initialSettings.sltp);
  const [showCost, setShowCost] = useState(initialSettings.cost);
  // Which kinds of objects the chart shows (trades, events, indicators, drawings, patterns): a view only, kept in this browser.
  const [visibility, setVisibility] = useState<ChartVisibility>(DEFAULT_CHART_VISIBILITY);
  useEffect(() => setVisibility(readChartVisibility()), []);
  // The kinds this chart has something of to show: trades only where the reader has any, events where the symbol has some.
  const visibilityKinds = CHART_VISIBILITY_KINDS.filter((kind) =>
    kind === 'trades' ? Boolean(tradeMarks?.length || costLines?.length) : kind === 'events' ? events.length > 0 : true,
  );
  // The dividend dates: every kind while "Show events" is checked, none when it is not.
  const eventKinds = visibility.events ? ALL_EVENT_KINDS : NO_EVENT_KINDS;
  // The trades and cost lines the reader has hidden one by one, from the Show trades list. Kept for this view only.
  const [hiddenTradeItems, setHiddenTradeItems] = useState<ReadonlySet<string>>(() => new Set());
  function toggleTradeItem(id: string): void {
    setHiddenTradeItems((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  // Deliberately not a saved preference: trade levels always come back on a
  // chart load and on a market switch, so an open position is never hidden
  // by a toggle someone forgot about.
  const [showLevels, setShowLevels] = useState(true);
  useEffect(() => setShowLevels(true), [seriesKey]);
  // Hidden levels drop the position and order lines; the order ticket's
  // preview lines (no owner) stay, since they follow what is being typed.
  // With SL/TP off, positions' and orders' stops and targets go too, except
  // those of the highlighted one, which is being looked at.
  const visibleLines = useMemo(() => {
    const lines = priceLines?.filter((line) => {
      if (!line.ownerId) return true;
      if (!showLevels) return false;
      return showSlTp || !line.protection || line.ownerId === selectedOwnerId;
    });
    // The cost lines belong to the holdings, not to a trade: the group checkbox and each line's own one decide them.
    const shownCosts = costLines?.filter((line) => !hiddenTradeItems.has(line.id));
    return visibility.trades && showCost && shownCosts && shownCosts.length > 0 ? [...(lines ?? []), ...shownCosts] : lines;
  }, [priceLines, costLines, showCost, showLevels, showSlTp, selectedOwnerId, hiddenTradeItems, visibility.trades]);

  // ---- drawings: per market, saved to the account (or this browser) ----
  const [activeTool, setActiveTool] = useState<DrawingKind | null>(null);
  // The drawing tools pinned to the toolbar, kept in this browser. Every tool is pinned to begin with, as the toolbar always showed them.
  const [pinnedTools, setPinnedTools] = useState<readonly DrawingKind[]>(DEFAULT_PINNED_TOOLS);
  useEffect(() => setPinnedTools(readPinnedTools()), []);
  // Magnetic mode: on until turned off, and remembered in this browser.
  // The toolbars are open unless the reader closed them: the account's choice, else this browser's, else open on a wide screen and
  // closed on a narrow one.
  const [toolbarsOpen, setToolbarsOpen] = useState(toolbarsOpenSaved ?? true);
  useEffect(() => {
    if (toolbarsOpenSaved !== undefined) return;
    const remembered = readToolbarsPreference();
    setToolbarsOpen(remembered ?? !window.matchMedia(NARROW_SCREEN_QUERY).matches);
  }, [toolbarsOpenSaved]);
  function toggleToolbars(): void {
    const next = !toolbarsOpen;
    setToolbarsOpen(next);
    if (signedIn) void saveChartToolbarsOpen(next);
    else writeToolbarsPreference(next);
  }
  // The toolbars' rows, as the reader arranged them: the account's, else this browser's, else the default. Kept as the reader drags them.
  const [toolbarLayout, setToolbarLayout] = useState<ToolbarLayout>(toolbarLayoutSaved ?? DEFAULT_TOOLBAR_LAYOUT);
  useEffect(() => {
    if (toolbarLayoutSaved !== undefined) return;
    const remembered = readToolbarLayout();
    if (remembered) setToolbarLayout(remembered);
  }, [toolbarLayoutSaved]);
  function changeToolbarLayout(next: ToolbarLayout): void {
    setToolbarLayout(next);
    if (signedIn) void saveChartToolbarLayout(next);
    else writeToolbarLayout(next);
  }
  const layoutIsDefault = JSON.stringify(toolbarLayout) === JSON.stringify(DEFAULT_TOOLBAR_LAYOUT);
  // The timeframes pinned to the toolbar, as the reader chose: the account's, else this browser's, else the daily timeframe alone.
  const [pinnedTimeframes, setPinnedTimeframes] = useState<Interval[]>(pinnedTimeframesSaved ?? [...DEFAULT_PINNED_TIMEFRAMES]);
  useEffect(() => {
    if (pinnedTimeframesSaved !== undefined) return;
    setPinnedTimeframes(readPinnedTimeframes());
  }, [pinnedTimeframesSaved]);
  function togglePinnedTimeframeChoice(option: Interval): void {
    const next = togglePinnedTimeframe(pinnedTimeframes, option);
    setPinnedTimeframes(next);
    if (signedIn) void saveChartPinnedTimeframes(next);
    else writePinnedTimeframes(next);
  }
  function changeVisibility(next: ChartVisibility): void {
    setVisibility(next);
    writeChartVisibility(next);
    // A tool in hand cannot draw on hidden drawings.
    if (!next.drawings) setActiveTool(null);
  }
  /** Picks a drawing tool (or puts it down when it is the one in hand); drawing on hidden drawings would lose them, so they are shown first. */
  function pickTool(kind: DrawingKind): void {
    if (!visibility.drawings) changeVisibility({ ...visibility, drawings: true });
    setActiveTool((current) => (current === kind ? null : kind));
  }
  const [magnet, setMagnet] = useState(true);
  useEffect(() => setMagnet(readMagnetMode()), []);
  function toggleMagnet(): void {
    const next = !magnet;
    setMagnet(next);
    writeMagnetMode(next);
  }
  function togglePinnedTool(kind: DrawingKind): void {
    setPinnedTools((previous) => {
      const next = previous.includes(kind) ? previous.filter((k) => k !== kind) : DRAWING_TOOL_KINDS.filter((k) => k === kind || previous.includes(k));
      writePinnedTools(next);
      return next;
    });
  }
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  // What can be undone and redone: ten steps, in this page only, cleared whenever a market's drawings are loaded.
  const [history, setHistory] = useState<DrawingHistory>(EMPTY_HISTORY);
  const drawingsNow = useRef<Drawing[]>([]);
  const historyNow = useRef<DrawingHistory>(EMPTY_HISTORY);
  /** Puts drawings in place without making an undo step: a market's drawings being loaded, or an undo or redo itself. */
  function putDrawings(list: Drawing[], next: DrawingHistory): void {
    drawingsNow.current = list;
    historyNow.current = next;
    setDrawings(list);
    setHistory(next);
  }
  // The alerts of long and short positions: the host's way of setting them, and the ones being made.
  const positionAlertsRef = useRef(positionAlerts);
  positionAlertsRef.current = positionAlerts;
  const alertsPending = useRef(new Set<string>());
  /** A made alert's id goes onto its position, without an undo step; an alert whose position is gone, or no longer wants it, is removed. */
  function alertMade(drawingId: string, key: PositionAlertKey, id: string, madeAt: number): void {
    const api = positionAlertsRef.current;
    if (!api) return;
    const list = drawingsNow.current;
    const drawing = list.find((d) => d.id === drawingId);
    if (!drawing || drawing.style?.setAlerts === false || drawing.alerts?.[key]) {
      api.remove(id);
      return;
    }
    // The position may have moved while the alert was being made.
    const level = positionLevels(drawing)[key];
    if (level !== madeAt) api.move(id, level);
    const next = list.map((d) => (d.id === drawingId ? { ...d, alerts: { ...d.alerts, [key]: id } } : d));
    drawingsNow.current = next;
    setDrawings(next);
  }
  /** The drawings with their positions' alerts brought in line with the change from `before`. */
  function withAlerts(before: Drawing[], after: Drawing[]): Drawing[] {
    const api = positionAlertsRef.current;
    return api ? reconcilePositionAlerts(before, after, api, alertsPending.current, alertMade) : after;
  }
  /** Every change the reader makes (drawn, moved, restyled, duplicated, deleted) goes through here, as one undoable step. */
  function changeDrawings(next: Drawing[] | ((previous: Drawing[]) => Drawing[])): void {
    const before = drawingsNow.current;
    const list = typeof next === 'function' ? next(before) : next;
    if (JSON.stringify(list) === JSON.stringify(before)) return;
    // A frozen drawing stays as it was: no change may alter or drop it.
    const frozen = storeRef.current?.frozenIds;
    if (frozen && frozen.size > 0) {
      const kept = new Map(list.map((drawing) => [drawing.id, JSON.stringify(drawing)]));
      if (before.some((drawing) => frozen.has(drawing.id) && kept.get(drawing.id) !== JSON.stringify(drawing))) return;
    }
    putDrawings(withAlerts(before, list), recordStep(historyNow.current, before));
  }
  function undoDrawings(): void {
    const result = undoStep(historyNow.current, drawingsNow.current);
    if (result) putDrawings(withAlerts(drawingsNow.current, result.drawings), result.history);
  }
  function redoDrawings(): void {
    const result = redoStep(historyNow.current, drawingsNow.current);
    if (result) putDrawings(withAlerts(drawingsNow.current, result.drawings), result.history);
  }
  // The drawing whose settings are open, by double-clicking it on the chart; its settings are applied or it is removed here.
  const [editingDrawingId, setEditingDrawingId] = useState<string | null>(null);
  const editingDrawing = drawings.find((drawing) => drawing.id === editingDrawingId) ?? null;
  function applyDrawing(next: Drawing): void {
    // The look is remembered as the template for the next drawing of its kind.
    chartLook.rememberDrawing(next.kind, next.style);
    changeDrawings((previous) => previous.map((drawing) => (drawing.id === next.id ? next : drawing)));
    setEditingDrawingId(null);
  }
  function removeDrawing(id: string): void {
    changeDrawings((previous) => previous.filter((drawing) => drawing.id !== id));
    setEditingDrawingId(null);
  }
  /** Set when the account would not take the drawings: shown rather than swallowed. */
  const [drawFailed, setDrawFailed] = useState(false);
  /** Which market `drawings` belong to, once loaded; saving waits for it. */
  const drawingsFor = useRef<string | null>(null);
  /** What was last loaded or saved, so an unchanged list is not saved again. */
  const drawingsSaved = useRef('');

  // A store is read once per market and written through a ref, so a new
  // store object on each render neither reloads nor re-saves anything.
  const storeRef = useRef(store);
  storeRef.current = store;

  // Whether the grid lines show: a view only, kept in this browser. The right-click menu toggles it.
  const [showGrid, setShowGrid] = useState(true);
  useEffect(() => setShowGrid(readChartGrid()), []);
  function toggleGrid(): void {
    const next = !showGrid;
    setShowGrid(next);
    writeChartGrid(next);
  }
  // Whether the watermark (the ticker and company name behind the candles) shows: a view only, kept in this browser.
  // A replay on a symbol drawn at random: no ticker in the watermark or the legend.
  const hideSymbol = useHiddenSymbol();
  const [showWatermark, setShowWatermark] = useState(true);
  useEffect(() => setShowWatermark(readChartWatermark()), []);
  function toggleWatermark(): void {
    const next = !showWatermark;
    setShowWatermark(next);
    writeChartWatermark(next);
  }
  // The right-click menu: where it opened, and the alert level it offers (when alerts can be set here).
  const [alertMenu, setAlertMenu] = useState<{ price: number; x: number; y: number } | null>(null);
  // The menu of a line that can be removed: where it opened, and the line.
  const [lineMenu, setLineMenu] = useState<{ line: ChartPriceLine; x: number; y: number } | null>(null);
  // The menu of a drawing (Delete and Duplicate): where it opened, and the drawing.
  const [drawingMenu, setDrawingMenu] = useState<{ drawing: Drawing; x: number; y: number } | null>(null);
  // A copy of a drawing held by the pointer until a click pins it on the chart.
  const [placing, setPlacing] = useState<{ drawing: Drawing; seq: number } | null>(null);
  // A text note being written or reworded in place: where the box is, and either the point of a new note or the note being reworded.
  const [noteEditor, setNoteEditor] = useState<{ x: number; y: number; point?: DrawingPoint; drawingId?: string; pane?: string; text: string } | null>(null);
  function openNoteEditor(request: NoteEditRequest): void {
    const existing = request.drawingId ? drawingsNow.current.find((d) => d.id === request.drawingId) : undefined;
    setDrawingMenu(null);
    setNoteEditor({ x: request.at.x, y: request.at.y, point: request.point, drawingId: request.drawingId, pane: request.pane, text: existing?.text ?? '' });
  }
  function saveNote(): void {
    const editor = noteEditor;
    setNoteEditor(null);
    if (!editor) return;
    const words = sanitizeNoteText(editor.text);
    if (words === null) return;
    if (editor.drawingId) {
      changeDrawings((previous) => previous.map((d) => (d.id === editor.drawingId ? { ...d, text: words } : d)));
    } else if (editor.point) {
      const template = templates.drawings.note;
      changeDrawings((previous) => [
        ...previous,
        { id: crypto.randomUUID(), kind: 'note', a: editor.point!, b: editor.point!, text: words, ...(editor.pane ? { pane: editor.pane } : {}), ...(template ? { style: { ...template } } : {}) },
      ]);
    }
  }
  function duplicateDrawing(drawing: Drawing): void {
    setDrawingMenu(null);
    setPlacing((previous) => ({ drawing: { ...drawing, id: crypto.randomUUID() }, seq: (previous?.seq ?? 0) + 1 }));
  }
  useEffect(() => {
    if (!alertMenu && !lineMenu && !drawingMenu) return;
    const close = () => {
      setAlertMenu(null);
      setLineMenu(null);
      setDrawingMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [alertMenu, lineMenu, drawingMenu]);
  const hasStore = store !== undefined;
  /**
   * Whether the DRAW tools are offered. Drawings live in the account (or in a session that keeps its own chart), so a
   * chart with nowhere to keep them does not offer to draw: a mark that vanishes on the next visit is worse than none.
   */
  const canDraw = signedIn && (store === undefined || store.keeps === true);

  // Ctrl-Z undoes and Ctrl-Y (or Ctrl-Shift-Z) redoes the last drawing step, unless the reader is typing somewhere.
  useEffect(() => {
    if (!canDraw) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
      const key = event.key.toLowerCase();
      if (key === 'z' && !event.shiftKey) undoDrawings();
      else if (key === 'y' || (key === 'z' && event.shiftKey)) redoDrawings();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // The undo and redo functions read refs, so they need no re-binding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canDraw]);

  useEffect(() => {
    drawingsFor.current = null;
    putDrawings([], EMPTY_HISTORY);
    setActiveTool(null);
    if (!seriesKey) return;
    let cancelled = false;
    const loaded = (list: Drawing[]) => {
      if (cancelled) return;
      drawingsFor.current = seriesKey;
      drawingsSaved.current = JSON.stringify(list);
      putDrawings(list, EMPTY_HISTORY);
    };
    if (storeRef.current) {
      loaded(sanitizeDrawings(storeRef.current.drawingsFor(seriesKey)));
    } else if (signedIn) {
      fetch(`/api/chart/drawings?symbol=${encodeURIComponent(seriesKey)}`, { cache: 'no-store' })
        .then((response) => (response.ok ? response.json() : { drawings: [] }))
        .then((data: { drawings?: unknown }) => loaded(sanitizeDrawings(data.drawings)))
        .catch(() => loaded([]));
    }
    // A signed-out visitor has nowhere to keep them, so none are loaded and the tool is not offered either.
    return () => {
      cancelled = true;
    };
  }, [seriesKey, signedIn, hasStore]);

  useEffect(() => {
    const symbol = drawingsFor.current;
    const json = JSON.stringify(drawings);
    if (!symbol || symbol !== seriesKey || json === drawingsSaved.current) return;
    const timer = setTimeout(() => {
      if (storeRef.current) {
        storeRef.current.saveDrawings(drawings, symbol);
        drawingsSaved.current = json;
        return;
      }
      if (signedIn) {
        // Saved to the account, never to the browser: the next device shows what was drawn here. The list is sent whole
        // each time, so the last write wins — a drawing removed in one tab and added in another resolves to the later
        // save rather than merging into something neither tab asked for.
        fetch(`/api/chart/drawings?symbol=${encodeURIComponent(symbol)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ drawings }),
        })
          .then((response) => {
            if (!response.ok) throw new Error(String(response.status));
            // Only now is it safe from a reload: a failed save is retried by the next change, and said out loud.
            drawingsSaved.current = json;
            setDrawFailed(false);
          })
          .catch((error: unknown) => {
            console.warn('[chart] drawings not saved:', error);
            setDrawFailed(true);
          });
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [drawings, seriesKey, signedIn]);

  // ---- fullscreen: the panel covers the screen, and the browser goes
  // fullscreen too where it can. Dialogs and notifications still show on top.
  const [fullscreen, setFullscreen] = useState(readCarriedFullscreen);
  // Carried to the next symbol, and let go when the reader leaves the symbol pages (see `chart-fullscreen`).
  useEffect(() => carryFullscreen(fullscreen), [fullscreen]);
  useEffect(() => () => {
    if (!window.location.pathname.startsWith('/symbol/')) carryFullscreen(false);
  }, []);
  const [fullHeight, setFullHeight] = useState<number | null>(null);
  const chartBoxRef = useRef<HTMLDivElement>(null);

  function toggleFullscreen(): void {
    if (fullscreen) {
      setFullscreen(false);
      releaseEscape();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      return;
    }
    setFullscreen(true);
    // Escape is for the chart's own things (a dialog, a picked tool), not for leaving fullscreen: where the browser allows it (Chrome and
    // Edge), the key is kept for the page while the screen is full, and holding it for a moment still lets the browser out.
    void document.documentElement
      .requestFullscreen?.()
      .then(() => (navigator as Navigator & { keyboard?: { lock?: (keys: string[]) => Promise<void> } }).keyboard?.lock?.(['Escape']))
      .catch(() => {});
  }

  /** Gives Escape back to the browser. */
  function releaseEscape(): void {
    (navigator as Navigator & { keyboard?: { unlock?: () => void } }).keyboard?.unlock?.();
  }

  // Only the button below leaves fullscreen. If the browser leaves its own (F11, or Escape where the key could not be kept), the chart stays
  // as big as the page, which is as full as it can then be.
  useEffect(() => {
    if (!fullscreen) return;
    return releaseEscape;
  }, [fullscreen]);

  // Fullscreen, the price chart takes whatever height the panel has left.
  useEffect(() => {
    const box = chartBoxRef.current;
    if (!fullscreen || !box) {
      setFullHeight(null);
      return;
    }
    const measure = () => setFullHeight(Math.max(240, box.clientHeight - 16));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [fullscreen]);

  // Escape puts a picked tool down again.
  useEffect(() => {
    if (!activeTool) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActiveTool(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTool]);
  // Ids only need to be unique on this chart; they key the drawn series.
  const nextId = useRef(initialSettings.indicators.length + 1);
  // The reader's templates: what a new indicator or drawing starts from, and where the settings they give are remembered.
  const chartLook = useChartLook();
  const templates = chartLook.templates;
  const [indicators, setIndicators] = useState<IndicatorInstance[]>(() =>
    // Every chart has a volume, which settings saved before there was one do not list yet.
    withVolume(initialSettings.indicators, () => ({ kind: 'volume', params: defaultParams('volume') })).map((setting, i) => ({
      ...setting,
      id: `${setting.kind}-${i}`,
    })),
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = indicators.find((i) => i.id === editingId) ?? null;

  // The patterns on the chart, and the reader's own kept whether or not one is on it. A pattern carries its own settings,
  // so adjusting one here never changes the built-in every other chart starts from.
  const [patterns, setPatterns] = useState<PatternSpec[]>(() => initialSettings.patterns);
  const [patternLibrary, setPatternLibrary] = useState<PatternSpec[]>(() => initialSettings.patternLibrary);
  const [editingPatternId, setEditingPatternId] = useState<string | null>(null);
  const editingPattern =
    patterns.find((one) => one.id === editingPatternId) ?? patternLibrary.find((one) => one.id === editingPatternId) ?? null;

  /** Puts a pattern on the chart, or takes it off. A built-in one is on when its kind is. */
  function togglePattern(spec: PatternSpec): void {
    setPatterns((current) =>
      current.some((one) => one.id === spec.id)
        ? current.filter((one) => one.id !== spec.id)
        : current.length >= MAX_PATTERNS
          ? current
          : [...current, spec],
    );
  }

  /** The changed settings on this chart only: the built-in pattern is untouched. */
  function applyPattern(id: string, settings: PatternSettings): void {
    setPatterns((current) => current.map((one) => (one.id === id ? { ...one, settings } : one)));
    setEditingPatternId(null);
  }

  /** A custom pattern: the settings are kept in the reader's patterns as well as on this chart. */
  function saveAndApplyPattern(id: string, name: string, settings: PatternSettings): void {
    const kept = (one: PatternSpec): PatternSpec => ({ ...one, name, settings, custom: true });
    setPatterns((current) => current.map((one) => (one.id === id ? kept(one) : one)));
    setPatternLibrary((current) => (current.some((one) => one.id === id) ? current.map((one) => (one.id === id ? kept(one) : one)) : current));
    setEditingPatternId(null);
  }

  /** Any pattern: these settings as a pattern of the reader's own, on the chart and in their list. */
  function saveAsPattern(source: PatternSpec, name: string, settings: PatternSettings): void {
    addCustomPattern({ id: `custom-${crypto.randomUUID()}`, kind: source.kind, name, settings, custom: true });
  }

  /** A copy of a pattern, under a name of its own, so it can be changed without touching the original. */
  function clonePattern(source: PatternSpec, name: string): void {
    const taken = patternLibrary.map((one) => one.name);
    addCustomPattern({
      id: `custom-${crypto.randomUUID()}`,
      kind: source.kind,
      name: cloneName(source.kind, name, taken, patternT('copySuffix')),
      settings: { ...source.settings },
      custom: true,
    });
  }

  function addCustomPattern(spec: PatternSpec): void {
    setPatternLibrary((current) => [...current, spec].slice(-MAX_PATTERN_LIBRARY));
    setPatterns((current) => (current.length >= MAX_PATTERNS ? current : [...current, spec]));
    setEditingPatternId(null);
  }

  /** A click on a pattern's pill: stop drawing it, or draw it again. It stays in the row with its settings, as an indicator does. */
  function hidePattern(id: string): void {
    setPatterns((current) => current.map((one) => (one.id === id ? { ...one, hidden: !one.hidden } : one)));
  }

  /** A pattern the reader made, gone from their list and from the chart. A built-in one is not theirs to delete. */
  function deletePattern(id: string): void {
    setPatterns((current) => current.filter((one) => one.id !== id));
    setPatternLibrary((current) => current.filter((one) => one.id !== id));
    setEditingPatternId(null);
  }

  /** What each pattern finds on the bars it is shown at: the structures drawn for those not put aside, and how many each one finds. */
  const found = useMemo(
    () =>
      patterns.map((spec) => {
        // The RSI divergence is an arrow between two swings; the others are the seven formations.
        const structures: Array<StagedPattern | DivergencePattern> = isDivergenceKind(spec.kind)
          ? divergencePatterns(candles, spec.settings)
          : detectPatterns(candles, spec.kind, spec.settings);
        return { spec, structures };
      }),
    [patterns, candles],
  );
  const detections = useMemo(() => found.filter(({ spec }) => !spec.hidden).flatMap(({ structures }) => structures), [found]);
  const detectedCount = useMemo(() => Object.fromEntries(found.map(({ spec, structures }) => [spec.id, structures.length])), [found]);

  // The indicator whose button, or whose line on the chart, is under the pointer: each is drawn emphasised while the other is hovered.
  const [hoveredIndicatorId, setHoveredIndicatorId] = useState<string | null>(null);
  // The heights the reader has dragged the panes to, kept in this browser (read after mount, so the server's markup matches).
  const [paneHeights, setPaneHeights] = useState<PaneHeights>({});
  const paneHeightsLoaded = useRef(false);
  useEffect(() => {
    setPaneHeights(readPaneHeights());
    paneHeightsLoaded.current = true;
  }, []);
  function resizePane(key: string, height: number): void {
    setPaneHeights((previous) => {
      const next = { ...previous, [key]: clampPaneHeight(key, height) };
      writePaneHeights(next);
      return next;
    });
  }

  // Locks the price, RSI and MACD panes to one shared time window.
  const chartSync = useChartSync();

  // Remember every change, so the next page load opens the chart the same way.
  // Debounced, so clicking through several indicators is one save, and skipped
  // when nothing actually differs from what was last saved or loaded.
  const lastSaved = useRef<string | null>(null);
  useEffect(() => {
    const settings = {
      interval,
      chartType,
      indicators: indicators.map(({ kind, params, hidden, style, above, visible }) => ({
        kind,
        params,
        ...(style ? { style } : {}),
        ...(hidden ? { hidden } : {}),
        ...(above ? { above } : {}),
        ...(visible ? { visible } : {}),
      })),
      history: showHistory,
      sltp: showSlTp,
      cost: showCost,
      patterns,
      patternLibrary,
      templates,
    };
    const key = serializeChartSettings(settings);
    if (lastSaved.current === null) {
      lastSaved.current = key;
      return;
    }
    if (key === lastSaved.current) return;

    const timer = setTimeout(() => {
      lastSaved.current = key;
      if (storeRef.current) {
        storeRef.current.saveSettings(settings);
        return;
      }
      if (!signedIn) {
        saveChartSettingsCookie(settings);
        return;
      }
      saveChartSettingsToAccount(settings)
        .then((result) => {
          if (!result.ok) console.warn('[chart] settings not saved:', result.error);
        })
        .catch((error: unknown) => console.warn('[chart] settings not saved:', error));
    }, 400);
    return () => clearTimeout(timer);
  }, [interval, chartType, indicators, showHistory, showSlTp, showCost, patterns, patternLibrary, templates, signedIn]);

  function addIndicator(kind: IndicatorKind): void {
    const id = `${kind}-${nextId.current++}`;
    // A new indicator starts from the reader's template for its kind: the last settings they gave one of that kind.
    setIndicators((previous) => [...previous, { id, ...newIndicatorSetting(kind, templates, previous) }]);
  }

  function updateIndicator(id: string, params: Record<string, number>, style: IndicatorStyle | undefined, visible?: TimeframeGroup[]): void {
    // The adjustment is remembered as the template for the next indicator of its kind, as the quick charts do.
    const kind = indicators.find((indicator) => indicator.id === id)?.kind;
    if (kind) chartLook.rememberIndicator(kind, params, style);
    setIndicators((previous) =>
      previous.map((i) => {
        if (i.id !== id) return i;
        const { style: _old, visible: _oldVisible, ...rest } = i;
        return { ...rest, params, ...(style ? { style } : {}), ...(visible ? { visible } : {}) };
      }),
    );
    setEditingId(null);
  }

  function toggleIndicator(id: string): void {
    setIndicators((previous) =>
      previous.map((i) => (i.id === id ? { ...i, hidden: !i.hidden } : i)),
    );
  }

  function openIndicator(id: string): void {
    setEditingId(id);
  }

  function removeIndicator(id: string): void {
    // Every chart has its volume: it can be hidden, not removed.
    if (indicators.find((i) => i.id === id)?.kind === 'volume') return;
    setIndicators((previous) => previous.filter((i) => i.id !== id));
    setEditingId(null);
    setHoveredIndicatorId((current) => (current === id ? null : current));
  }

  /** The colour an indicator is drawn in when its style names none: by its place among the overlays, else the theme's. */
  function fallbackColorOf(indicator: IndicatorInstance): string {
    const overlays = indicators.filter((i) => isOverlay(i.kind));
    const position = overlays.findIndex((i) => i.id === indicator.id);
    return position >= 0 ? overlayDefaultColor(indicator.kind, position) : readThemeColors().primary;
  }

  // The indicators with a pane of their own are not in the row of pills: each has its heading, with its settings, over its pane. A
  // collapsed one (hidden) keeps the heading and loses the plot.
  // A pane is drawn only on the timeframes it is ticked for; on the others it is not on the chart at all.
  const panes = indicators.filter((indicator) => hasPane(indicator) && shownAt(indicator.visible, interval) && drawnOn(indicator.kind, candlesInterval));
  // The price chart fills what a full-screen chart has; otherwise it is as tall as the page asked for, or as the reader dragged it.
  const priceHeight = fullHeight ?? paneHeights[PRICE_PANE] ?? height ?? PRICE_DEFAULT_HEIGHT;
  // What the price chart is given of the indicators: with "Show indicators" off, every one drawn on the price chart (the overlays and the
  // embedded volume) is held hidden for the view alone; the panes of their own are not touched, and no setting changes.
  const priceIndicators = useMemo(
    () => (visibility.indicators ? indicators : indicators.map((i) => (hasPane(i) ? i : { ...i, hidden: true }))),
    [indicators, visibility.indicators],
  );
  const panesAbove = panes.filter((i) => i.above);
  const panesBelow = panes.filter((i) => !i.above);

  // VN-Index's candles, for the VN-Index relative-strength pane: loaded only while one is shown.
  // VN-Index's own pane needs the same bars, as a replay's (cut at its clock) or the market's.
  const rsWanted = indicators.some((indicator) => indicator.kind === 'vnindexRs' && !indicator.hidden);
  const paneWanted = indicators.some((indicator) => indicator.kind === 'vnindex' && !indicator.hidden);
  const marketRsIndex = useIndexCandles(candlesInterval, rsWanted && !indexSource);
  const marketPaneIndex = useIndexCandles(indexIntervalFor(candlesInterval), paneWanted && !indexSource);
  // A replay's: one fetch, cut at its clock, serves both.
  const replayIndex = useReplayIndexCandles(indexSource, indexIntervalFor(candlesInterval), (rsWanted || paneWanted) && indexSource !== undefined);
  const rsIndexCandles = indexSource ? replayIndex : marketRsIndex;
  const paneIndexCandles = indexSource ? replayIndex : marketPaneIndex;

  // The stock's sector ranks, for the sector rank pane: loaded only while a pane of it is drawn, which is on a daily chart alone.
  const sectorRankPane = (indicator: IndicatorInstance) => (indicator.kind === 'sectorRank' || indicator.kind === 'relativeStrengthRank') && !indicator.hidden && shownAt(indicator.visible, interval) && drawnOn(indicator.kind, candlesInterval);
  const sectorRanks = useSectorRank(seriesKey ?? '', candles[0]?.time ?? 0, indicators.some(sectorRankPane));

  function movePaneBy(id: string, direction: 'up' | 'down'): void {
    setIndicators((previous) => movePane(previous, id, direction));
  }

  // The bar under the crosshair, which the panes' headings read their values at; null shows the newest bar.
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  // On VN-Index's own chart the bar under the crosshair is published for the Markets Overview beside it; leaving the chart clears it.
  useEffect(() => {
    if (seriesKey !== 'HOSE:VNINDEX') return;
    if (hoverTime === null) {
      publishCrosshairBar(null);
      return;
    }
    let bar: Candle | undefined;
    for (let i = candles.length - 1; i >= 0; i--) {
      if (candles[i]!.time <= hoverTime) {
        bar = candles[i];
        break;
      }
    }
    publishCrosshairBar(bar ? { symbolId: seriesKey, time: bar.time, close: bar.close, volume: bar.volume, span: intervalToMs(candlesInterval) } : null);
  }, [hoverTime, candles, seriesKey, candlesInterval]);
  useEffect(() => () => publishCrosshairBar(null), []);
  function renderPane(indicator: IndicatorInstance) {
    const label = indicatorLabel(indicator);
    // The sector rank's readout names its level and says how many stocks it was among (the words are the reader's language).
    const sectorReadout = sectorRanks && (indicator.kind === 'sectorRank' || indicator.kind === 'relativeStrengthRank') ? { points: sectorRanks, words: (level: RankLevel, rank: string, peers: string) => t('sectorRankReadout', { level, rank, peers }) } : null;
    const readout = oscillatorReadout(indicator, candles, hoverTime, rsIndexCandles, sectorReadout, candlesInterval);
    const paneHeight = paneHeights[indicator.kind] ?? PANE_DEFAULT_HEIGHT;
    // The column is the panes above the price, the price, the panes below: the first one cannot go further up, nor the last further down.
    const canUp = !(indicator.above && panesAbove[0]?.id === indicator.id);
    const canDown = !(!indicator.above && panesBelow.at(-1)?.id === indicator.id);
    return (
      // The pane is named above it, outside the plot: with two panes under the price, a reader has to know which is
      // which, and a heading here writes nothing on the graph itself. Nothing is drawn inside the pane either — its
      // lines carry their values and no names.
      <div key={indicator.id} className="border-t border-border-subtle px-1 py-2">
        <div className="flex items-center gap-1 px-3 pb-1 text-[11px] uppercase tracking-wide text-text-subtle"
        >
          <button
            type="button"
            aria-expanded={!indicator.hidden}
            onClick={() => toggleIndicator(indicator.id)}
            aria-label={t(indicator.hidden ? 'expandPane' : 'collapsePane', { label })}
            title={t(indicator.hidden ? 'expandPane' : 'collapsePane', { label })}
            className="flex h-5 w-5 items-center justify-center rounded hover:bg-surface-raised hover:text-text"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {indicator.hidden ? <path d="M3 1.5L7 5L3 8.5" /> : <path d="M1.5 3L5 7L8.5 3" />}
            </svg>
          </button>
          <span>{label}</span>
          <button
            type="button"
            onClick={() => openIndicator(indicator.id)}
            aria-label={t('indicatorSettings', { label })}
            title={t('indicatorSettings', { label })}
            className="flex h-5 w-5 items-center justify-center rounded opacity-70 hover:bg-surface-raised hover:opacity-100"
          >
            {/* The gear: the settings, where the indicator can also be removed. */}
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
            </svg>
          </button>
          {/* The newest bar's value, after the gear: what the pane's lines read there. */}
          {readout && <span className="tabular normal-case tracking-normal text-[11px] text-text">{readout}</span>}
          <span className="flex-1" />
          <button
            type="button"
            disabled={!canUp}
            onClick={() => movePaneBy(indicator.id, 'up')}
            aria-label={t('movePaneUp', { label })}
            title={t('movePaneUp', { label })}
            className="flex h-5 w-5 items-center justify-center rounded hover:bg-surface-raised hover:text-text disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M1.5 6.5L5 3L8.5 6.5" />
            </svg>
          </button>
          <button
            type="button"
            disabled={!canDown}
            onClick={() => movePaneBy(indicator.id, 'down')}
            aria-label={t('movePaneDown', { label })}
            title={t('movePaneDown', { label })}
            className="flex h-5 w-5 items-center justify-center rounded hover:bg-surface-raised hover:text-text disabled:opacity-30 disabled:hover:bg-transparent"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M1.5 3.5L5 7L8.5 3.5" />
            </svg>
          </button>
        </div>
        {!indicator.hidden && (
          <OscillatorPane
            showGrid={showGrid}
            candles={candles}
            indexCandles={indicator.kind === 'vnindex' ? paneIndexCandles : rsIndexCandles}
            sectorRanks={indicator.kind === 'sectorRank' || indicator.kind === 'relativeStrengthRank' ? sectorRanks : undefined}
            indicator={indicator}
            strongBar={indicator.kind === 'volume' ? indicators.find((i) => i.kind === 'strongBar' && !i.hidden && shownAt(i.visible, interval)) : undefined}
            sync={chartSync}
            seriesKey={seriesKey}
            timeFormatter={timeFormatter}
            height={paneHeight}
            onOpen={openIndicator}
            onHover={setHoverTime}
            drawings={visibility.drawings ? drawings : NO_DRAWINGS}
            drawingTool={activeTool && PANE_DRAWING_KINDS.includes(activeTool) ? activeTool : null}
            interval={candlesInterval}
            drawingTemplates={templates.drawings}
            onDrawingsChange={changeDrawings}
            frozenIds={store?.frozenIds}
            onToolDone={() => setActiveTool(null)}
            onDrawingOpen={canDraw ? setEditingDrawingId : undefined}
            editable={canDraw && visibility.drawings}
            onNoteEdit={openNoteEditor}
            onDrawingMenu={(drawing, at) => setDrawingMenu({ drawing, ...at })}
            placing={placing && placing.drawing.pane === indicator.id ? placing : null}
            onPlacingEnd={() => setPlacing(null)}
          />
        )}
        {!indicator.hidden && <PaneResizeHandle height={paneHeight} label={label} onChange={(height) => resizePane(indicator.kind, height)} />}
      </div>
    );
  }

  // What each toolbar holds; null when it has nothing to show now, and then its row leaves it out.
  const toolbarContent: Record<ToolbarId, React.ReactNode | null> = {
    undo: canDraw ? (
      <div className="flex items-center gap-0.5">
        {([
          ['undo', t('undo'), history.past.length > 0, undoDrawings, 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 010 11H11'],
          ['redo', t('redo'), history.future.length > 0, redoDrawings, 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 000 11H13'],
        ] as const).map(([name, label, enabled, run, path]) => (
          <button
            key={name}
            type="button"
            onClick={run}
            disabled={!enabled}
            title={label}
            aria-label={label}
            className="flex h-7 w-7 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-raised hover:text-text disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-text-muted"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={path} />
            </svg>
          </button>
        ))}
      </div>
    ) : null,
    timeframes: (
      <div className="flex flex-wrap items-center gap-1">
        <TimeframeMenu
          intervals={intervals}
          interval={interval}
          pinned={new Set(pinnedTimeframes)}
          onPick={onIntervalChange}
          onTogglePin={togglePinnedTimeframeChoice}
        />
        {/* The pinned timeframes, and the current one whether it is pinned or not. */}
        {intervals
          .filter((option) => option === interval || pinnedTimeframes.includes(option))
          .map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onIntervalChange(option)}
              aria-pressed={interval === option}
              className={`rounded-md px-2.5 py-1 text-[13px] font-medium transition-colors ${
                interval === option ? 'bg-primary-soft text-primary' : 'text-text-muted hover:bg-surface-raised hover:text-text'
              }`}
            >
              {option}
            </button>
          ))}
      </div>
    ),
    tradesEvents:
      trades ? (
        <div className="flex flex-wrap items-center gap-3">
          {trades && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-text-muted hover:text-text" title={t('tradeLevelsHint')}>
              <input
                type="checkbox"
                checked={showLevels}
                onChange={(event) => setShowLevels(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--primary)]"
              />
              {t('tradeLevels')}
            </label>
          )}
          {trades && (
            <label
              className={`flex items-center gap-1.5 text-[12px] text-text-muted ${
                showLevels ? 'cursor-pointer hover:text-text' : 'cursor-not-allowed opacity-50'
              }`}
              title={showLevels ? t('sltpHint') : t('sltpDisabledHint')}
            >
              <input
                type="checkbox"
                checked={showSlTp}
                disabled={!showLevels}
                onChange={(event) => setShowSlTp(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--primary)]"
              />
              {t('sltp')}
            </label>
          )}
          {tradesCheckbox && trades && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-text-muted hover:text-text">
              <input
                type="checkbox"
                checked={showHistory}
                onChange={(event) => setShowHistory(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--primary)]"
              />
              {t('showTrades')}
            </label>
          )}
          {tradesCheckbox && trades && (
            <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-text-muted hover:text-text">
              <input
                type="checkbox"
                checked={showIdeas}
                onChange={(event) => setShowIdeas(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--primary)]"
              />
              {t('showIdeas')}
            </label>
          )}
          {!tradesCheckbox && trades && (
            <TradesMenu
              trades={trades?.map((trade) => ({ id: trade.id, ...tradeLabel(trade) }))}
              historyOn={showHistory}
              onToggleHistory={() => setShowHistory((on) => !on)}
              costOn={showCost}
              onToggleCost={() => setShowCost((on) => !on)}
              hidden={hiddenTradeItems}
              onToggleItem={toggleTradeItem}
            />
          )}
        </div>
      ) : null,
    barStyles: (
      <div className="flex items-center gap-1 rounded-inner bg-bg p-0.5">
        {CHART_TYPES.map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setChartType(option)}
            aria-pressed={chartType === option}
            aria-label={t(`chartTypes.${option}`)}
            title={t(`chartTypes.${option}`)}
            className={`flex items-center rounded-[7px] px-2.5 py-1.5 transition-colors ${
              chartType === option ? 'bg-surface text-text' : 'text-text-muted hover:text-text'
            }`}
          >
            <ChartTypeIcon type={option} />
          </button>
        ))}
      </div>
    ),
    indicators: (
      <div className="flex flex-wrap items-center gap-1.5">
        <IndicatorMenu count={countAddable(indicators)} onAdd={addIndicator} />
        {indicators.filter((indicator) => !hasPane(indicator)).map((indicator) => {
          const label = indicatorLabel(indicator);
          return (
            // One chip, two controls: a button can't hold another button, so
            // the label and the settings gear sit side by side inside the pill.
            <span
              key={indicator.id}
              onMouseEnter={() => setHoveredIndicatorId(indicator.id)}
              onMouseLeave={() => setHoveredIndicatorId((current) => (current === indicator.id ? null : current))}
              data-hovered={hoveredIndicatorId === indicator.id ? '' : undefined}
              // A line's pill is written in the colour of the line, unless it is hidden (then it is muted like any hidden one).
              style={!indicator.hidden && pillTextColor(indicators, indicator) ? { color: pillTextColor(indicators, indicator) } : undefined}
              className={`inline-flex select-none items-center rounded-full border text-[12px] transition-colors ${
                indicator.hidden
                  ? 'border-border-subtle text-text-muted hover:border-border-strong'
                  : 'border-primary bg-primary-soft text-primary'
              } ${hoveredIndicatorId === indicator.id ? 'ring-2 ring-primary/60' : ''}`}
            >
              <button
                type="button"
                aria-pressed={!indicator.hidden}
                onClick={() => toggleIndicator(indicator.id)}
                onKeyDown={(event) => {
                  // F2, the usual "edit this" key, opens settings from the keyboard.
                  if (event.key === 'F2') {
                    event.preventDefault();
                    openIndicator(indicator.id);
                  }
                }}
                title={t('indicatorHint', {
                  name: indicatorNames(`${indicator.kind}.name`),
                  hidden: String(Boolean(indicator.hidden)),
                })}
                className={`rounded-l-full py-1 pl-2.5 pr-1 ${indicator.hidden ? 'hover:text-text' : ''}`}
              >
                {label}
              </button>
              <button
                type="button"
                onClick={() => openIndicator(indicator.id)}
                aria-label={t('indicatorSettings', { label })}
                title={t('indicatorSettings', { label })}
                className="mr-1 flex h-4 w-4 items-center justify-center rounded-full opacity-60 transition-opacity hover:bg-primary-soft hover:opacity-100"
              >
                {/* A gear: the settings, where the indicator can also be removed. */}
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
                </svg>
              </button>
            </span>
          );
        })}
        {indicators.length === 0 && (
          <span className="text-[12px] text-text-subtle">{t.rich('noIndicators', { fx: (chunks) => <i className="font-serif">{chunks}</i> })}</span>
        )}
      </div>
    ),
    patterns: (
      // The patterns heading opens the dropdown that picks which to detect, and each one it puts on the chart is a pill of its own:
      // double-click it (or press F2) to change its settings.
      <div className="flex flex-wrap items-center gap-1.5">
        <PatternsMenu active={patterns} library={patternLibrary} onToggle={togglePattern} onEdit={(spec) => setEditingPatternId(spec.id)} />
        {patterns.map((spec) => (
          <PatternPill
            key={spec.id}
            spec={spec}
            onClick={() => hidePattern(spec.id)}
            count={detectedCount[spec.id] ?? 0}
            onEdit={() => setEditingPatternId(spec.id)}
          />
        ))}
      </div>
    ),
    chartOptions: (
      // The chart's own options: the magnetic mode for drawings, and which kinds of objects are shown at all.
      <div className="flex flex-wrap items-center gap-1.5">
        {canDraw && (
          <button
            type="button"
            aria-pressed={magnet}
            aria-label={t('magnet')}
            title={t('magnetHint')}
            onClick={toggleMagnet}
            className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
              magnet ? 'border-primary bg-primary-soft text-primary' : 'border-border-subtle text-text-subtle hover:text-text'
            }`}
          >
            {/* A horseshoe magnet. */}
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 2v6a5 5 0 0 0 10 0V2" />
              <path d="M3 2h2.5v6H3M10.5 2H13v6h-2.5" />
            </svg>
          </button>
        )}
        <ChartVisibilityMenu visibility={visibility} onChange={changeVisibility} kinds={visibilityKinds} />
      </div>
    ),
    drawing: canDraw ? (
      <div className="flex flex-wrap items-center gap-1.5">
        {/* The pencil opens every drawing tool; the pinned ones also sit here, one click away. */}
        <DrawingToolsMenu
          tools={[
            { kind: 'trend', label: t('trendLine'), hint: t('trendLineHint') },
            { kind: 'ray', label: t('trendRay'), hint: t('trendRayHint') },
            { kind: 'level', label: t('keyLevel'), hint: t('keyLevelHint') },
            { kind: 'measure', label: t('priceMeasure'), hint: t('priceMeasureHint') },
            { kind: 'timemeasure', label: t('timeMeasure'), hint: t('timeMeasureHint') },
            { kind: 'frvp', label: t('rangeProfile'), hint: t('rangeProfileHint') },
            { kind: 'avwap', label: t('anchoredVwap'), hint: t('anchoredVwapHint') },
            { kind: 'rect', label: t('rectangle'), hint: t('rectangleHint') },
            { kind: 'circle', label: t('circle'), hint: t('circleHint') },
            { kind: 'arc', label: t('arc'), hint: t('arcHint') },
            { kind: 'fib', label: t('fibonacci'), hint: t('fibonacciHint') },
            { kind: 'long', label: t('longPosition'), hint: t('longPositionHint') },
            { kind: 'short', label: t('shortPosition'), hint: t('shortPositionHint') },
            { kind: 'note', label: t('textNote'), hint: t('textNoteHint') },
          ]}
          pinned={new Set(pinnedTools)}
          onTogglePin={togglePinnedTool}
          onPick={pickTool}
        />
        {(
          [
            ['trend', t('trendLine'), t('trendLineHint')],
            ['ray', t('trendRay'), t('trendRayHint')],
            ['level', t('keyLevel'), t('keyLevelHint')],
            ['measure', t('priceMeasure'), t('priceMeasureHint')],
            ['timemeasure', t('timeMeasure'), t('timeMeasureHint')],
            ['frvp', t('rangeProfile'), t('rangeProfileHint')],
            ['avwap', t('anchoredVwap'), t('anchoredVwapHint')],
            ['rect', t('rectangle'), t('rectangleHint')],
            ['circle', t('circle'), t('circleHint')],
            ['arc', t('arc'), t('arcHint')],
            ['fib', t('fibonacci'), t('fibonacciHint')],
            ['long', t('longPosition'), t('longPositionHint')],
            ['short', t('shortPosition'), t('shortPositionHint')],
            ['note', t('textNote'), t('textNoteHint')],
          ] as const
        )
          .filter(([tool]) => pinnedTools.includes(tool))
          .map(([tool, label, hint]) => (
            <button
              key={tool}
              type="button"
              aria-pressed={activeTool === tool}
              aria-label={label}
              onClick={() => pickTool(tool)}
              title={`${label}. ${hint}`}
              className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
                activeTool === tool
                  ? 'border-primary bg-primary text-primary-fg'
                  : 'border-border-subtle text-text-muted hover:border-border-strong hover:text-text'
              }`}
            >
              <DrawingToolIcon kind={tool} />
            </button>
          ))}
        {/* Said rather than swallowed: a drawing taken as saved and quietly lost is the one thing this tool must not do. */}
        {drawFailed && <span className="ml-1 text-[11px] text-warning">{t('drawNotSaved')}</span>}
      </div>
    ) : signedIn ? null : (
      // Drawing is kept with the account, so it is not offered to a visitor with nowhere to keep it.
      <span className="text-[11px] text-text-subtle">
        {t('drawSignIn')}{' '}
        <Link href="/signin" className="text-primary hover:underline">
          {auth('signIn')}
        </Link>
      </span>
    ),
  };

  return (
    <section
      className={
        fullscreen
          ? 'fixed inset-0 z-[55] flex flex-col overflow-y-auto bg-surface'
          : 'rounded-card border border-border-subtle bg-surface'
      }
    >
      {fullscreen && fullscreenBar && <div className="border-b border-border-subtle p-2">{fullscreenBar}</div>}
      {header}

      {/* The toolbars close into one line so the chart has the room; the toggle stays, with fullscreen and, once moved, a way back to the default. */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-1.5">
        {toolbarStart && <div className="flex flex-wrap items-center gap-2">{toolbarStart}</div>}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
          {toolbarsOpen && !layoutIsDefault && showLayoutReset && (
            <button
              type="button"
              onClick={() => changeToolbarLayout(DEFAULT_TOOLBAR_LAYOUT)}
              className="text-[11px] uppercase tracking-wide text-text-subtle transition-colors hover:text-text"
            >
              {t('resetToolbars')}
            </button>
          )}
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-pressed={fullscreen}
            aria-label={fullscreen ? t('exitFullscreen') : t('fullscreen')}
            title={fullscreen ? t('exitFullscreenHint') : t('fullscreen')}
            className="flex h-7 w-7 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-surface-raised hover:text-text"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              {fullscreen ? <path d="M6 1v5H1M10 1v5h5M6 15v-5H1M10 15v-5h5" /> : <path d="M1 6V1h5M15 6V1h-5M1 10v5h5M15 10v5h-5" />}
            </svg>
          </button>
          <button
            type="button"
            aria-expanded={toolbarsOpen}
            onClick={toggleToolbars}
            title={t('toolbarsHint')}
            className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-text-subtle transition-colors hover:text-text"
          >
            {t('toolbars')}
            <span aria-hidden="true" className="text-[9px] leading-none opacity-70">{toolbarsOpen ? '▲' : '▼'}</span>
          </button>
        </div>
      </div>

      {toolbarsOpen && <MovableToolbars layout={toolbarLayout} onChange={changeToolbarLayout} content={toolbarContent} />}


      <IndicatorDialog
        indicator={editing}
        fallbackColor={editing ? fallbackColorOf(editing) : undefined}
        onApply={updateIndicator}
        onRemove={removeIndicator}
        onClose={() => setEditingId(null)}
      />

      <DrawingDialog
        drawing={editingDrawing}
        fallbackColor={readThemeColors().foreground}
        alertsAvailable={positionAlerts !== undefined}
        onApply={applyDrawing}
        onRemove={removeDrawing}
        onClose={() => setEditingDrawingId(null)}
      />

      <PatternDialog
        spec={editingPattern}
        onApply={applyPattern}
        onSaveAndApply={saveAndApplyPattern}
        onSaveAs={saveAsPattern}
        onClone={clonePattern}
        onDelete={deletePattern}
        onRemove={(spec) => setPatterns((current) => current.filter((one) => one.id !== spec.id))}
        onChart={editingPattern !== null && patterns.some((one) => one.id === editingPattern.id)}
        onClose={() => setEditingPatternId(null)}
      />

      {candles.length > 0 && panesAbove.map(renderPane)}

      <div
        ref={chartBoxRef}
        className={fullscreen ? 'relative min-h-[256px] flex-1 px-1 py-2' : 'relative px-1 py-2'}
      >
        {overlay && showLevels && candles.length > 0 && (
          // Below the legend, which has the top-left corner.
          <div className="pointer-events-none absolute left-4 top-10 z-10">{overlay}</div>
        )}
        {canDraw && activeTool && candles.length > 0 && (
          // The drawing hint, a toast at the top middle of the price chart while a tool is picked.
          <div
            role="status"
            className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 whitespace-nowrap rounded-full border border-border-subtle bg-surface px-3 py-1.5 text-[12px] text-text shadow-lg"
          >
            {t('drawing')}
          </div>
        )}
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-surface/60">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-border-strong border-t-primary" />
          </div>
        )}
        {candles.length === 0 ? (
          <p className="py-24 text-center text-[14px] text-text-muted">
            {loading ? t('loading') : (emptyMessage ?? t('empty'))}
          </p>
        ) : (
          <PriceChart
            onHover={setHoverTime}
            candles={candles}
            events={events}
            eventKinds={eventKinds}
            tradeMarks={visibility.trades ? tradeMarks : undefined}
            chartType={chartType}
            indicators={priceIndicators}
            interval={candlesInterval}
            seriesKey={seriesKey}
            sync={chartSync}
            patterns={visibility.patterns ? detections : NO_PATTERNS}
            priceLines={visibleLines}
            selectedOwnerId={selectedOwnerId}
            onSelectOwner={onSelectOwner}
            onTagClick={onCostTagClick}
            onPriceClick={onPriceClick}
            showGrid={showGrid}
            watermark={showWatermark && seriesKey && !hideSymbol ? { ticker: displayTicker(seriesKey), name: symbolName, timeframe: intervalLabel(candlesInterval) } : null}
            onContextMenu={({ price, x, y }) =>
              setAlertMenu({ price: onCreateAlert && seriesKey ? alertLevel(seriesKey, price) : price, x, y })
            }
            onLineDrag={onLineDrag}
            onLineMenu={onLineRemove || onLineAction ? (line, at) => setLineMenu({ line, ...at }) : undefined}
            trades={(showHistory ? trades : trades?.filter((trade) => trade.id === selectedTradeId))?.filter(
              (trade) => !hiddenTradeItems.has(trade.id),
            )}
            selectedTradeId={selectedTradeId}
            onTradeClick={onTradeClick}
            selectedEntryId={selectedEntryId}
            entries={entries}
            pendingIdeas={pendingIdeas}
            showIdeas={tradesCheckbox && showIdeas}
            legend={
              seriesKey
                ? {
                    title: hideSymbol ? HIDDEN_SYMBOL_LABEL : symbolName || displayTicker(seriesKey),
                    detail: hideSymbol ? intervalLabel(candlesInterval) : `${intervalLabel(candlesInterval)} · ${venueOf(seriesKey)}`,
                    status: liveMarket ? (isMarketOpen(seriesKey, clock) ? 'open' : 'closed') : null,
                  }
                : undefined
            }
            titleOverrides={titleOverrides}
            tagLabels={tagLabels}
            priceTag={priceTag}
            drawings={visibility.drawings ? drawings : NO_DRAWINGS}
            highlightedIndicatorId={hoveredIndicatorId}
            onIndicatorHover={setHoveredIndicatorId}
            activeTool={activeTool}
            onDrawingsChange={changeDrawings}
            frozenIds={store?.frozenIds}
            drawingTemplates={templates.drawings}
            onSymbolSearch={onSymbolSearch}
            magnet={magnet}
            onDrawingOpen={canDraw ? setEditingDrawingId : undefined}
            editable={canDraw && visibility.drawings}
            onNoteEdit={openNoteEditor}
            onDrawingMenu={(drawing, at) => setDrawingMenu({ drawing, ...at })}
            placing={placing && !placing.drawing.pane ? placing : null}
            onPlacingEnd={() => setPlacing(null)}
            onIndicatorOpen={openIndicator}
            onToolDone={() => setActiveTool(null)}
            height={priceHeight}
            timeFormatter={timeFormatter}
          />
        )}
        {drawingMenu && (
          <div
            role="menu"
            style={{ left: drawingMenu.x, top: drawingMenu.y }}
            className="fixed z-50 min-w-[180px] overflow-hidden rounded-inner border border-border-subtle bg-surface py-1 shadow-xl"
            // Picking the item must not count as the outside press that closes the menu.
            onPointerDown={(event) => event.stopPropagation()}
          >
            {(() => {
              const name = t(DRAWING_NAME_KEY[drawingMenu.drawing.kind]).toLowerCase();
              return (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => duplicateDrawing(drawingMenu.drawing)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-surface-raised"
                  >
                    {t('duplicateDrawing', { name })}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      removeDrawing(drawingMenu.drawing.id);
                      setDrawingMenu(null);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-down hover:bg-surface-raised"
                  >
                    {t('deleteDrawing', { name })}
                  </button>
                </>
              );
            })()}
          </div>
        )}
        {noteEditor && (
          <div
            style={{ left: noteEditor.x, top: noteEditor.y }}
            className="fixed z-50 flex -translate-y-1/2 items-center gap-1 rounded-inner border border-primary bg-surface p-1 shadow-xl"
            onPointerDown={(event) => event.stopPropagation()}
          >
            <input
              autoFocus
              type="text"
              value={noteEditor.text}
              maxLength={80}
              placeholder={t('notePlaceholder')}
              aria-label={t('notePlaceholder')}
              onChange={(event) => setNoteEditor({ ...noteEditor, text: event.target.value })}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === 'Enter') saveNote();
                else if (event.key === 'Escape') setNoteEditor(null);
              }}
              onBlur={(event) => {
                // Leaving the box for its settings button is not leaving it; anywhere else drops an unsaved note.
                if (event.relatedTarget instanceof HTMLElement && event.relatedTarget.dataset.noteSettings) return;
                setNoteEditor(null);
              }}
              className="h-7 w-52 bg-transparent px-2 text-[13px] outline-none"
            />
            {noteEditor.drawingId && (
              <button
                type="button"
                data-note-settings="1"
                title={t('noteSettings')}
                aria-label={t('noteSettings')}
                onClick={() => {
                  const id = noteEditor.drawingId!;
                  setNoteEditor(null);
                  setEditingDrawingId(id);
                }}
                className="flex h-7 w-7 items-center justify-center rounded-md text-text-muted hover:bg-surface-raised hover:text-text"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
                </svg>
              </button>
            )}
          </div>
        )}
        {alertMenu && (
          <div
            role="menu"
            style={{ left: alertMenu.x, top: alertMenu.y }}
            className="fixed z-50 min-w-[200px] overflow-hidden rounded-inner border border-border-subtle bg-surface py-1 shadow-xl"
            // Picking the item must not count as the outside press that closes the menu.
            onPointerDown={(event) => event.stopPropagation()}
          >
            {onCreateAlert && seriesKey && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onCreateAlert(alertMenu.price);
                  setAlertMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-surface-raised"
              >
                <span className="text-primary">
                  <BellIcon size={14} />
                </span>
                {t(priceAlertLabel ? 'priceAlertAt' : 'alertAt', { price: formatPrice(alertMenu.price, priceCurrency(seriesKey)) })}
              </button>
            )}
            {costLines && costLines.length > 0 && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setShowCost((on) => !on);
                  setAlertMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-surface-raised"
              >
                {t(showCost ? 'menuHideCost' : 'menuShowCost')}
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                toggleGrid();
                setAlertMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] hover:bg-surface-raised"
            >
              {t(showGrid ? 'hideGrid' : 'showGrid')}
            </button>
            {visibilityKinds.map((kind) => (
              <button
                key={kind}
                type="button"
                role="menuitemcheckbox"
                aria-checked={visibility[kind]}
                onClick={() => {
                  changeVisibility({ ...visibility, [kind]: !visibility[kind] });
                  setAlertMenu(null);
                }}
                className="flex w-full items-center gap-2 border-t border-border-subtle px-3 py-2 text-left text-[13px] first:border-t-0 hover:bg-surface-raised"
              >
                {visibilityText(kind)}
                {visibility[kind] && (
                  <span className="ml-auto text-primary" aria-hidden="true">
                    ✓
                  </span>
                )}
              </button>
            ))}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                toggleWatermark();
                setAlertMenu(null);
              }}
              className="flex w-full items-center gap-2 border-t border-border-subtle px-3 py-2 text-left text-[13px] hover:bg-surface-raised"
            >
              {t(showWatermark ? 'hideWatermark' : 'showWatermark')}
            </button>
          </div>
        )}
        {lineMenu && (onLineRemove || onLineAction) && (
          <div
            role="menu"
            style={{ left: lineMenu.x, top: lineMenu.y }}
            className="fixed z-50 min-w-[200px] overflow-hidden rounded-inner border border-border-subtle bg-surface py-1 shadow-xl"
            // Picking the item must not count as the outside press that closes the menu.
            onPointerDown={(event) => event.stopPropagation()}
          >
            {onLineAction &&
              lineMenu.line.menuItems?.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onLineAction(lineMenu.line, item.key);
                    setLineMenu(null);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-down hover:bg-surface-raised"
                >
                  {item.label}
                </button>
              ))}
            {onLineRemove && lineMenu.line.removeLabel && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onLineRemove(lineMenu.line);
                  setLineMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] text-down hover:bg-surface-raised"
              >
                {lineMenu.line.removeLabel}
              </button>
            )}
          </div>
        )}
      </div>

      {candles.length > 0 && !fullscreen && (
        <PaneResizeHandle height={priceHeight} label={t('priceChart')} onChange={(next) => resizePane(PRICE_PANE, next)} />
      )}
      {candles.length > 0 && panesBelow.map(renderPane)}
    </section>
  );
}
