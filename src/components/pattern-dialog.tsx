'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from './confirm-dialog';
import {
  DEFAULT_PATTERN_SETTINGS,
  MAX_PATTERN_NAME,
  PATTERN_SETTING_KEYS,
  type PatternSettings,
  type PatternSpec,
  defaultSettingsFor,
  isDivergenceKind,
  sanitizeSettingsFor,
  settingKeysFor,
} from '@/lib/patterns';

/**
 * The settings, in the order of the pattern bot's own inputs, with what each is a number of: a count of bars is whole, a
 * percentage is not, and the two that can be switched off (the height filter, the break offset) may be 0.
 */
const FIELDS = PATTERN_SETTING_KEYS.map((key) => ({
  key,
  whole: key === 'minSwingBars' || key === 'expiryBars' || key === 'lookbackBars',
  zero: key === 'minHeightPct' || key === 'entryOffsetPct',
}));

interface PatternDialogProps {
  /** The pattern being changed; null keeps the dialog closed. */
  spec: PatternSpec | null;
  onApply: (id: string, settings: PatternSettings) => void;
  /** A custom pattern: keep the settings in the reader's patterns as well as on the chart. */
  onSaveAndApply: (id: string, name: string, settings: PatternSettings) => void;
  /** Any pattern: keep these settings as a new pattern of the reader's own. */
  onSaveAs: (source: PatternSpec, name: string, settings: PatternSettings) => void;
  onClone: (source: PatternSpec, name: string) => void;
  onDelete: (id: string) => void;
  /** Take the pattern off the chart (its settings are kept with it, and it can be drawn again from the list). */
  onRemove: (spec: PatternSpec) => void;
  /** Whether the pattern is on the chart now: only then is there something to take off. */
  onChart: boolean;
  onClose: () => void;
}

/**
 * Changes one pattern's settings, and the six things a reader can do with them: put the changed settings on this chart
 * (Apply), keep them in a pattern of their own (Save and apply, Save as), copy a pattern (Clone), or throw one away
 * (Delete, asked about first).
 *
 * The built-in settings never change: Apply adjusts the copy that is on the chart, which is saved with the chart
 * settings, and Save as makes a pattern of the reader's own. That is the whole point of the two — a reader can tighten
 * a head and shoulders for one stock without every other chart inheriting it.
 *
 * Built on the native `<dialog>`, like the indicator one, for focus trapping and Escape to close.
 */
