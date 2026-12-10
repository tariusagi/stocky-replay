'use client';

import { OpacitySlider } from './colour-swatch-field';
import { useTranslations } from 'next-intl';
import { NOTE_ALIGN_H, NOTE_ALIGN_V, type NoteAlignH, type NoteAlignV } from '@/lib/shape-geometry';
import { useEffect, useRef, useState } from 'react';
import { type Drawing, type DrawingStyle, sanitizeNoteText } from '@/lib/drawings';
import {
  PROFILE_WIDTH_DEFAULT,
  PROFILE_WIDTH_MAX,
  PROFILE_WIDTH_MIN,
  defaultFillOpacity,
  fieldsOf,
  formatDrawingLevels,
  parseDrawingLevels,
  profileWidthOf,
  retracementPercents,
} from '@/lib/drawing-style';
import { DEFAULT_REWARD_RATIO, MAX_REWARD_RATIO, MIN_REWARD_RATIO, POSITION_COLORS, rewardRatioOf } from '@/lib/position-drawing';
import { TIMEFRAME_GROUPS, type TimeframeGroup, normalizeVisible } from '@/lib/visibility';

interface DrawingDialogProps {
  /** The drawing being edited; null keeps the dialog closed. */
  drawing: Drawing | null;
  /** The colour a drawing is drawn in when its style names none, so the dialog shows what the reader sees now. */
  fallbackColor: string;
  /** Whether this chart can set price alerts, so a long or short position offers its "Set alerts" setting. */
  alertsAvailable?: boolean;
  onApply: (drawing: Drawing) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
}

const TITLE_KEY = {
  trend: 'trendLine',
  ray: 'trendRay',
  level: 'keyLevel',
  measure: 'priceMeasure',
  timemeasure: 'timeMeasure',
  frvp: 'rangeProfile',
  avwap: 'anchoredVwap',
  rect: 'rectangle',
  circle: 'circle',
  arc: 'arc',
  fib: 'fibonacci',
  note: 'textNote',
  long: 'longPosition',
  short: 'shortPosition',
} as const;

const DASHES = ['solid', 'dashed', 'dotted'] as const;

/**
 * Edits a drawing's look: its line (colour, thickness, style, opacity), its background (colour, opacity), its words (size, colour,
 * opacity), a note's text, and a retracement's levels and labels. Only the parts the drawing has are shown. Apply keeps what is on
 * the dialog; Reset puts the defaults back on it; Remove takes the drawing off the chart. Built on the native `<dialog>`.
 */
