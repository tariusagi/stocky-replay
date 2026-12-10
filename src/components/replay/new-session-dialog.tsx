'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { SESSION_DEFAULTS } from '@/lib/session-defaults';
import { fitTextareaHeight, useAutoHeight } from '@/lib/use-auto-height';
import type { ReplaySetupInitial, ReplaySetupValues } from './replay-setup-dialog';

const FIELD =
  'h-[38px] w-full rounded-inner border border-border-subtle bg-surface px-3 text-[14px] outline-none focus:border-primary';

/**
 * The New session dialog: a name and a description, and nothing else. A session is always a random stock of HOSE or HNX that is hidden
 * until it is finished, a random start, daily bars, a balance of a billion dong and the usual costs; the note says so.
 */
export function NewSessionDialog({
  open,
  initial,
  onClose,
  onSubmit,
}: {
  open: boolean;
  /** A clone: the name and description to begin with. */
  initial?: Pick<ReplaySetupInitial, 'name' | 'description'>;
  onClose: () => void;
  /** Resolves to an error to show, or null once done. */
  onSubmit: (values: ReplaySetupValues) => Promise<string | null>;
}) {
  const t = useTranslations('ReplaySetup');
  const locale = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(initial?.name ?? t('defaultName'));
  const [description, setDescription] = useState(initial?.description ?? '');
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  useAutoHeight(descriptionRef, description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setError(null);
      dialog.showModal();
      // Shown now: a description prefilled by a clone is measured for its real height.
      fitTextareaHeight(descriptionRef.current);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const number = new Intl.NumberFormat(locale === 'vi' ? 'vi-VN' : 'en-US');

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    const problem = await onSubmit({
      name,
      description,
      symbolId: '',
      randomSymbol: true,
      excludeReplayed: true,
      exchanges: [...SESSION_DEFAULTS.exchanges],
      minAverageVolume: SESSION_DEFAULTS.minAverageVolume,
      disableReset: false,
      setup: {
        initialBalance: SESSION_DEFAULTS.initialBalance,
        interval: SESSION_DEFAULTS.interval,
        startTime: null,
        minYears: SESSION_DEFAULTS.minYears,
        hideDates: true,
        fillMode: 'WORST_CASE',
        costs: { feePct: SESSION_DEFAULTS.feePct, sellTaxPct: SESSION_DEFAULTS.sellTaxPct },
        obscurePrice: false,
      },
    });
    setBusy(false);
    setError(problem);
  }

  const note = [
    t('noteStock', { exchanges: SESSION_DEFAULTS.exchanges.join(' & '), volume: number.format(SESSION_DEFAULTS.minAverageVolume) }),
    t('noteStart', { years: SESSION_DEFAULTS.minYears }),
    t('noteBars', { balance: number.format(Number(SESSION_DEFAULTS.initialBalance)) }),
    t('noteCosts', { fee: SESSION_DEFAULTS.feePct, tax: SESSION_DEFAULTS.sellTaxPct }),
  ];

  return (
    <dialog
      ref={dialogRef}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      aria-labelledby="new-session-title"
      className="m-auto w-[min(460px,calc(100vw-32px))] rounded-card border border-border-subtle bg-surface p-0 text-text shadow-2xl backdrop:bg-black/60"
    >
      <form onSubmit={(event) => void submit(event)} className="space-y-3.5 p-5">
        <h2 id="new-session-title" className="text-[16px] font-semibold">
          {t('newTitle')}
        </h2>

        <label className="block">
          <span className="mb-1.5 block text-[12px] font-medium text-text-muted">{t('name')}</span>
          <input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} className={FIELD} />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-[12px] font-medium text-text-muted">{t('description')}</span>
          <textarea
            ref={descriptionRef}
            value={description}
            maxLength={1000}
            rows={3}
            placeholder={t('descriptionPlaceholder')}
            onChange={(event) => setDescription(event.target.value)}
            className={`${FIELD} h-auto resize-none overflow-hidden py-2`}
          />
        </label>

        <div className="rounded-inner border border-border-subtle bg-bg px-3.5 py-3 text-[12px] leading-relaxed text-text-muted">
          <p className="mb-1.5 font-medium text-text">{t('noteTitle')}</p>
          <ul className="list-disc space-y-1 pl-4">
            {note.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>

        {error && (
          <p role="alert" className="rounded-inner border border-down/30 bg-down-soft px-3 py-2 text-[12px] text-down">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-inner border border-border-subtle px-4 py-2 text-[13px] font-medium transition-colors hover:border-border-strong"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-inner bg-primary px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {busy ? t('working') : t('start')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
