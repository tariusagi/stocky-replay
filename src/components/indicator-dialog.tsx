'use client';

import { ColourSwatch, OpacitySlider } from './colour-swatch-field';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_LINE_DASH,
  DEFAULT_LINE_WIDTH,
  type IndicatorInstance,
  type IndicatorStyle,
  LINE_DASHES,
  LINE_WIDTHS,
  type LineDash,
  RSI_ZONE_COLORS,
  defaultRsiLevels,
  formatLevels,
  parseLevels,
  type ParamsProblem,
  hasLineStyle,
  indicatorDefinition,
  paramsError,
  sanitizeStyle,
  VN_AVERAGE_MAX_PERIOD,
  VN_AVERAGE_TYPES,
  type ResolvedVnAverage,
  type VnAverageType,
  vnAverages,
  vnAverageStyle,
} from '@/lib/indicators';
import { STRONG_BAR_COLORS } from '@/lib/strong-bar';
import { TIMEFRAME_GROUPS, type TimeframeGroup, normalizeVisible } from '@/lib/visibility';

interface IndicatorDialogProps {
  /** The indicator being edited; null keeps the dialog closed. */
  indicator: IndicatorInstance | null;
  /** The colour the indicator is drawn in when its style names none, so the dialog can show what the reader sees now. */
  fallbackColor?: string;
  onApply: (id: string, params: Record<string, number>, style: IndicatorStyle | undefined, visible: TimeframeGroup[] | undefined) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
}

/** What is wrong with the VN-Index pane's averages' lengths, or null when all are whole numbers of bars in range. */
function averagesProblem(list: readonly ResolvedVnAverage[]): ParamsProblem | null {
  for (const average of list) {
    if (!Number.isFinite(average.period)) return { code: 'notNumber', param: 'period' };
    if (!Number.isInteger(average.period)) return { code: 'notInteger', param: 'period' };
    if (average.period < 1 || average.period > VN_AVERAGE_MAX_PERIOD) return { code: 'outOfRange', param: 'period', min: 1, max: VN_AVERAGE_MAX_PERIOD };
  }
  return null;
}

/**
 * Edits an indicator: its parameters and, for the indicators drawn as one line, its colour, thickness and line style. Apply keeps
 * what is on the dialog and closes it; Cancel drops it and closes; Reset puts the defaults back on the dialog without closing it;
 * Remove takes the indicator off the chart and closes. Built on the native `<dialog>` for focus trapping and Escape to close.
 */
