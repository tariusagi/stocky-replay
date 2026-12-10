'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { describeReplaySession, renameReplaySession } from '@/app/trade/replay/actions';
import { useAutoHeight } from '@/lib/use-auto-height';

/**
 * A replay session's name, edited where it stands: a click turns it into a field, Enter (or leaving the field) saves,
 * Escape puts it back. A finished session's name is plain text.
 */
export function EditableSessionName({
  id,
  name,
  editable,
  className = 'text-[24px] font-semibold tracking-tight',
}: {
  id: string;
  name: string;
  editable: boolean;
  className?: string;
}) {
  const t = useTranslations('Replay');
  const [saved, setSaved] = useState(name);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // Escape ends the edit, and the blur that follows must not save it.
  const discarded = useRef(false);

  useEffect(() => setSaved(name), [name]);
  useEffect(() => {
    if (draft !== null) inputRef.current?.select();
    // Only on entering the edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft !== null]);

  async function save(): Promise<void> {
    if (draft === null || busy) return;
    const next = draft.trim().replace(/\s+/g, ' ');
    if (next === saved) {
      setDraft(null);
      setError(null);
      return;
    }
    setBusy(true);
    const result = await renameReplaySession(id, next);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      inputRef.current?.focus();
      return;
    }
    setSaved(next);
    setDraft(null);
    setError(null);
  }

  if (!editable) return <>{saved}</>;
  if (draft === null) {
    return (
      <button
        type="button"
        onClick={() => {
          discarded.current = false;
          setDraft(saved);
        }}
        title={t('editName')}
        className={`-mx-1 rounded-md px-1 text-left hover:bg-surface-raised ${className}`}
      >
        {saved}
      </button>
    );
  }
  return (
    <span className="inline-flex flex-col align-baseline">
      <input
        ref={inputRef}
        value={draft}
        maxLength={60}
        disabled={busy}
        aria-label={t('editName')}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            void save();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            discarded.current = true;
            setDraft(null);
            setError(null);
          }
        }}
        onBlur={() => {
          if (!discarded.current) void save();
        }}
        className={`w-[min(28ch,70vw)] rounded-md border border-primary bg-surface px-1 outline-none ${className}`}
      />
      {error && <span className="mt-0.5 text-[12px] font-normal text-down">{error}</span>}
    </span>
  );
}

/**
 * A replay session's description, edited where it stands: a click opens a multi-line editor (Enter starts a new line)
 * with Save and Cancel under it. An unfinished session without one offers "Add a description".
 */
export function EditableSessionDescription({
  id,
  description,
  editable,
}: {
  id: string;
  description: string;
  editable: boolean;
}) {
  const t = useTranslations('Replay');
  const [saved, setSaved] = useState(description);
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Shown in full until the reader hides it; the choice lasts while the screen does.
  const [hidden, setHidden] = useState(false);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  useAutoHeight(areaRef, draft ?? '');

  useEffect(() => setSaved(description), [description]);
  useEffect(() => {
    const area = areaRef.current;
    if (draft === null || !area) return;
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
    // Only on entering the edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft !== null]);

  async function save(): Promise<void> {
    if (draft === null || busy) return;
    const next = draft.replace(/\r\n?/g, '\n').trim();
    if (next === saved) {
      setDraft(null);
      setError(null);
      return;
    }
    setBusy(true);
    const result = await describeReplaySession(id, next);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSaved(next);
    setDraft(null);
    setError(null);
  }

  function cancel(): void {
    setDraft(null);
    setError(null);
  }

  if (draft !== null) {
    return (
      <div className="mt-1.5 max-w-[640px]">
        <textarea
          ref={areaRef}
          value={draft}
          maxLength={1000}
          rows={3}
          disabled={busy}
          aria-label={t('editDescription')}
          placeholder={t('descriptionPlaceholder')}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              cancel();
            }
          }}
          className="block w-full resize-none overflow-hidden rounded-inner border border-primary bg-surface px-3 py-2 text-[13px] leading-relaxed text-text outline-none"
        />
        {error && <p className="mt-1 text-[12px] text-down">{error}</p>}
        <div className="mt-1.5 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void save()}
            className="rounded-md bg-primary px-3 py-1 text-[12px] font-medium text-primary-fg hover:bg-primary-hover disabled:opacity-50"
          >
            {t('save')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={cancel}
            className="rounded-md px-3 py-1 text-[12px] text-text-muted hover:bg-surface-raised hover:text-text"
          >
            {t('cancel')}
          </button>
        </div>
      </div>
    );
  }
  // A description that is there can be collapsed to a "Show description" link, and expanded again.
  const toggle = saved ? (
    <button
      type="button"
      onClick={() => setHidden((now) => !now)}
      className="ml-1.5 whitespace-nowrap text-[12px] text-primary hover:underline"
    >
      {hidden ? t('showDescription') : t('hideDescription')}
    </button>
  ) : null;
  if (saved && hidden) {
    return <div className="mt-1 max-w-[640px]">{toggle}</div>;
  }
  if (!editable) {
    return saved ? (
      <div className="mt-1 max-w-[640px] whitespace-pre-line text-[13px] text-text">
        <DescriptionText text={saved} />
        {toggle}
      </div>
    ) : null;
  }
  return (
    <div className="mt-1 max-w-[640px]">
      <button
        type="button"
        onClick={() => setDraft(saved)}
        title={t('editDescription')}
        className={`-mx-1 whitespace-pre-line rounded-md px-1 text-left text-[13px] hover:bg-surface-raised ${saved ? 'text-text' : 'italic text-text-subtle'}`}
      >
        {saved ? <DescriptionText text={saved} /> : t('addDescription')}
      </button>
      {toggle}
    </div>
  );
}

/**
 * The words that name a trade's side (buy in green, sell in red), the percentages (red if negative, green if signed positive, orange if
 * unsigned) and the words of a warning (not, do not, don't, avoid, never, discard, stop, stop loss, cut: red), in bold. The longer phrases come
 * first, so "stop loss" is one phrase, not "stop" and "loss".
 */
const HIGHLIGHT = /\b(buy|sell)\b|([+\-\u2212\u2013]?\d+(?:[.,]\d+)?\s?%)|\b(do\s+not|don['\u2019]t|stop\s+loss|not|avoid|never|discard|stop|cut)\b/gi;

/** A description as read: "buy" and "sell", in any case, every percentage and the words of a warning are bold and coloured. */
function DescriptionText({ text }: { text: string }) {
  const nodes: React.ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(HIGHLIGHT)) {
    const start = match.index ?? 0;
    if (start > last) nodes.push(text.slice(last, start));
    const word = match[0];
    let color: string;
    if (match[3]) color = 'text-down';
    else if (match[1]) color = match[1].toLowerCase() === 'buy' ? 'text-up' : 'text-down';
    else if (/^[-\u2212\u2013]/.test(word)) color = 'text-down';
    else if (word.startsWith('+')) color = 'text-up';
    else color = 'text-warning';
    nodes.push(
      <strong key={start} className={`font-bold ${color}`}>
        {word}
      </strong>,
    );
    last = start + word.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return <>{nodes}</>;
}
