'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { COMMENT_COLORS, type ReviewComment, commentFromDom } from '@/lib/review-comment';

/** The comment shown as plain lines of runs. */
export function CommentText({ comment }: { comment: ReviewComment }) {
  return (
    <div className="space-y-0.5 text-[13px] leading-relaxed">
      {comment.map((line, index) => (
        <p key={index} className="min-h-[1.2em] whitespace-pre-wrap break-words">
          {line.map((run, i) => (
            <span key={i} style={{ color: run.c, fontWeight: run.b ? 700 : undefined }}>
              {run.t}
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}

/** Fills an editable element with a comment's lines. */
function fill(root: HTMLElement, comment: ReviewComment | null): void {
  root.replaceChildren();
  for (const line of comment ?? []) {
    const div = document.createElement('div');
    if (line.length === 0) div.appendChild(document.createElement('br'));
    for (const run of line) {
      const span = document.createElement('span');
      span.textContent = run.t;
      if (run.c) span.style.color = run.c;
      if (run.b) span.style.fontWeight = 'bold';
      div.appendChild(span);
    }
    root.appendChild(div);
  }
}

/**
 * The review's comment: empty with an "Add Comment" button, then a small rich-text editor (lines, sixteen text colours,
 * bold) with Save, and afterwards the comment itself with an Edit button.
 */
export function ReviewCommentCard({
  comment,
  onSave,
}: {
  comment: ReviewComment | null;
  /** Resolves to whether it was kept. */
  onSave: (comment: ReviewComment | null) => Promise<boolean>;
}) {
  const t = useTranslations('ReviewComment');
  const [saved, setSaved] = useState<ReviewComment | null>(comment);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const editor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (editing && editor.current) {
      fill(editor.current, saved);
      editor.current.focus();
    }
    // Filled when it opens only: typing must not be reset by a re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  function format(command: 'bold' | 'foreColor', value?: string): void {
    editor.current?.focus();
    document.execCommand('styleWithCSS', false, 'true');
    document.execCommand(command, false, value);
  }

  async function save(): Promise<void> {
    if (!editor.current) return;
    const next = commentFromDom(editor.current);
    setBusy(true);
    setFailed(false);
    const ok = await onSave(next);
    setBusy(false);
    if (!ok) {
      setFailed(true);
      return;
    }
    setSaved(next);
    setEditing(false);
  }

  const button =
    'rounded-inner border border-border-subtle px-3 py-1.5 text-[12px] font-medium transition-colors hover:border-border-strong';

  return (
    <section aria-label={t('title')} className="rounded-card border border-border-subtle bg-surface p-4">
      <h2 className="text-[13px] font-semibold">{t('title')}</h2>
      {editing ? (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label={t('formatting')}>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => format('bold')}
              title={t('bold')}
              aria-label={t('bold')}
              className="h-6 w-6 rounded border border-border-subtle text-[12px] font-bold hover:border-border-strong"
            >
              B
            </button>
            <span className="mx-1 h-4 w-px bg-border-subtle" aria-hidden="true" />
            {COMMENT_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => format('foreColor', color)}
                title={color}
                aria-label={t('color', { color })}
                style={{ background: color }}
                className="h-5 w-5 rounded-full border border-border-strong"
              />
            ))}
          </div>
          <div
            ref={editor}
            contentEditable
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label={t('title')}
            className="min-h-[96px] whitespace-pre-wrap break-words rounded-inner border border-border-subtle bg-bg px-3 py-2 text-[13px] leading-relaxed outline-none focus:border-primary"
          />
          {failed && (
            <p role="alert" className="text-[12px] text-down">
              {t('failed')}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => void save()} disabled={busy} className="rounded-inner bg-primary px-4 py-1.5 text-[12px] font-medium text-primary-fg hover:bg-primary-hover disabled:opacity-50">
              {t('save')}
            </button>
            <button type="button" onClick={() => setEditing(false)} disabled={busy} className={button}>
              {t('cancel')}
            </button>
          </div>
        </div>
      ) : saved ? (
        <div className="mt-2 space-y-3">
          <CommentText comment={saved} />
          <button type="button" onClick={() => setEditing(true)} className={button}>
            {t('edit')}
          </button>
        </div>
      ) : (
        <div className="mt-2">
          <p className="mb-2 text-[12px] text-text-subtle">{t('empty')}</p>
          <button type="button" onClick={() => setEditing(true)} className={button}>
            {t('add')}
          </button>
        </div>
      )}
    </section>
  );
}