export function IndicatorDialog({ indicator, fallbackColor = '#8b5cf6', onApply, onRemove, onClose }: IndicatorDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<ParamsProblem | null>(null);
  // The line: what is on the dialog, and which parts the reader has touched, so a part they left alone keeps what the indicator
  // had (a colour it was never given stays "the chart's choice" rather than being frozen as a colour).
  const [color, setColor] = useState(fallbackColor);
  const [width, setWidth] = useState<number>(DEFAULT_LINE_WIDTH);
  const [dash, setDash] = useState<LineDash>(DEFAULT_LINE_DASH);
  const [touched, setTouched] = useState({ color: false, width: false, dash: false });
  const [cleared, setCleared] = useState(false);
  // Which timeframes it is drawn on, and which of the two tabs of the dialog is showing.
  const [groups, setGroups] = useState<TimeframeGroup[]>([...TIMEFRAME_GROUPS]);
  const [tab, setTab] = useState<'look' | 'visibility'>('look');
  const vis = useTranslations('Visibility');
  // The RSI's levels, as the text they are edited in, and the colours of its two zones.
  const [levelsText, setLevelsText] = useState('');
  const [lowColor, setLowColor] = useState<string>(RSI_ZONE_COLORS.low);
  const [highColor, setHighColor] = useState<string>(RSI_ZONE_COLORS.high);
  // The strong bar's colours for a rising bar and a falling one.
  const [strongUp, setStrongUp] = useState<string>(STRONG_BAR_COLORS.up);
  const [strongDown, setStrongDown] = useState<string>(STRONG_BAR_COLORS.down);
  // The VN-Index pane's three averages: each one's type, colour, thickness and whether it is drawn.
  const [averages, setAverages] = useState<ResolvedVnAverage[]>(() => vnAverages(undefined));
  const t = useTranslations('IndicatorDialog');
  const names = useTranslations('Indicators');
  const paramLabel = useTranslations('IndicatorParams');

  const definition = indicator ? indicatorDefinition(indicator.kind) : null;
  const styled = indicator ? hasLineStyle(indicator.kind) : false;
  const vnindex = indicator?.kind === 'vnindex';

  // Load the indicator's current values each time the dialog opens on one.
  useEffect(() => {
    if (!indicator) return;
    setValues(Object.fromEntries(Object.entries(indicator.params).map(([k, v]) => [k, String(v)])));
    setError(null);
    setColor(indicator.style?.color ?? fallbackColor);
    setWidth(indicator.style?.width ?? DEFAULT_LINE_WIDTH);
    setDash(indicator.style?.dash ?? DEFAULT_LINE_DASH);
    setTouched({ color: false, width: false, dash: false });
    setCleared(false);
    setGroups(indicator.visible ?? [...TIMEFRAME_GROUPS]);
    setTab('look');
    setLevelsText(formatLevels(indicator.style?.levels ?? defaultRsiLevels(indicator.params)));
    setLowColor(indicator.style?.lowColor ?? RSI_ZONE_COLORS.low);
    setHighColor(indicator.style?.highColor ?? RSI_ZONE_COLORS.high);
    setStrongUp(indicator.style?.upColor ?? STRONG_BAR_COLORS.up);
    setStrongDown(indicator.style?.downColor ?? STRONG_BAR_COLORS.down);
    setAverages(vnAverages(indicator.style));
    // Opened on an indicator: its colour is what it is drawn in now, which does not change under the dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indicator]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (indicator && !dialog.open) dialog.showModal();
    else if (!indicator && dialog.open) dialog.close();
  }, [indicator]);

  /** The style to keep: what the reader changed on the dialog, over what the indicator had (nothing, after a reset). */
  function chosenStyle(params: Record<string, number>, levels: number[] | null): IndicatorStyle | undefined {
    if (indicator?.kind === 'vnindex') return vnAverageStyle(averages);
    if (indicator?.kind === 'strongBar') {
      return sanitizeStyle({
        upColor: strongUp !== STRONG_BAR_COLORS.up ? strongUp : undefined,
        downColor: strongDown !== STRONG_BAR_COLORS.down ? strongDown : undefined,
      });
    }
    if (!indicator || !styled) return undefined;
    const base = cleared ? undefined : indicator.style;
    const rsi = indicator.kind === 'rsi';
    // The RSI's levels are kept only when they are not the ones it has anyway, and a zone colour only when it is not the default.
    const kept = rsi && levels && formatLevels(levels) !== formatLevels(defaultRsiLevels(params)) ? levels : undefined;
    return sanitizeStyle({
      color: touched.color ? color : base?.color,
      width: touched.width ? width : base?.width,
      dash: touched.dash ? dash : base?.dash,
      levels: kept,
      lowColor: rsi && lowColor !== RSI_ZONE_COLORS.low ? lowColor : undefined,
      highColor: rsi && highColor !== RSI_ZONE_COLORS.high ? highColor : undefined,
    });
  }

  function apply(event: React.FormEvent): void {
    event.preventDefault();
    if (!indicator || !definition) return;
    if (indicator.kind === 'vnindex') {
      const problem = averagesProblem(averages);
      if (problem) {
        setError(problem);
        return;
      }
    }
    const params = Object.fromEntries(
      definition.params.map((spec) => [spec.key, Number((values[spec.key] ?? '').trim() || Number.NaN)]),
    );
    const problem = paramsError(indicator.kind, params);
    if (problem) {
      setError(problem);
      return;
    }
    const levels = indicator.kind === 'rsi' ? parseLevels(levelsText) : null;
    if (indicator.kind === 'rsi' && levels === null) {
      setError({ code: 'badLevels' });
      return;
    }
    onApply(indicator.id, params, chosenStyle(params, levels), normalizeVisible(groups));
  }

  /** Back to the defaults, on the dialog only: nothing is kept until Apply, and the dialog stays open. */
  function resetToDefaults(): void {
    if (!definition) return;
    setValues(Object.fromEntries(definition.params.map((p) => [p.key, String(p.default)])));
    setError(null);
    setColor(fallbackColor);
    setWidth(DEFAULT_LINE_WIDTH);
    setDash(DEFAULT_LINE_DASH);
    setTouched({ color: false, width: false, dash: false });
    setCleared(true);
    setGroups([...TIMEFRAME_GROUPS]);
    setLevelsText(formatLevels(defaultRsiLevels(Object.fromEntries(definition.params.map((p) => [p.key, p.default])))));
    setLowColor(RSI_ZONE_COLORS.low);
    setHighColor(RSI_ZONE_COLORS.high);
    setStrongUp(STRONG_BAR_COLORS.up);
    setStrongDown(STRONG_BAR_COLORS.down);
    setAverages(vnAverages(undefined));
  }

  /** Changes one of the VN-Index pane's averages on the dialog only; nothing is kept until Apply. */
  function setAverage(index: number, change: Partial<ResolvedVnAverage>): void {
    setAverages((current) => current.map((average, i) => (i === index ? { ...average, ...change } : average)));
  }

  const choose = {
    color: (next: string) => {
      setColor(next);
      setTouched((previous) => ({ ...previous, color: true }));
    },
    width: (next: number) => {
      setWidth(next);
      setTouched((previous) => ({ ...previous, width: true }));
    },
    dash: (next: LineDash) => {
      setDash(next);
      setTouched((previous) => ({ ...previous, dash: true }));
    },
  };

  const chip = (active: boolean) =>
    `rounded-inner border px-3 py-1.5 text-[12px] transition-colors ${
      active ? 'border-primary bg-primary-soft text-primary' : 'border-border-subtle text-text-muted hover:border-border-strong hover:text-text'
    }`;

  return (
    <dialog
      ref={dialogRef}
      onClose={() => {
        if (indicator) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      aria-labelledby="indicator-dialog-title"
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(400px,calc(100vw-32px))] overflow-y-auto rounded-card border border-border-subtle bg-surface p-0 text-text shadow-2xl backdrop:bg-black/60"
    >
      {definition && (
        // noValidate: apply() explains every problem in the dialog's own words,
        // including rules the browser cannot check, like MACD's fast < slow.
        <form onSubmit={apply} noValidate className="p-5">
          <h2 id="indicator-dialog-title" className="text-[16px] font-semibold">
            {names(`${definition.kind}.name`)}
          </h2>
          <p className="mt-1 text-[12px] leading-relaxed text-text-muted">
            {names(`${definition.kind}.description`)}
          </p>

          <div className="mt-4 flex gap-1.5 border-b border-border-subtle pb-3" role="tablist">
            {(['look', 'visibility'] as const).map((name) => (
              <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)} className={chip(tab === name)}>
                {name === 'look' ? vis('tabLook') : vis('tabVisibility')}
              </button>
            ))}
          </div>

          <div hidden={tab !== 'look'}>

          {vnindex ? (
            <div className="mt-4 space-y-3">
              {averages.map((average, index) => (
                <fieldset key={index} className="space-y-2.5 rounded-inner border border-border-subtle p-3">
                  <legend className="px-1 text-[12px] font-medium text-text-muted">{t('vnAverage', { number: index + 1 })}</legend>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <label className="flex items-center gap-2 text-[12px] text-text-muted">
                      {paramLabel('period')}
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={VN_AVERAGE_MAX_PERIOD}
                        step={1}
                        value={Number.isFinite(average.period) ? average.period : ''}
                        onChange={(event) => {
                          setAverage(index, { period: event.target.value === '' ? Number.NaN : Number(event.target.value) });
                          setError(null);
                        }}
                        className="tabular h-[34px] w-20 rounded-inner border border-border-subtle bg-surface px-2 text-[13px] text-text outline-none focus:border-primary"
                      />
                      <span className="text-text-subtle">1–{VN_AVERAGE_MAX_PERIOD}</span>
                    </label>
                    <div className="flex gap-1.5" role="radiogroup" aria-label={t('averageType')}>
                      {VN_AVERAGE_TYPES.map((type: VnAverageType) => (
                        <button
                          key={type}
                          type="button"
                          role="radio"
                          aria-checked={average.type === type}
                          onClick={() => setAverage(index, { type })}
                          className={chip(average.type === type)}
                        >
                          {t(type)}
                        </button>
                      ))}
                    </div>
                    <label className="flex items-center gap-2 text-[13px]">
                      <input
                        type="checkbox"
                        checked={!average.hidden}
                        onChange={(event) => setAverage(index, { hidden: !event.target.checked })}
                        className="h-4 w-4 accent-[var(--primary)]"
                      />
                      {t('show')}
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <span className="flex items-center gap-2 text-[12px] text-text-muted">
                      {t('color')}
                      <ColourSwatch value={average.color} label={t('color')} onChange={(next) => setAverage(index, { color: next })} />
                    </span>
                    <div className="flex gap-1.5" role="radiogroup" aria-label={t('thickness')}>
                      {LINE_WIDTHS.map((option) => (
                        <button
                          key={option}
                          type="button"
                          role="radio"
                          aria-checked={average.width === option}
                          onClick={() => setAverage(index, { width: option })}
                          className={`${chip(average.width === option)} flex w-14 items-center justify-center`}
                        >
                          <span className="block w-8 rounded-full bg-current" style={{ height: option }} aria-hidden="true" />
                          <span className="sr-only">{option}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </fieldset>
              ))}
            </div>
          ) : definition.params.length === 0 ? (
            !styled && (
              <p className="mt-4 rounded-inner bg-bg px-3 py-2.5 text-[13px] text-text-muted">
                {t('noSettings')}
              </p>
            )
          ) : (
            <div className="mt-4 space-y-3">
              {definition.params.map((spec, index) =>
                spec.choices ? (
                  // A pick from a short list, kept as the position of the choice.
                  <div key={spec.key}>
                    <span className="mb-1 block text-[12px] font-medium text-text-muted">{paramLabel(spec.key)}</span>
                    <div className="flex gap-1.5" role="radiogroup" aria-label={paramLabel(spec.key)}>
                      {spec.choices.map((choice, position) => (
                        <button
                          key={choice}
                          type="button"
                          role="radio"
                          aria-checked={Number(values[spec.key] ?? spec.default) === position}
                          onClick={() => {
                            setValues((previous) => ({ ...previous, [spec.key]: String(position) }));
                            setError(null);
                          }}
                          className={chip(Number(values[spec.key] ?? spec.default) === position)}
                        >
                          {t(choice)}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : spec.toggle ? (
                  // A yes/no setting, kept as 1 or 0 like the numbers are.
                  <label key={spec.key} className="flex items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      checked={(values[spec.key] ?? String(spec.default)) !== '0'}
                      onChange={(event) => {
                        setValues((previous) => ({ ...previous, [spec.key]: event.target.checked ? '1' : '0' }));
                        setError(null);
                      }}
                      className="h-4 w-4 accent-[var(--primary)]"
                    />
                    {paramLabel(spec.key)}
                  </label>
                ) : spec.key === 'opacity' ? (
                  <OpacitySlider
                    key={spec.key}
                    label={paramLabel(spec.key)}
                    value={Number(values[spec.key] ?? spec.default)}
                    min={spec.min}
                    max={spec.max}
                    colour={color}
                    onChange={(next) => {
                      setValues((previous) => ({ ...previous, [spec.key]: String(next) }));
                      setError(null);
                    }}
                  />
                ) : (
                <label key={spec.key} className="block">
                  <span className="mb-1 flex justify-between text-[12px] font-medium text-text-muted">
                    {paramLabel(spec.key)}
                    <span className="font-normal text-text-subtle">
                      {spec.min}–{spec.max}
                    </span>
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min={spec.min}
                    max={spec.max}
                    step={spec.step}
                    value={values[spec.key] ?? ''}
                    // The first field gets focus, so the dialog is ready to type into.
                    autoFocus={index === 0}
                    onChange={(event) => {
                      setValues((previous) => ({ ...previous, [spec.key]: event.target.value }));
                      setError(null);
                    }}
                    className="tabular h-[38px] w-full rounded-inner border border-border-subtle bg-surface px-3 text-[14px] outline-none focus:border-primary"
                  />
                </label>
                ),
              )}
            </div>
          )}

          {indicator?.kind === 'rsi' && (
            <div className="mt-4 space-y-3 border-t border-border-subtle pt-4">
              <label className="block">
                <span className="mb-1 flex justify-between text-[12px] font-medium text-text-muted">
                  {t('levels')}
                  <span className="font-normal text-text-subtle">{t('levelsHint')}</span>
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={levelsText}
                  placeholder="30,50,70"
                  onChange={(event) => {
                    setLevelsText(event.target.value);
                    setError(null);
                  }}
                  className="tabular h-[38px] w-full rounded-inner border border-border-subtle bg-surface px-3 text-[14px] outline-none focus:border-primary"
                />
              </label>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[12px] text-text-muted">
                <span className="flex items-center gap-2">
                  <ColourSwatch value={lowColor} label={t('oversoldZone')} onChange={setLowColor} />
                  {t('oversoldZone')}
                </span>
                <span className="flex items-center gap-2">
                  <ColourSwatch value={highColor} label={t('overboughtZone')} onChange={setHighColor} />
                  {t('overboughtZone')}
                </span>
              </div>
            </div>
          )}

          {indicator?.kind === 'strongBar' && (
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border-subtle pt-4 text-[12px] text-text-muted">
              <span className="flex items-center gap-2">
                <ColourSwatch value={strongUp} label={t('strongUpColor')} onChange={setStrongUp} />
                {t('strongUpColor')}
              </span>
              <span className="flex items-center gap-2">
                <ColourSwatch value={strongDown} label={t('strongDownColor')} onChange={setStrongDown} />
                {t('strongDownColor')}
              </span>
            </div>
          )}

          {styled && (
            <fieldset className="mt-4 space-y-3 border-t border-border-subtle pt-4">
              <legend className="sr-only">{t('line')}</legend>
              <div>
                <span className="mb-1.5 block text-[12px] font-medium text-text-muted">{t('color')}</span>
                <ColourSwatch value={color} label={t('color')} onChange={choose.color} />
              </div>
              <div>
                <span className="mb-1.5 block text-[12px] font-medium text-text-muted">{t('thickness')}</span>
                <div className="flex gap-1.5" role="radiogroup" aria-label={t('thickness')}>
                  {LINE_WIDTHS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={width === option}
                      onClick={() => choose.width(option)}
                      className={`${chip(width === option)} flex w-14 items-center justify-center`}
                    >
                      <span className="block w-8 rounded-full bg-current" style={{ height: option }} aria-hidden="true" />
                      <span className="sr-only">{option}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="mb-1.5 block text-[12px] font-medium text-text-muted">{t('lineStyle')}</span>
                <div className="flex gap-1.5" role="radiogroup" aria-label={t('lineStyle')}>
                  {LINE_DASHES.map((option) => (
                    <button
                      key={option}
                      type="button"
                      role="radio"
                      aria-checked={dash === option}
                      onClick={() => choose.dash(option)}
                      className={chip(dash === option)}
                    >
                      {t(option)}
                    </button>
                  ))}
                </div>
              </div>
            </fieldset>
          )}

          </div>

          <div hidden={tab !== 'visibility'} className="mt-4 space-y-2">
            <p className="text-[12px] leading-relaxed text-text-muted">{vis('hint')}</p>
            {TIMEFRAME_GROUPS.map((group) => (
              <label key={group} className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={groups.includes(group)}
                  onChange={() => setGroups((current) => (current.includes(group) ? current.filter((g) => g !== group) : [...current, group]))}
                  className="h-3.5 w-3.5 accent-[var(--primary)]"
                />
                {vis(group)}
              </label>
            ))}
          </div>

          {error && (
            <p role="alert" className="mt-3 rounded-inner border border-down/30 bg-down-soft px-3 py-2 text-[12px] text-down">
              {error.code === 'fastNotShorter' || error.code === 'oversoldNotBelow' || error.code === 'badLevels'
                ? t(error.code)
                : error.code === 'outOfRange'
                  ? t('outOfRange', { param: paramLabel(error.param), min: error.min, max: error.max })
                  : t(error.code, { param: paramLabel(error.param) })}
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {/* Every chart has its volume: it can be hidden or put in a pane, not removed. */}
            {indicator?.kind !== 'volume' && (
              <button
                type="button"
                onClick={() => indicator && onRemove(indicator.id)}
                className="rounded-inner border border-down/40 px-4 py-2 text-[13px] font-medium text-down transition-colors hover:bg-down-soft"
              >
                {t('remove')}
              </button>
            )}
            <span className="flex-1" />
            <button
              type="button"
              onClick={resetToDefaults}
              className="rounded-inner border border-border-subtle px-4 py-2 text-[13px] font-medium transition-colors hover:border-border-strong"
            >
              {t('reset')}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-inner border border-border-subtle px-4 py-2 text-[13px] font-medium transition-colors hover:border-border-strong"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              className="rounded-inner bg-primary px-4 py-2 text-[13px] font-medium text-primary-fg hover:bg-primary-hover"
            >
              {t('apply')}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
