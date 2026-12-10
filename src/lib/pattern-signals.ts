import type { Candle, Interval } from '@stocky/core';
import type { PatternKind, PatternSettings, StagedPattern } from '@stocky/db/pure';

/** A swing of a formation, at the bar time it sits on. */
export interface TimedSwing {
  time: number;
  price: number;
  isHigh: boolean;
}

/** A formation as a signal keeps it: the staged pattern the detector drew, its swings by time, and when it broke out. */
export interface SignalPattern {
  pattern: StagedPattern;
  swings: TimedSwing[];
  /** The bar time of the first break, when the formation was confirmed; null otherwise. */
  confirmedAt: number | null;
}

/** The AI model's judgement of one signal: whether it judged the formation real, and how sure it was (0 to 1). */
export interface SignalJudgement {
  passed: boolean;
  confidence: number;
  model: string;
  askedAt: number;
  /**
   * An administrators' trial: the probability the model gave when it was also shown a picture of the chart. Shown beside the verdict to
   * compare; it decides nothing. Null or left out when the picture was not asked about.
   */
  chartConfidence?: number | null;
}

/** A signal saved from the explorer, as the pages read it. */
export interface SavedSignal {
  id: string;
  detectorRef: string;
  detectorName: string;
  kind: PatternKind;
  settings: PatternSettings;
  symbolId: string;
  interval: Interval;
  recognisedAt: number;
  pattern: SignalPattern;
  judgement: SignalJudgement | null;
  createdAt: number;
}

/** One signal an exploration found, before it is saved. */
export interface ExploredSignal {
  symbolId: string;
  recognisedAt: number;
  confirmedAt: number | null;
  pattern: StagedPattern;
  swings: TimedSwing[];
}

/** What the gateway answers for an exploration. */
export interface PatternExploreResponse {
  signals: ExploredSignal[];
  symbolCount: number;
  skipped: string[];
  truncated: boolean;
  incomplete: boolean;
  shortHistory: number;
  from: number;
  to: number;
  ranAt: number;
  /** The company name of each stock found, by symbol id. */
  names: Record<string, string>;
}

/** A judgement at or above this probability counts as passed. */
export const JEV_PASS_THRESHOLD = 0.5;

/** The most recent bars a signal's chart and its judgement are read from. */
export const SIGNAL_CANDLE_LIMIT = 2000;

/** The English name of each pattern kind, as the AI model is asked about it. */
export const PATTERN_KIND_LABELS: Record<PatternKind, string> = {
  rectangle: 'rectangle (consolidation between flat support and resistance)',
  ascendingTriangle: 'ascending triangle (flat resistance, rising lows)',
  descendingTriangle: 'descending triangle (flat support, falling highs)',
  headShoulders: 'head and shoulders top (a higher middle swing between two lower ones, then a neckline break down)',
  inverseHeadShoulders: 'inverse head and shoulders (a lower middle swing between two higher ones, then a neckline break up)',
  doubleTop: 'double top (two swing highs at about the same price, then a break down)',
  doubleBottom: 'double bottom (two swing lows at about the same price, then a break up)',
};

/** Whether a judgement counts as passed: its probability reaches the threshold. */
export function judgementPassed(confidence: number): boolean {
  return confidence >= JEV_PASS_THRESHOLD;
}

/** How the judged signals in a list did: how many were asked about, how many passed, and the share of the asked that passed. */
export function summarizeJudgements(signals: readonly Pick<SavedSignal, 'judgement'>[]): {
  total: number;
  asked: number;
  passed: number;
  percent: number | null;
} {
  const asked = signals.filter((signal) => signal.judgement !== null).length;
  const passed = signals.filter((signal) => signal.judgement?.passed === true).length;
  return { total: signals.length, asked, passed, percent: asked === 0 ? null : Math.round((passed / asked) * 100) };
}

/** A number rounded to two decimals, for the facts the model is given. */
const round2 = (value: number): number => Math.round(value * 100) / 100;

/** The mean volume of the bars before index `end` (up to `count` of them), or null when there are none. */
function meanVolumeBefore(bars: readonly Candle[], end: number, count = 20): number | null {
  const from = Math.max(0, end - count);
  if (end <= from) return null;
  let total = 0;
  for (let i = from; i < end; i++) total += bars[i]!.volume;
  return total / (end - from);
}

