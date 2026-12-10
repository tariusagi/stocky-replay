'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Danger styles the confirm button for destructive actions. */
  tone?: 'danger' | 'primary';
  /** Holds the confirm button off until the dialog's own check is passed (the math quiz). */
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Leaves out the Cancel button: an OK-only notice. Escape and a click outside still close it through onCancel. */
  hideCancel?: boolean;
}

/**
 * A modal confirmation built on the native `<dialog>`, which brings focus
 * trapping, Escape to dismiss and a backdrop for free.
 *
 * Focus starts on the cancel button, so a stray Enter backs out of a
 * destructive action instead of confirming it.
 */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  confirmDisabled = false,
  hideCancel = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const t = useTranslations('ConfirmDialog');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      (hideCancel ? confirmRef : cancelRef).current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      // Escape closes the dialog natively; keep React's state in step.
      onClose={() => {
        if (open) onCancel();
      }}
      // A click on the backdrop lands on the dialog element itself.
      onClick={(event) => {
        if (event.target === dialogRef.current) onCancel();
      }}
      aria-labelledby="confirm-dialog-title"
      className="m-auto w-[min(420px,calc(100vw-32px))] rounded-card border border-border-subtle bg-surface p-0 text-text shadow-2xl backdrop:bg-black/60"
    >
      <div className="p-5">
        <h2 id="confirm-dialog-title" className="text-[16px] font-semibold">
          {title}
        </h2>
        <div className="mt-2 text-[13px] leading-relaxed text-text-muted">{children}</div>
        <div className="mt-5 flex justify-end gap-2">
          {!hideCancel && (
            <button
              ref={cancelRef}
              type="button"
              onClick={onCancel}
              className="rounded-inner border border-border-subtle px-4 py-2 text-[13px] font-medium transition-colors hover:border-border-strong"
            >
              {cancelLabel ?? t('cancel')}
            </button>
          )}
          <button
            ref={confirmRef}
            type="button"
            disabled={confirmDisabled}
            onClick={onConfirm}
            className={`rounded-inner px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 ${
              tone === 'danger' ? 'bg-down' : 'bg-primary'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
