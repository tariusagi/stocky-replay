'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import {
  CHART_VISIBILITY_KINDS,
  type ChartVisibility,
  type ChartVisibilityKind,
  toggleAllVisibility,
  visibilityState,
} from '@/lib/chart-visibility';

/** An eye: open when everything is shown, half closed when some of it is, closed when none is. */
function EyeIcon({ state }: { state: 'all' | 'some' | 'none' }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" data-eye={state}>
      {state === 'all' && (
        <>
          <path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 11.6 12.5 8 12.5 1.5 8 1.5 8z" />
          <circle cx="8" cy="8" r="2" />
        </>
      )}
      {state === 'some' && (
        <>
          <path d="M1.5 8h13" />
          <path d="M1.5 8c1.5 2.8 3.5 4.5 6.5 4.5S13 10.8 14.5 8" />
          <path d="M6 8a2 2 0 0 0 4 0" />
        </>
      )}
      {state === 'none' && (
        <>
          <path d="M1.5 8c1.5 2.8 3.5 4.5 6.5 4.5S13 10.8 14.5 8" />
          <path d="M4 11.2l-1.2 1.6M8 12.5v2M12 11.2l1.2 1.6" />
        </>
      )}
    </svg>
  );
}

function Check({ checked }: { checked: boolean | 'mixed' }) {
  return (
    <span
      aria-hidden="true"
      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
        checked ? 'border-primary bg-primary text-primary-fg' : 'border-border-strong'
      }`}
    >
      {checked === true && (
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 5.2l2 2L8 3" />
        </svg>
      )}
      {checked === 'mixed' && <span className="h-0.5 w-2 rounded bg-current" />}
    </span>
  );
}

/**
 * The Show/Hide tool of the chart: an eye that opens a check list of the kinds of objects the chart draws. "Show all" is checked when
 * every kind is, and unchecking it hides them all.
 */
export function ChartVisibilityMenu({
  visibility,
  onChange,
  kinds = CHART_VISIBILITY_KINDS,
}: {
  visibility: ChartVisibility;
  onChange: (next: ChartVisibility) => void;
  /** The kinds this chart has to show, in the order listed; all by default. */
  kinds?: readonly ChartVisibilityKind[];
}) {
  const t = useTranslations('ChartVisibility');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const state = visibilityState(visibility, kinds);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent): void {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const row = (key: string, label: string, checked: boolean | 'mixed', onClick: () => void) => (
    <button
      key={key}
      type="button"
      role="menuitemcheckbox"
      aria-checked={checked}
      onClick={onClick}
      className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] hover:bg-surface-raised"
    >
      <Check checked={checked} />
      {label}
    </button>
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('title')}
        title={`${t('title')}. ${t('hint')}`}
        className={`flex h-7 w-7 items-center justify-center rounded-full border transition-colors ${
          open || state !== 'all' ? 'border-primary bg-primary-soft text-primary' : 'border-border-subtle text-text-subtle hover:text-text'
        }`}
      >
        <EyeIcon state={state} />
      </button>
      {open && (
        <div role="menu" aria-label={t('title')} className="absolute left-0 top-full z-30 mt-1.5 w-[200px] rounded-inner border border-border-subtle bg-surface py-1 shadow-xl">
          {/* The trades and the events lead the list, then Show all, then the objects drawn on the chart. */}
          {kinds
            .filter((kind) => kind === 'trades' || kind === 'events')
            .map((kind) => row(kind, t(kind), visibility[kind], () => onChange({ ...visibility, [kind]: !visibility[kind] })))}
          {kinds.some((kind) => kind === 'trades' || kind === 'events') && <div className="my-1 border-t border-border-subtle" />}
          {row('all', t('all'), state === 'all' ? true : state === 'some' ? 'mixed' : false, () => onChange(toggleAllVisibility(visibility, kinds)))}
          <div className="my-1 border-t border-border-subtle" />
          {kinds
            .filter((kind) => kind !== 'trades' && kind !== 'events')
            .map((kind: ChartVisibilityKind) => row(kind, t(kind), visibility[kind], () => onChange({ ...visibility, [kind]: !visibility[kind] })))}
        </div>
      )}
    </div>
  );
}
