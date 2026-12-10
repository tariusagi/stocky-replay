'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

/** The closed positions as aligned text in a read-only box, with a Copy button. */
export function ExportClosedDialog({ text, onClose }: { text: string | null; onClose: () => void }) {
  const t = useTranslations('ClosedExport');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  const open = text !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
    setCopied(false);
  }, [open]);

  async function copy(): Promise<void> {
    if (text === null) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // No clipboard permission: select the text and use the old command.
      areaRef.current?.select();
      document.execCommand('copy');
    }
    setCopied(true);
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      aria-labelledby="export-closed-title"
      className="m-auto w-[min(900px,calc(100vw-32px))] rounded-card border border-border-subtle bg-surface p-0 text-text shadow-2xl backdrop:bg-black/60"
    >
      {open && (
        <div className="p-5">
          <h2 id="export-closed-title" className="text-[16px] font-semibold">
            {t('title')}
          </h2>
          <textarea
            ref={areaRef}
            readOnly
            wrap="off"
            value={text}
            onFocus={(event) => event.currentTarget.select()}
            spellCheck={false}
            className="mt-3 h-[min(420px,60vh)] w-full resize-none overflow-auto whitespace-pre rounded-inner border border-border-subtle bg-bg p-3 font-mono text-[12px] leading-5 outline-none focus:border-primary"
          />
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-inner border border-border-subtle px-4 py-2 text-[13px] font-medium transition-colors hover:border-border-strong"
            >
              {t('close')}
            </button>
            <button
              type="button"
              onClick={copy}
              className="rounded-inner bg-primary px-4 py-2 text-[13px] font-medium text-primary-fg transition-opacity hover:opacity-90"
            >
              {copied ? t('copied') : t('copy')}
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
