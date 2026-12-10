'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { INDICATORS, type IndicatorKind, MAX_INDICATORS } from '@/lib/indicators';
import { matchesAnyName } from '@/lib/menu-search';
import { MenuSearch } from './menu-search';

interface IndicatorMenuProps {
  count: number;
  onAdd: (kind: IndicatorKind) => void;
}

const GROUPS = ['overlay', 'pane'] as const;

/** The "fx" button and its list of indicators that can be added to the chart. */
export function IndicatorMenu({ count, onAdd }: IndicatorMenuProps) {
  const t = useTranslations('IndicatorMenu');
  const names = useTranslations('Indicators');
  const [open, setOpen] = useState(false);
  // What is typed in the box: the names that contain it are listed, the descriptions are not searched.
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);
  const full = count >= MAX_INDICATORS;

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

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('add')}
        className={`rounded-full border px-2.5 py-1 font-serif text-[13px] italic leading-none transition-colors ${
          open
            ? 'border-primary bg-primary-soft text-primary'
            : 'border-border-subtle text-text-muted hover:border-border-strong hover:text-text'
        }`}
      >
        fx
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t('add')}
          className="absolute left-0 top-full z-30 mt-1.5 max-h-[min(440px,70vh)] w-[300px] overflow-y-auto rounded-inner border border-border-subtle bg-surface py-1 shadow-xl"
        >
          <MenuSearch value={query} onChange={setQuery} label={t('search')} />
          {full && (
            <p className="px-3 py-2 text-[12px] text-text-muted">
              {t('full', { max: MAX_INDICATORS })}
            </p>
          )}
          {/* VN-Index first, above the groups: the market itself, which the others are read against. */}
          {INDICATORS.filter((d) => d.kind === 'vnindex' && matchesAnyName(query, [names('vnindex.name'), d.short])).map((definition) => (
            <button
              key={definition.kind}
              type="button"
              role="menuitem"
              disabled={full}
              onClick={() => {
                onAdd(definition.kind);
                setOpen(false);
              }}
              className="block w-full border-b border-border-subtle px-3 py-1.5 text-left transition-colors hover:bg-surface-raised disabled:opacity-40 disabled:hover:bg-transparent"
            >
              <span className="block text-[13px] font-medium">
                {names('vnindex.name')}
                <span className="ml-1.5 text-[11px] font-normal text-text-subtle">{definition.short}</span>
              </span>
              <span className="block text-[11px] text-text-muted">{names('vnindex.description')}</span>
            </button>
          ))}
          {GROUPS.map((placement) => (
            <div key={placement}>
              <p className="px-3 pb-1 pt-2 text-[11px] uppercase tracking-wide text-text-subtle">
                {t(placement)}
              </p>
              {INDICATORS.filter(
                (d) => d.placement === placement && d.kind !== 'volume' && d.kind !== 'vnindex' && matchesAnyName(query, [names(`${d.kind}.name`), d.short]),
              ).map((definition) => (
                <button
                  key={definition.kind}
                  type="button"
                  role="menuitem"
                  disabled={full}
                  onClick={() => {
                    onAdd(definition.kind);
                    setOpen(false);
                  }}
                  className="block w-full px-3 py-1.5 text-left transition-colors hover:bg-surface-raised disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  <span className="block text-[13px] font-medium">
                    {names(`${definition.kind}.name`)}
                    <span className="ml-1.5 text-[11px] font-normal text-text-subtle">
                      {definition.short}
                    </span>
                  </span>
                  <span className="block text-[11px] text-text-muted">{names(`${definition.kind}.description`)}</span>
                </button>
              ))}
            </div>
          ))}
          {query.trim() !== '' && INDICATORS.every((d) => !matchesAnyName(query, [names(`${d.kind}.name`), d.short])) && (
            <p className="px-3 py-2 text-[12px] text-text-muted">{t('noMatch')}</p>
          )}
        </div>
      )}
    </div>
  );
}
