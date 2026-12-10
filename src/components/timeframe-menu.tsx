'use client';

import { useTranslations } from 'next-intl';
import type { Interval } from '@stocky/core';
import { useEffect, useRef, useState } from 'react';

/**
 * The timeframes' dropdown, opened by the chevron at the start of the timeframe toolbar. Each timeframe is listed by its name; picking
 * the name sets the chart to it, and the star pins it to the toolbar (a pinned star is filled and highlighted).
 */
export function TimeframeMenu({
  intervals,
  interval,
  pinned,
  onPick,
  onTogglePin,
}: {
  intervals: readonly Interval[];
  interval: Interval;
  pinned: ReadonlySet<Interval>;
  onPick: (interval: Interval) => void;
  onTogglePin: (interval: Interval) => void;
}) {
  const t = useTranslations('Chart');
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent): void {
      if (containerRef.current?.contains(event.target as Node)) return;
      setOpen(false);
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

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('timeframes')}
        title={t('timeframes')}
        className={`mr-1 flex h-7 w-6 items-center justify-center rounded-md transition-colors ${
          open ? 'text-primary' : 'text-text-subtle hover:text-text'
        }`}
      >
        {/* A chevron: the list of every timeframe. */}
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t('timeframes')}
          className="absolute left-0 top-full z-30 mt-1.5 w-[min(220px,calc(100vw-2rem))] overflow-y-auto rounded-inner border border-border-subtle bg-surface py-1 shadow-xl"
        >
          {intervals.map((option) => {
            const name = t(`timeframeNames.${option}`);
            const isPinned = pinned.has(option);
            return (
              <div key={option} className={`flex items-center gap-1 pr-1 hover:bg-surface-raised ${option === interval ? 'text-primary' : ''}`}>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onPick(option);
                    setOpen(false);
                  }}
                  aria-current={option === interval ? 'true' : undefined}
                  className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-3 text-left"
                >
                  <span className="w-7 shrink-0 text-[12px] font-medium tabular-nums">{option}</span>
                  <span className="truncate text-[13px]">{name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onTogglePin(option)}
                  aria-pressed={isPinned}
                  aria-label={isPinned ? t('unpinTimeframe', { label: name }) : t('pinTimeframe', { label: name })}
                  title={isPinned ? t('unpinTimeframe', { label: name }) : t('pinTimeframe', { label: name })}
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ${
                    isPinned ? 'text-primary' : 'text-text-subtle hover:text-text'
                  }`}
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true" fill={isPinned ? 'currentColor' : 'none'}>
                    <path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.4 4.2 13.6l.7-4.3-3.1-3 4.3-.6z" />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
