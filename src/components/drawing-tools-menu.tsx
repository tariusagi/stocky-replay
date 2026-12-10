'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { DrawingKind } from '@/lib/drawings';
import { DrawingToolIcon } from './drawing-tool-icon';
import { matchesName } from '@/lib/menu-search';
import { MenuSearch } from './menu-search';

export interface DrawingToolItem {
  kind: DrawingKind;
  label: string;
  /** How the tool is drawn: shown in its guide, from the "?" beside it. */
  hint: string;
}

interface DrawingToolsMenuProps {
  tools: readonly DrawingToolItem[];
  pinned: ReadonlySet<DrawingKind>;
  onTogglePin: (kind: DrawingKind) => void;
  onPick: (kind: DrawingKind) => void;
}

const GUIDE_WIDTH = 240;

/**
 * The drawing tools' dropdown, opened by the pencil. Each tool has its icon and name; picking the name starts a drawing, the "?"
 * opens a small guide to drawing it, and the star pins the tool to the toolbar (a pinned star is filled and highlighted).
 */
export function DrawingToolsMenu({ tools, pinned, onTogglePin, onPick }: DrawingToolsMenuProps) {
  const t = useTranslations('Chart');
  const [open, setOpen] = useState(false);
  // What is typed in the box: the tools whose names contain it are listed, the guides are not searched.
  const [query, setQuery] = useState('');
  // The guide is fixed to the screen, placed beside the "?" that opened it, so the list's scrolling does not move it.
  const [guide, setGuide] = useState<{ tool: DrawingToolItem; top: number; left: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent): void {
      // The guide is part of the menu: a press in it keeps both open.
      if (containerRef.current?.contains(event.target as Node)) return;
      setOpen(false);
      setGuide(null);
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return;
      if (guide) setGuide(null);
      else setOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, guide]);

  function toggleGuide(event: React.MouseEvent<HTMLButtonElement>, tool: DrawingToolItem): void {
    if (guide?.tool.kind === tool.kind) {
      setGuide(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const width = Math.min(GUIDE_WIDTH, window.innerWidth - 16);
    const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
    setGuide({ tool, top: rect.bottom + 6, left });
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setGuide(null);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('draw')}
        title={t('draw')}
        className={`mr-1 flex items-center transition-colors ${open ? 'text-primary' : 'text-text-subtle hover:text-text'}`}
      >
        {/* A pencil: the drawing tools. */}
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10.8 2.7l2.5 2.5-7.6 7.6-3.3.8.8-3.3z" />
          <path d="M9.4 4.1l2.5 2.5" />
        </svg>
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t('draw')}
          className="absolute left-0 top-full z-30 mt-1.5 w-[min(260px,calc(100vw-2rem))] overflow-y-auto rounded-inner border border-border-subtle bg-surface py-1 shadow-xl"
        >
          <MenuSearch value={query} onChange={setQuery} label={t('searchTools')} />
          {tools.filter((tool) => matchesName(query, tool.label)).length === 0 && (
            <p className="px-3 py-2 text-[12px] text-text-muted">{t('noToolMatch')}</p>
          )}
          {tools.filter((tool) => matchesName(query, tool.label)).map((tool) => {
            const isPinned = pinned.has(tool.kind);
            return (
              <div key={tool.kind} className="flex items-center gap-1 pr-1 hover:bg-surface-raised">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onPick(tool.kind);
                    setOpen(false);
                    setGuide(null);
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-3 text-left"
                >
                  <span className="flex w-4 shrink-0 justify-center text-text-muted">
                    <DrawingToolIcon kind={tool.kind} size={15} />
                  </span>
                  <span className="truncate text-[13px] font-medium">{tool.label}</span>
                </button>
                <button
                  type="button"
                  onClick={(event) => toggleGuide(event, tool)}
                  aria-label={t('toolGuide', { label: tool.label })}
                  title={t('toolGuide', { label: tool.label })}
                  aria-expanded={guide?.tool.kind === tool.kind}
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors ${
                    guide?.tool.kind === tool.kind ? 'text-primary' : 'text-text-subtle hover:text-text'
                  }`}
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="8" cy="8" r="6.3" />
                    <path d="M6.2 6.3a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.3" />
                    <circle cx="8" cy="11.6" r=".6" fill="currentColor" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => onTogglePin(tool.kind)}
                  aria-pressed={isPinned}
                  aria-label={isPinned ? t('unpinTool', { label: tool.label }) : t('pinTool', { label: tool.label })}
                  title={isPinned ? t('unpinTool', { label: tool.label }) : t('pinTool', { label: tool.label })}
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

      {open && guide && (
        <div
          role="tooltip"
          style={{ position: 'fixed', top: guide.top, left: guide.left, width: Math.min(GUIDE_WIDTH, window.innerWidth - 16) }}
          className="z-50 rounded-inner border border-border-subtle bg-surface p-3 text-[12px] leading-relaxed text-text-muted shadow-xl"
        >
          <p className="mb-1 flex items-center gap-2 text-[13px] font-medium text-text">
            <DrawingToolIcon kind={guide.tool.kind} size={14} />
            {guide.tool.label}
          </p>
          <p>{guide.tool.hint}</p>
        </div>
      )}
    </div>
  );
}
