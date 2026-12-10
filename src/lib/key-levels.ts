import {
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  LineStyle,
  type LineSeriesPartialOptions,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
  createSeriesMarkers,
} from 'lightweight-charts';
import { levelTracks } from '@stocky/db/pure';

/** A label or arrow drawn on a bar of a Key levels series. */
export interface LevelMark {
  index: number;
  kind: 'countHigh' | 'countLow' | 'breakUp' | 'breakDown';
  /** For a count: which touch of its level this swing is, 1 for the first; where a swing is on two levels, both, joined. */
  text: string;
}

/** One series of the Key levels indicator: a level, the swings it is read from, or the carrier of the breaks' arrows. */
export interface LevelOverlay {
  key: string;
  /** A value for each bar, null where there is nothing to draw. */
  values: (number | null)[];
  style: 'level' | 'swing-high' | 'swing-low' | 'carrier';
  /** A level no close has gone through yet: drawn on past the last bar, out to the price scale. */
  extend?: boolean;
  /** Resistance (built from highs, broken by a close above) or support (built from lows, broken by a close below). */
  side?: 'resistance' | 'support';
  /** What is written beside it: how many swings mark a level that is one now. */
  title: string;
  marks?: LevelMark[];
}

/** The most levels drawn: the newest, since a long history holds hundreds and the chart must stay readable. */
const MAX_LEVELS = 60;
/** A level that was one for fewer bars than this is a flicker, not a level. */
const MIN_BARS = 3;

interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

/** Worked out once per set of bars and settings: a live tick that only moves the last bar does not change the levels. */
const cache = new Map<string, LevelOverlay[]>();

/**
 * The levels the breakout and near-level rules detect, as they stood bar by bar, drawn flat from the first
 * swing each is made of to the last bar it was a level on, only the swings that make a drawn level as dots, each
 * numbered in the order of its level's touches (1, 2, 3...) above a high and below a low, and an arrow on every bar that closes through
 * a level (up through one, down through one). The same detection the rules use (`levelTracks`), not a second one.
 */
export function keyLevelOverlays(bars: readonly Bar[], params: Record<string, number>, id: string): LevelOverlay[] {
  const settings = {
    strength: params.strength ?? 5,
    touches: params.touches ?? 3,
    tolerancePct: params.tolerancePct ?? 1,
    bars: params.lookback ?? 120,
  };
  // Which bars these are: their number and ends say little (every stock on an exchange has the same dates), so the
  // prices count too. Two symbols with the same dates must not be given each other's levels.
  let checksum = 0;
  for (let i = 0; i < bars.length; i++) checksum += (i + 1) * (bars[i]!.high * 3 + bars[i]!.low * 7 + bars[i]!.close);
  const key = `${id}|${bars.length}|${bars[0]?.time}|${bars[bars.length - 1]?.time}|${checksum}|${settings.strength}|${settings.touches}|${settings.tolerancePct}|${settings.bars}`;
  const held = cache.get(key);
  if (held) return held;

  const n = bars.length;
  const { tracks, breaks } = levelTracks(
    bars.map((bar) => ({ ...bar, volume: bar.volume ?? 0 })),
    settings,
  );
  const out: LevelOverlay[] = [];
  const kept = tracks.filter((track) => track.prices.length >= MIN_BARS).slice(-MAX_LEVELS);
  /** Swing bar -> the touch numbers it carries, one for each drawn level it is part of. */
  const highs = new Map<number, number[]>();
  const lows = new Map<number, number[]>();
  kept.forEach((track, index) => {
    // A level's role: a resistance is broken by a close above it and becomes a support from there on; a support is broken by a close
    // below it and becomes a resistance. Each role is drawn in its own colour, from the bar that changed it, and the line runs on to the
    // last bar, and out to the price scale.
    const broke = (role: 'resistance' | 'support', close: number) => (role === 'resistance' ? close > track.price : close < track.price);
    let role: 'resistance' | 'support' = track.swings.filter((swing) => swing.side === 'high').length * 2 >= track.swings.length ? 'resistance' : 'support';
    const segments: Array<{ side: 'resistance' | 'support'; from: number; to: number }> = [];
    let segmentFrom = track.from;
    for (let i = track.from; i < n; i++) {
      if (!broke(role, bars[i]!.close)) continue;
      // The breaking bar closes both segments, so the two colours meet with no gap.
      segments.push({ side: role, from: segmentFrom, to: i });
      role = role === 'resistance' ? 'support' : 'resistance';
      segmentFrom = i;
    }
    segments.push({ side: role, from: segmentFrom, to: n - 1 });
    segments.forEach((segment, s) => {
      const values: (number | null)[] = new Array(n).fill(null);
      for (let i = segment.from; i <= segment.to; i++) values[i] = track.price;
      out.push({ key: `${id}-l${index}-${s}`, values, style: 'level', title: '', extend: s === segments.length - 1, side: segment.side });
    });
    // Each swing a level is made of is numbered in the order they came: the first touch, the second, the third.
    [...track.swings]
      .sort((a, b) => a.index - b.index)
      .forEach((m, order) => {
        const numbers = m.side === 'high' ? highs : lows;
        numbers.set(m.index, [...(numbers.get(m.index) ?? []), order + 1]);
      });
  });
  const swings = (touches: Map<number, number[]>, side: 'high' | 'low', suffix: string) => {
    const values: (number | null)[] = new Array(n).fill(null);
    for (const index of touches.keys()) values[index] = side === 'high' ? bars[index]!.high : bars[index]!.low;
    out.push({
      key: `${id}-${suffix}`,
      values,
      style: side === 'high' ? 'swing-high' : 'swing-low',
      title: '',
      // The number sits above a high and below a low, clear of the bar.
      marks: [...touches].map(([index, numbers]) => ({ index, kind: side === 'high' ? ('countHigh' as const) : ('countLow' as const), text: numbers.join('·') })),
    });
  };
  swings(highs, 'high', 'sh');
  swings(lows, 'low', 'sl');
  // The arrows ride on an invisible line through every close, which is what a marker needs to sit on.
  out.push({
    key: `${id}-breaks`,
    values: bars.map((bar) => bar.close),
    style: 'carrier',
    title: '',
    marks: breaks.map((b) => ({ index: b.index, kind: b.direction === 'above' ? ('breakUp' as const) : ('breakDown' as const), text: '' })),
  });

  if (cache.size > 24) cache.delete(cache.keys().next().value as string);
  cache.set(key, out);
  return out;
}

