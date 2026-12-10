'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

/** What just happened to an order or a position, as the pop-up tells it. */
export interface ReplayHit {
  key: string;
  /** Which heading: an order filled, a stop triggered, a stop loss or a take profit hit, a liquidation, a refused fill. */
  heading: 'fill' | 'trigger' | 'reject' | 'alert' | 'STOP_LOSS' | 'TAKE_PROFIT' | 'LIQUIDATION';
  message: string;
  /** A loss or a refusal reads red, anything else green. */
  tone: 'ok' | 'error';
}

/**
 * A pop-up in the middle of the screen when the replay reaches a level of an order or a position: what happened, and an OK button. Escape
 * closes it too. The replay waits while it is open.
 */
export function ReplayEventDialog({ hits, onClose }: { hits: readonly ReplayHit[] | null; onClose: () => void }) {
  const t = useTranslations('ReplayHit');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const open = hits !== null && hits.length > 0;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={dialogRef}
      // Escape is the dialog's own way of closing; the OK button does the same.
      onClose={onClose}
      aria-labelledby="replay-hit-title"
      className="m-auto w-[min(420px,calc(100vw-32px))] rounded-card border border-border-subtle bg-surface p-0 text-text shadow-2xl backdrop:bg-black/60"
    >
      {open && (
        <div className="space-y-3 p-5">
          <h2 id="replay-hit-title" className="text-[16px] font-semibold">
            {t('title')}
          </h2>
          <ul className="space-y-2.5">
            {hits.map((hit) => (
              <li key={hit.key} className={`rounded-inner border px-3 py-2.5 ${hit.tone === 'error' ? 'border-down/30 bg-down-soft' : 'border-up/30 bg-up-soft'}`}>
                <p className={`text-[13px] font-semibold ${hit.tone === 'error' ? 'text-down' : 'text-up'}`}>{t(`heading.${hit.heading}`)}</p>
                <p className="mt-0.5 text-[13px] leading-snug">{hit.message}</p>
              </li>
            ))}
          </ul>
          <div className="flex justify-end pt-1">
            <button
              type="button"
              autoFocus
              onClick={() => dialogRef.current?.close()}
              className="rounded-inner bg-primary px-5 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90"
            >
              {t('ok')}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