export function PatternDialog({
  spec,
  onApply,
  onSaveAndApply,
  onSaveAs,
  onClone,
  onDelete,
  onRemove,
  onChart,
  onClose,
}: PatternDialogProps) {
  const t = useTranslations('PatternDialog');
  const namesT = useTranslations('Patterns');
  const paramLabel = useTranslations('PatternParams');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (!spec) return;
    setValues(Object.fromEntries(FIELDS.map(({ key }) => [key, String(spec.settings[key])])));
    setName(spec.custom ? spec.name : '');
    setAsking(false);
  }, [spec]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (spec && !dialog.open) dialog.showModal();
    else if (!spec && dialog.open) dialog.close();
  }, [spec]);

  if (!spec) {
    return <dialog ref={dialogRef} className="hidden" />;
  }

  const label = spec.custom ? spec.name : namesT(`${spec.kind}.name`);
  /** A field's hint; the divergence's swing size has its own, since its default is not the formations'. */
  const hintFor = (key: (typeof FIELDS)[number]['key']): string => (isDivergenceKind(spec.kind) && key === 'minSwingBars' ? paramLabel('minSwingBarsDivergenceHint') : paramLabel(`${key}Hint`));
  /** The settings as typed, each falling back to its default when the field is empty or nonsense (the detector's own sanitizer). */
  const settings = (): PatternSettings => sanitizeSettingsFor(spec.kind, Object.fromEntries(FIELDS.map(({ key }) => [key, (values[key] ?? '').trim()])));
  const nameFor = (fallback: string) => {
    const typed = name.trim().slice(0, MAX_PATTERN_NAME);
    return typed.length > 0 ? typed : fallback;
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={() => {
        if (spec) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      aria-labelledby="pattern-dialog-title"
      className="m-auto max-h-[calc(100vh-32px)] w-[min(400px,calc(100vw-32px))] overflow-y-auto rounded-card border border-border-subtle bg-surface p-0 text-text shadow-2xl backdrop:bg-black/60"
    >
      <div className="p-5">
        <h2 id="pattern-dialog-title" className="text-[16px] font-semibold">
          {spec.custom ? label : namesT(`${spec.kind}.name`)}
        </h2>
        <p className="mt-1 text-[12px] leading-relaxed text-text-muted">{namesT(`${spec.kind}.hint`)}</p>

        {/* The reader's own pattern carries its own name; a built-in one is named by its kind, in their language. */}
        {spec.custom && (
          <label className="mt-4 block">
            <span className="mb-1 block text-[12px] font-medium text-text-muted">{t('name')}</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={MAX_PATTERN_NAME}
              placeholder={t('namePlaceholder')}
              className="h-[38px] w-full rounded-inner border border-border-subtle bg-surface px-3 text-[14px] outline-none focus:border-primary"
            />
          </label>
        )}

        <div className="mt-4 space-y-3">
          {FIELDS.filter(({ key }) => settingKeysFor(spec.kind).includes(key)).map(({ key, whole, zero }) => (
            <label key={key} className="block">
              <span className="mb-1 block text-[12px] font-medium text-text-muted">{paramLabel(key)}</span>
              <input
                type="number"
                inputMode="decimal"
                min={whole ? 1 : zero ? 0 : 0.1}
                step={whole ? 1 : 0.5}
                value={values[key] ?? ''}
                onChange={(event) => setValues((previous) => ({ ...previous, [key]: event.target.value }))}
                className="tabular h-[38px] w-full rounded-inner border border-border-subtle bg-surface px-3 text-[14px] outline-none focus:border-primary"
              />
              {hintFor(key) && <span className="mt-1 block text-[11px] text-text-subtle">{hintFor(key)}</span>}
            </label>
          ))}
        </div>

        <p className="mt-3 rounded-inner bg-bg px-3 py-2 text-[11px] leading-relaxed text-text-muted">
          {spec.custom ? t('customNote') : t('builtinNote')}
        </p>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {spec.custom && (
            <button
              type="button"
              onClick={() => setAsking(true)}
              className="rounded-inner border border-down/40 px-3 py-2 text-[13px] font-medium text-down transition-colors hover:bg-down-soft"
            >
              {t('delete')}
            </button>
          )}
          <button
            type="button"
            onClick={() => onClone(spec, nameFor(label))}
            className="rounded-inner border border-border-subtle px-3 py-2 text-[13px] font-medium transition-colors hover:border-border-strong"
          >
            {t('clone')}
          </button>
          <button
            type="button"
            onClick={() => onSaveAs(spec, nameFor(label), settings())}
            className="rounded-inner border border-border-subtle px-3 py-2 text-[13px] font-medium transition-colors hover:border-border-strong"
          >
            {t('saveAs')}
          </button>
          <button
            type="button"
            onClick={() => setValues(Object.fromEntries(FIELDS.map(({ key }) => [key, String(defaultSettingsFor(spec.kind)[key])])))}
            className="rounded-inner border border-border-subtle px-3 py-2 text-[13px] font-medium transition-colors hover:border-border-strong"
          >
            {t('reset')}
          </button>
          {onChart && (
            <button
              type="button"
              onClick={() => {
                onRemove(spec);
                onClose();
              }}
              className="rounded-inner border border-down/40 px-3 py-2 text-[13px] font-medium text-down transition-colors hover:bg-down-soft"
            >
              {t('remove')}
            </button>
          )}
          <span className="flex-1" />
          <button
            type="button"
            onClick={onClose}
            className="rounded-inner border border-border-subtle px-3 py-2 text-[13px] font-medium transition-colors hover:border-border-strong"
          >
            {t('cancel')}
          </button>
          {spec.custom ? (
            <button
              type="button"
              onClick={() => onSaveAndApply(spec.id, nameFor(label), settings())}
              className="rounded-inner bg-primary px-3 py-2 text-[13px] font-medium text-primary-fg hover:bg-primary-hover"
            >
              {t('saveAndApply')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onApply(spec.id, settings())}
              className="rounded-inner bg-primary px-3 py-2 text-[13px] font-medium text-primary-fg hover:bg-primary-hover"
            >
              {t('apply')}
            </button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={asking}
        title={t('deleteTitle', { name: label })}
        confirmLabel={t('deleteConfirm')}
        tone="danger"
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          onDelete(spec.id);
        }}
      >
        {t('deleteBody')}
      </ConfirmDialog>
    </dialog>
  );
}