export function DrawingDialog({ drawing, fallbackColor, alertsAvailable = false, onApply, onRemove, onClose }: DrawingDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const t = useTranslations('DrawingDialog');
  const names = useTranslations('Chart');
  const [width, setWidth] = useState(1);
  const [dash, setDash] = useState<'solid' | 'dashed' | 'dotted'>('solid');
  const [opacity, setOpacity] = useState(100);
  const [fillOpacity, setFillOpacity] = useState(0);
  const [textSize, setTextSize] = useState(11);
  const [textOpacity, setTextOpacity] = useState(100);
  const [levelsText, setLevelsText] = useState('');
  const [showPrice, setShowPrice] = useState(true);
  const [showPercent, setShowPercent] = useState(true);
  const [profileWidth, setProfileWidth] = useState(PROFILE_WIDTH_DEFAULT);
  const [ratio, setRatio] = useState(DEFAULT_REWARD_RATIO);
  const [setAlerts, setSetAlerts] = useState(true);
  const [noteText, setNoteText] = useState('');
  const [alignH, setAlignH] = useState<NoteAlignH>('left');
  const [alignV, setAlignV] = useState<NoteAlignV>('middle');
  const [problem, setProblem] = useState<'noteEmpty' | 'badLevels' | 'badRatio' | null>(null);
  // Which timeframes it is drawn on, and which of the two tabs is showing.
  const [groups, setGroups] = useState<TimeframeGroup[]>([...TIMEFRAME_GROUPS]);
  const [tab, setTab] = useState<'look' | 'visibility'>('look');
  const vis = useTranslations('Visibility');

  const fields = drawing ? fieldsOf(drawing.kind) : null;

  // Each time it opens on a drawing, the dialog shows that drawing's look.
  useEffect(() => {
    if (!drawing) return;
    const style: DrawingStyle = drawing.style ?? {};
    setWidth(style.width ?? 1);
    setDash(style.dash ?? 'solid');
    setOpacity(style.opacity ?? 100);
    setFillOpacity(style.fillOpacity ?? defaultFillOpacity(drawing.kind));
    setTextSize(style.textSize ?? 11);
    setTextOpacity(style.textOpacity ?? 100);
    setLevelsText(formatDrawingLevels(retracementPercents(style)));
    setShowPrice(style.showPrice ?? true);
    setShowPercent(style.showPercent ?? true);
    setProfileWidth(profileWidthOf(style));
    setRatio(rewardRatioOf(style));
    setSetAlerts(style.setAlerts ?? true);
    setNoteText(drawing.text ?? '');
    setAlignH(style.noteAlignH ?? 'left');
    setAlignV(style.noteAlignV ?? 'middle');
    setProblem(null);
    setGroups(drawing.visible ?? [...TIMEFRAME_GROUPS]);
    setTab('look');
    // Opened on a drawing: what it shows now is what the dialog starts from.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (drawing && !dialog.open) dialog.showModal();
    else if (!drawing && dialog.open) dialog.close();
  }, [drawing]);

  function apply(event: React.FormEvent): void {
    event.preventDefault();
    if (!drawing || !fields) return;
    const style: DrawingStyle = {};
    if (fields.line) Object.assign(style, { width, dash, opacity });
    if (fields.fill) Object.assign(style, { fillOpacity });
    if (fields.text) Object.assign(style, { textSize, textOpacity });
    if (fields.levels) {
      const levels = parseDrawingLevels(levelsText);
      if (levels === null) {
        setProblem('badLevels');
        return;
      }
      Object.assign(style, { levels, showPrice, showPercent });
    }
    if (fields.profile) Object.assign(style, { profileWidth });
    if (fields.position) {
      const reward = Number(ratio);
      if (!Number.isFinite(reward) || reward < MIN_REWARD_RATIO || reward > MAX_REWARD_RATIO) {
        setProblem('badRatio');
        return;
      }
      Object.assign(style, { width, dash, fillOpacity, textSize, rewardRatio: reward, ...(alertsAvailable ? { setAlerts } : drawing.style?.setAlerts === undefined ? {} : { setAlerts: drawing.style.setAlerts }) });
    }
    if (fields.note) Object.assign(style, { noteAlignH: alignH, noteAlignV: alignV });
    // Every timeframe ticked is the same as none saved, so the visibility is only kept when some are not.
    const timeframes = normalizeVisible(groups);
    const { visible: _old, ...base } = drawing;
    let next: Drawing = { ...base, style, ...(timeframes ? { visible: timeframes } : {}) };
    if (fields.note) {
      const words = sanitizeNoteText(noteText);
      if (words === null) {
        setProblem('noteEmpty');
        return;
      }
      next = { ...next, text: words };
    }
    onApply(next);
  }

  /** The defaults back on the dialog, not applied: nothing changes until Apply, and the dialog stays open. */
  function resetToDefaults(): void {
    if (!drawing) return;
    setWidth(1);
    setDash('solid');
    setOpacity(100);
    setFillOpacity(defaultFillOpacity(drawing.kind));
    setTextSize(11);
    setTextOpacity(100);
    setLevelsText(formatDrawingLevels(retracementPercents(undefined)));
    setShowPrice(true);
    setShowPercent(true);
    setRatio(DEFAULT_REWARD_RATIO);
    setSetAlerts(true);
    setAlignH('left');
    setAlignV('middle');
    setProblem(null);
    setGroups([...TIMEFRAME_GROUPS]);
  }

  const chip = (active: boolean) =>
    `rounded-inner border px-3 py-1.5 text-[12px] transition-colors ${
      active ? 'border-primary bg-primary-soft text-primary' : 'border-border-subtle text-text-muted hover:border-border-strong hover:text-text'
    }`;
  const field = 'tabular h-[34px] w-full rounded-inner border border-border-subtle bg-surface px-3 text-[13px] outline-none focus:border-primary';
  const label = 'mb-1 block text-[12px] font-medium text-text-muted';

  return (
    <dialog
      ref={dialogRef}
      onClose={() => {
        if (drawing) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      aria-labelledby="drawing-dialog-title"
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(400px,calc(100vw-32px))] overflow-y-auto rounded-card border border-border-subtle bg-surface p-0 text-text shadow-2xl backdrop:bg-black/60"
    >
      {drawing && fields && (
        // noValidate: apply() explains each problem in the dialog's own words.
        <form onSubmit={apply} noValidate className="p-5">
          <h2 id="drawing-dialog-title" className="text-[16px] font-semibold">
            {names(TITLE_KEY[drawing.kind])}
          </h2>

          <div className="mt-4 flex gap-1.5 border-b border-border-subtle pb-3" role="tablist">
            {(['look', 'visibility'] as const).map((name) => (
              <button key={name} type="button" role="tab" aria-selected={tab === name} onClick={() => setTab(name)} className={chip(tab === name)}>
                {name === 'look' ? vis('tabLook') : vis('tabVisibility')}
              </button>
            ))}
          </div>

          <div hidden={tab !== 'look'}>
          {fields.note && (
            <label className="mt-4 block">
              <span className={label}>{t('noteText')}</span>
              <input type="text" value={noteText} maxLength={80} onChange={(event) => setNoteText(event.target.value)} className={field} />
            </label>
          )}
          {fields.note && (
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div>
                <span className={label}>{t('alignHorizontal')}</span>
                <div className="flex gap-1.5" role="radiogroup" aria-label={t('alignHorizontal')}>
                  {NOTE_ALIGN_H.map((option) => (
                    <button key={option} type="button" role="radio" aria-checked={alignH === option} onClick={() => setAlignH(option)} className={`${chip(alignH === option)} flex-1`}>
                      {t(`align${option[0]!.toUpperCase()}${option.slice(1)}` as 'alignLeft')}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className={label}>{t('alignVertical')}</span>
                <div className="flex gap-1.5" role="radiogroup" aria-label={t('alignVertical')}>
                  {NOTE_ALIGN_V.map((option) => (
                    <button key={option} type="button" role="radio" aria-checked={alignV === option} onClick={() => setAlignV(option)} className={`${chip(alignV === option)} flex-1`}>
                      {t(`align${option[0]!.toUpperCase()}${option.slice(1)}` as 'alignAbove')}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {fields.line && (
            <fieldset className="mt-4 space-y-3 border-t border-border-subtle pt-4">
              <legend className="sr-only">{t('line')}</legend>
              <div>
                <span className={label}>{t('thickness')}</span>
                <div className="flex gap-1.5" role="radiogroup" aria-label={t('thickness')}>
                  {[1, 2, 3, 4].map((option) => (
                    <button key={option} type="button" role="radio" aria-checked={width === option} onClick={() => setWidth(option)} className={`${chip(width === option)} w-12`}>
                      {option}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className={label}>{t('lineStyle')}</span>
                <div className="flex gap-1.5" role="radiogroup" aria-label={t('lineStyle')}>
                  {DASHES.map((option) => (
                    <button key={option} type="button" role="radio" aria-checked={dash === option} onClick={() => setDash(option)} className={chip(dash === option)}>
                      {t(option)}
                    </button>
                  ))}
                </div>
              </div>
              <OpacitySlider label={t('opacity')} value={opacity} min={5} max={100} colour={fallbackColor} onChange={setOpacity} />
            </fieldset>
          )}

          {fields.position && (
            <fieldset className="mt-4 space-y-3 border-t border-border-subtle pt-4">
              <legend className="sr-only">{t('line')}</legend>
              <div>
                <span className={label}>{t('thickness')}</span>
                <div className="flex gap-1.5" role="radiogroup" aria-label={t('thickness')}>
                  {[1, 2, 3, 4].map((option) => (
                    <button key={option} type="button" role="radio" aria-checked={width === option} onClick={() => setWidth(option)} className={`${chip(width === option)} w-12`}>
                      {option}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className={label}>{t('lineStyle')}</span>
                <div className="flex gap-1.5" role="radiogroup" aria-label={t('lineStyle')}>
                  {DASHES.map((option) => (
                    <button key={option} type="button" role="radio" aria-checked={dash === option} onClick={() => setDash(option)} className={chip(dash === option)}>
                      {t(option)}
                    </button>
                  ))}
                </div>
              </div>
              <OpacitySlider label={t('backgroundOpacity')} value={fillOpacity} min={0} max={100} colour={POSITION_COLORS.tp} onChange={setFillOpacity} />
              <label className="block">
                <span className={label}>
                  {t('textSize')} <span className="font-normal text-text-subtle">8–32</span>
                </span>
                <input type="number" min={8} max={32} value={textSize} onChange={(event) => setTextSize(Number(event.target.value))} className={field} />
              </label>
              {alertsAvailable && (
                <label className="flex items-center gap-2 text-[13px]" title={t('setAlertsHint')}>
                  <input type="checkbox" checked={setAlerts} onChange={(event) => setSetAlerts(event.target.checked)} className="h-3.5 w-3.5 accent-[var(--primary)]" />
                  {t('setAlerts')}
                </label>
              )}
              <label className="block">
                <span className={label}>
                  {t('rewardRisk')} <span className="font-normal text-text-subtle">{t('rewardRiskHint')}</span>
                </span>
                <input type="number" min={MIN_REWARD_RATIO} max={MAX_REWARD_RATIO} step={0.1} value={ratio} onChange={(event) => setRatio(Number(event.target.value))} className={field} />
              </label>
            </fieldset>
          )}

          {fields.fill && (
            <fieldset className="mt-4 space-y-3 border-t border-border-subtle pt-4">
              <legend className="sr-only">{t('fill')}</legend>
              <OpacitySlider label={t('fillOpacity')} value={fillOpacity} min={0} max={100} colour={fallbackColor} onChange={setFillOpacity} />
            </fieldset>
          )}

          {fields.text && (
            <fieldset className="mt-4 space-y-3 border-t border-border-subtle pt-4">
              <legend className="sr-only">{t('text')}</legend>
              <label className="block">
                <span className={label}>
                  {t('textSize')} <span className="font-normal text-text-subtle">8–32</span>
                </span>
                <input type="number" min={8} max={32} value={textSize} onChange={(event) => setTextSize(Number(event.target.value))} className={field} />
              </label>
              <OpacitySlider label={t('textOpacity')} value={textOpacity} min={5} max={100} colour={fallbackColor} onChange={setTextOpacity} />
            </fieldset>
          )}

          {fields.profile && (
            <fieldset className="mt-4 space-y-3 border-t border-border-subtle pt-4">
              <legend className="sr-only">{t('profileWidth')}</legend>
              <label className="block">
                <span className={label}>
                  {t('profileWidth')} <span className="font-normal text-text-subtle">{t('profileWidthHint')}</span>
                </span>
                <input
                  type="number"
                  min={PROFILE_WIDTH_MIN}
                  max={PROFILE_WIDTH_MAX}
                  step={1}
                  value={profileWidth}
                  onChange={(event) => setProfileWidth(Number(event.target.value))}
                  className={field}
                />
              </label>
            </fieldset>
          )}

          {fields.levels && (
            <fieldset className="mt-4 space-y-3 border-t border-border-subtle pt-4">
              <legend className="sr-only">{t('levels')}</legend>
              <label className="block">
                <span className={label}>
                  {t('levels')} <span className="font-normal text-text-subtle">{t('levelsHint')}</span>
                </span>
                <input type="text" value={levelsText} onChange={(event) => setLevelsText(event.target.value)} className={field} />
              </label>
              <label className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" checked={showPrice} onChange={(event) => setShowPrice(event.target.checked)} className="h-3.5 w-3.5 accent-[var(--primary)]" />
                {t('showPrice')}
              </label>
              <label className="flex items-center gap-2 text-[13px]">
                <input type="checkbox" checked={showPercent} onChange={(event) => setShowPercent(event.target.checked)} className="h-3.5 w-3.5 accent-[var(--primary)]" />
                {t('showPercent')}
              </label>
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

          {problem && (
            <p role="alert" className="mt-3 rounded-inner border border-down/30 bg-down-soft px-3 py-2 text-[12px] text-down">
              {t(problem)}
            </p>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onRemove(drawing.id)}
              className="rounded-inner border border-down/40 px-4 py-2 text-[13px] font-medium text-down transition-colors hover:bg-down-soft"
            >
              {t('remove')}
            </button>
            <span className="flex-1" />
            <button type="button" onClick={resetToDefaults} className="rounded-inner border border-border-subtle px-4 py-2 text-[13px] font-medium transition-colors hover:border-border-strong">
              {t('reset')}
            </button>
            <button type="button" onClick={onClose} className="rounded-inner border border-border-subtle px-4 py-2 text-[13px] font-medium transition-colors hover:border-border-strong">
              {t('cancel')}
            </button>
            <button type="submit" className="rounded-inner bg-primary px-4 py-2 text-[13px] font-medium text-primary-fg hover:bg-primary-hover">
              {t('apply')}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