/**
 * The bars a signal is judged on: up to `lookbackBars` of them, ending at the bar it was recognised on. Null when the bars do not hold
 * that bar. The bars the model reads and the chart picture it may be shown are both this window, so the two show the same thing.
 */
export function judgementWindow(bars: readonly Candle[], recognisedAt: number, lookbackBars: number): { at: number; window: Candle[] } | null {
  const at = bars.findIndex((bar) => bar.time === recognisedAt);
  if (at < 0) return null;
  return { at, window: bars.slice(Math.max(0, at - lookbackBars + 1), at + 1) };
}

/**
 * What the AI model is given to judge one signal: the swings and the bars leading to its recognition, and the facts about
 * price and volume that code works out (the model is poor at arithmetic, so the numbers are computed here). Null when the
 * bars do not hold the recognition bar.
 *
 * Nothing after the recognition bar is given: not the detector's stage (forming, confirmed or expired, which it reads from the
 * bars that came later) and not the break or its volume. The model judges the formation as a reader would have seen it that day,
 * so a later break cannot make it pass in hindsight.
 */
export function buildJudgementState(input: {
  symbolId: string;
  interval: Interval;
  detectorName: string;
  kind: PatternKind;
  signal: SignalPattern;
  recognisedAt: number;
  bars: readonly Candle[];
  lookbackBars: number;
}): Record<string, unknown> | null {
  const { bars, signal, recognisedAt } = input;
  const found = judgementWindow(bars, recognisedAt, input.lookbackBars);
  if (!found) return null;
  const { at, window } = found;
  const volumeAt = new Map(bars.map((bar) => [bar.time, bar.volume]));
  const recognisedVolume = bars[at]!.volume;
  const recognisedAverage = meanVolumeBefore(bars, at);

  return {
    instrument: input.symbolId,
    timeframe: input.interval,
    detector: { name: input.detectorName, pattern: PATTERN_KIND_LABELS[input.kind] },
    facts: {
      swingCount: signal.swings.length,
      formationHeightPercent: round2((signal.pattern.height / bars[at]!.close) * 100),
      recognitionVolumeVsAverage: recognisedAverage ? round2(recognisedVolume / recognisedAverage) : null,
    },
    swings: signal.swings.map((swing) => ({
      time: new Date(swing.time).toISOString(),
      type: swing.isHigh ? 'high' : 'low',
      price: swing.price,
      volume: volumeAt.get(swing.time) ?? null,
    })),
    bars: window.map((bar) => ({
      time: new Date(bar.time).toISOString(),
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
      volume: bar.volume,
    })),
  };
}

/** Where the chart picture sits in the state of its own request: the state holds the picture and nothing else. */
export const CHART_STATE_KEY = 'chart';

/**
 * The same question asked over a picture of the chart alone, in a request of its own whose state is only the picture (`chart`), so the
 * answer says what the picture shows and is not read off the bars. The picture is framed on the formation, ending at its recognition.
 */
export function chartJudgementQuestion(kind: PatternKind): string {
  return `\`${CHART_STATE_KEY}\` is a candlestick chart of a candidate ${PATTERN_KIND_LABELS[kind]}, oldest bar on the left and the last bar the one it was recognised on: green candles closed higher than they opened, red ones lower, volume is drawn along the bottom, and the blue line joins the swings the detector found. Does the price action in \`${CHART_STATE_KEY}\` form a completed ${PATTERN_KIND_LABELS[kind]} at its last swing?`;
}

/**
 * Summed over the signals asked about with the chart's picture too: how many there were, and on how many the picture's answer fell on
 * the same side of the pass threshold as the verdict. Null when no signal has a picture's answer.
 */
export function summarizeChartTrial(signals: readonly Pick<SavedSignal, 'judgement'>[]): { compared: number; agreed: number } | null {
  const compared = signals.filter((signal) => typeof signal.judgement?.chartConfidence === 'number');
  if (compared.length === 0) return null;
  const agreed = compared.filter((signal) => judgementPassed(signal.judgement!.chartConfidence!) === signal.judgement!.passed).length;
  return { compared: compared.length, agreed };
}

/** The yes/no question asked about one signal's state. */
export function judgementQuestion(kind: PatternKind): string {
  return `The state holds the swings and recent bars of a candidate ${PATTERN_KIND_LABELS[kind]}, with computed facts about its price and volume. Does the price action in the state form a completed ${PATTERN_KIND_LABELS[kind]} at its last swing? Answer from the swings and bars in the state only.`;
}
