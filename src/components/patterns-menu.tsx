'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { CHART_PATTERN_KINDS, type ChartPatternKind, MAX_PATTERNS, type PatternSpec, builtinPattern } from '@/lib/patterns';
import { matchesName } from '@/lib/menu-search';
import { MenuSearch } from './menu-search';
import { PatternIcon } from './pattern-icon';

interface PatternsMenuProps {
  /** The patterns on the chart now. A built-in one is on when its kind is. */
  active: readonly PatternSpec[];
  /** The reader's own patterns, whether or not they are on the chart. */
  library: readonly PatternSpec[];
  onToggle: (spec: PatternSpec) => void;
  onEdit: (spec: PatternSpec) => void;
}

/**
 * The "Patterns" button under the indicator one, and what it opens: the formations that can be drawn on the chart, and
 * the reader's own. A click puts one on the chart or takes it off; a double-click opens its settings.
 *
 * The two clicks of a double-click must not toggle the pattern off and on again, so a single click waits out the
 * double-click window before acting — the same trick the indicator pills use.
 */
export function PatternsMenu({ active, library, onToggle, onEdit }: PatternsMenuProps) {
  const t = useTranslations('PatternMenu');
  const names = useTranslations('Patterns');
  const [open, setOpen] = useState(false);
  // What is typed in the box: the names that contain it are listed, the hints are not searched.
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  /**
   * The click waiting for a possible second one, and which row it was on. One timer for the whole menu would be wrong:
   * clicking two different rows in quick succession would read the second click as a double-click on the second row, and
   * the first row would never toggle at all.
   */
  const pending = useRef<{ spec: PatternSpec; timer: ReturnType<typeof setTimeout> } | null>(null);
  const full = active.length >= MAX_PATTERNS;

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

  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current.timer);
    },
    [],
  );

  /**
   * A click toggles, unless a second click lands on the same row: then it is an edit. A click on a *different* row settles
   * the one that was waiting at once, so both are acted on however fast the reader clicks.
   */
  function clicked(spec: PatternSpec): void {
    const waiting = pending.current;
    if (waiting && waiting.spec.id === spec.id) {
      clearTimeout(waiting.timer);
      pending.current = null;
      onEdit(spec);
      return;
    }
    if (waiting) {
      clearTimeout(waiting.timer);
      pending.current = null;
      onToggle(waiting.spec);
    }
    pending.current = {
      spec,
      timer: setTimeout(() => {
        pending.current = null;
        onToggle(spec);
      }, 220),
    };
  }

  const builtinOn = (kind: ChartPatternKind) => active.some((spec) => spec.id === kind);
  const row = (spec: PatternSpec, label: string, hint: string, on: boolean, custom: boolean) => (
    <button
      key={spec.id}
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      disabled={!on && full}
      onClick={() => clicked(spec)}
      title={t('edit')}
      className="flex w-full items-start gap-2 px-3 py-1.5 text-left transition-colors hover:bg-surface-raised disabled:opacity-40 disabled:hover:bg-transparent"
    >
      <span
        aria-hidden="true"
        className={`mt-[2px] flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border transition-colors ${
          on ? 'border-primary bg-primary text-primary-fg' : 'border-border-strong text-transparent'
        }`}
      >
        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 8.5l3 3 7-7" />
        </svg>
      </span>
      <span className="flex shrink-0 text-text-muted" aria-hidden="true">
        <PatternIcon kind={spec.kind} size={16} />
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium">
          {label}
          {custom && <span className="ml-1.5 text-[11px] font-normal text-text-subtle">{t('custom')}</span>}
        </span>
        <span className="block text-[11px] text-text-muted">{hint}</span>
      </span>
    </button>
  );

  return (
    <div ref={containerRef} className="relative">
      {/* The row's own heading is the control: no second pill for it, and no counter — the patterns it has put on the chart
          are the pills beside it, so the count is there to be read. */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={`${t('title')}. ${t('hint')}`}
        aria-label={t('title')}
        className={`mr-1 flex items-center gap-1.5 transition-colors ${open ? 'text-primary' : 'text-text-subtle hover:text-text'}`}
      >
        {/* A zigzag of peaks and troughs: the chart patterns. The chevron says whether the menu is open. */}
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M1.5 12.5l3-4 2.5 2.5 3.5-5.5 2.5 3 1.5-2" />
        </svg>
        <svg
          width="8"
          height="8"
          viewBox="0 0 8 8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`transition-transform ${open ? 'rotate-180' : 'opacity-70'}`}
        >
          <path d="M1.5 2.5L4 5l2.5-2.5" />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t('title')}
          className="absolute left-0 top-full z-30 mt-1.5 max-h-[min(440px,70vh)] w-[320px] overflow-y-auto rounded-inner border border-border-subtle bg-surface py-1 shadow-xl"
        >
          <MenuSearch value={query} onChange={setQuery} label={t('search')} />
          {full && <p className="px-3 py-2 text-[12px] text-text-muted">{t('full', { max: MAX_PATTERNS })}</p>}
          <div>
            {CHART_PATTERN_KINDS.some((kind) => matchesName(query, names(`${kind}.name`))) && (
              <p className="px-3 pb-1 pt-2 text-[11px] uppercase tracking-wide text-text-subtle">{t('builtin')}</p>
            )}
            {CHART_PATTERN_KINDS.filter((kind) => matchesName(query, names(`${kind}.name`))).map((kind) =>
              row(builtinPattern(kind), names(`${kind}.name`), names(`${kind}.hint`), builtinOn(kind), false),
            )}
          </div>
          {library.some((spec) => matchesName(query, spec.name)) && (
            <div className="mt-1 border-t border-border-subtle pt-1">
              <p className="px-3 pb-1 pt-2 text-[11px] uppercase tracking-wide text-text-subtle">{t('custom')}</p>
              {library
                .filter((spec) => matchesName(query, spec.name))
                .map((spec) => row(spec, spec.name, names(`${spec.kind}.hint`), active.some((one) => one.id === spec.id), true))}
            </div>
          )}
          {query.trim() !== '' &&
            !CHART_PATTERN_KINDS.some((kind) => matchesName(query, names(`${kind}.name`))) &&
            !library.some((spec) => matchesName(query, spec.name)) && <p className="px-3 py-2 text-[12px] text-text-muted">{t('noMatch')}</p>}
          <p className="border-t border-border-subtle px-3 pb-1 pt-2 text-[11px] text-text-subtle">{t('automatic')}</p>
        </div>
      )}
    </div>
  );
}