/** How a Key levels series is drawn: levels as thin dashed lines, swings as dots, none stretching the price scale. */
export function levelSeriesOptions(overlay: Pick<LevelOverlay, 'style' | 'title' | 'side'>): LineSeriesPartialOptions {
  const common: LineSeriesPartialOptions = {
    priceLineVisible: false,
    crosshairMarkerVisible: false,
    // A level from years ago must not squash today's candles into a corner.
    autoscaleInfoProvider: () => null,
  };
  if (overlay.style === 'level') {
    // Resistance in red, support in green, so a reader can tell which way a level holds.
    const color = overlay.side === 'resistance' ? '#ef4444' : overlay.side === 'support' ? '#22c55e' : '#f59e0b';
    return { ...common, color, lineWidth: 1, lineStyle: LineStyle.Dashed, lastValueVisible: false, title: '' };
  }
  if (overlay.style === 'carrier') return { ...common, lineVisible: false, lastValueVisible: false, title: '' };
  return {
    ...common,
    color: overlay.style === 'swing-high' ? '#f87171' : '#34d399',
    lineVisible: false,
    pointMarkersVisible: true,
    pointMarkersRadius: 2.5,
    lastValueVisible: false,
    title: '',
  };
}

/** The markers of an overlay: a count at the start of a level, an arrow on a bar that closes through one. */
export function levelMarkers(overlay: Pick<LevelOverlay, 'marks'>, timeOf: (index: number) => UTCTimestamp): SeriesMarker<Time>[] {
  return (overlay.marks ?? [])
    .map((mark): SeriesMarker<Time> =>
      mark.kind === 'countHigh'
        ? { time: timeOf(mark.index), position: 'aboveBar', shape: 'circle', color: '#f87171', size: 0.1, text: mark.text }
        : mark.kind === 'countLow'
          ? { time: timeOf(mark.index), position: 'belowBar', shape: 'circle', color: '#34d399', size: 0.1, text: mark.text }
          : mark.kind === 'breakUp'
            ? { time: timeOf(mark.index), position: 'belowBar', shape: 'arrowUp', color: '#22c55e', size: 1 }
            : { time: timeOf(mark.index), position: 'aboveBar', shape: 'arrowDown', color: '#ef4444', size: 1 },
    )
    .sort((a, b) => (a.time as number) - (b.time as number));
}

/** Puts an overlay's markers on its series, one plugin per series, made once and updated after. */
export function syncLevelMarkers(
  plugins: Map<string, { series: ISeriesApi<'Line'>; plugin: ISeriesMarkersPluginApi<Time> }>,
  key: string,
  series: ISeriesApi<'Line'>,
  overlay: Pick<LevelOverlay, 'marks'>,
  timeOf: (index: number) => UTCTimestamp,
): void {
  let held = plugins.get(key);
  // A chart rebuilt (a new bar style, a new theme) makes new series: markers kept for the old one would go nowhere.
  if (held && held.series !== series) {
    plugins.delete(key);
    held = undefined;
  }
  if (!overlay.marks || overlay.marks.length === 0) {
    held?.plugin.setMarkers([]);
    return;
  }
  if (!held) {
    held = { series, plugin: createSeriesMarkers(series, []) };
    plugins.set(key, held);
  }
  held.plugin.setMarkers(levelMarkers(overlay, timeOf));
}
