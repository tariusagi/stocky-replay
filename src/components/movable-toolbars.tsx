'use client';

import { useTranslations } from 'next-intl';
import { type DragEvent, type ReactNode, useState } from 'react';
import { type ToolbarDrop, type ToolbarId, type ToolbarLayout, moveToolbar } from '@/lib/chart-toolbars';

/**
 * The chart's toolbars in the rows the reader arranged them into. Each toolbar has a grip to drag it by: over another toolbar it
 * lands before or after it in that toolbar's row, over the end of a row it joins that row, and in the gap between two rows it starts
 * a row of its own. A toolbar with nothing to show (`content` null) is left out of the rows but keeps its place in the layout.
 */
export function MovableToolbars({
  layout,
  onChange,
  content,
}: {
  layout: ToolbarLayout;
  onChange: (next: ToolbarLayout) => void;
  content: Record<ToolbarId, ReactNode | null>;
}) {
  const t = useTranslations('Chart');
  const [dragging, setDragging] = useState<ToolbarId | null>(null);
  const [drop, setDrop] = useState<ToolbarDrop | null>(null);

  const finish = () => {
    setDragging(null);
    setDrop(null);
  };
  const dropOn = (next: ToolbarDrop) => {
    if (dragging !== null) onChange(moveToolbar(layout, dragging, next));
    finish();
  };
  const over = (next: ToolbarDrop) => (event: DragEvent) => {
    if (dragging === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (JSON.stringify(drop) !== JSON.stringify(next)) setDrop(next);
  };

  const gap = (index: number) => {
    const hot = drop?.kind === 'gap' && drop.gap === index;
    return (
      <div
        key={`gap-${index}`}
        onDragOver={over({ kind: 'gap', gap: index })}
        onDrop={(event) => {
          event.preventDefault();
          dropOn({ kind: 'gap', gap: index });
        }}
        className={`mx-4 rounded-full transition-[height,background-color] ${
          dragging === null ? 'h-0' : hot ? 'h-1.5 bg-primary' : 'h-1.5 bg-border-subtle'
        }`}
      />
    );
  };

  return (
    <>
      {layout.map((row, rowIndex) => {
        const shown = row.filter((id) => content[id] !== null && content[id] !== undefined);
        return (
          <div key={`row-${rowIndex}`}>
            {gap(rowIndex)}
            {shown.length > 0 && (
              <div
                onDragOver={over({ kind: 'row', row: rowIndex })}
                onDrop={(event) => {
                  event.preventDefault();
                  dropOn({ kind: 'row', row: rowIndex });
                }}
                className={`flex flex-wrap items-center gap-2 border-b border-border-subtle px-4 py-2 ${
                  drop?.kind === 'row' && drop.row === rowIndex ? 'bg-primary-soft/40' : ''
                }`}
              >
                {shown.map((id) => {
                  const beside = drop?.kind === 'beside' && drop.target === id && dragging !== id ? drop : null;
                  return (
                    <div
                      key={id}
                      data-toolbar={id}
                      onDragOver={over({ kind: 'beside', target: id, after: false })}
                      onDrop={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        const box = event.currentTarget.getBoundingClientRect();
                        dropOn({ kind: 'beside', target: id, after: event.clientX > box.left + box.width / 2 });
                      }}
                      className={`flex flex-wrap items-center gap-1.5 rounded-lg border border-border-subtle px-1 py-1 transition-opacity ${
                        dragging === id ? 'opacity-40' : ''
                      } ${beside ? (beside.after ? 'shadow-[inset_-3px_0_0_var(--primary)]' : 'shadow-[inset_3px_0_0_var(--primary)]') : ''}`}
                    >
                      {/* The grip, not the toolbar, is what drags: the toolbar holds buttons, which would drag as text. */}
                      <span
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = 'move';
                          event.dataTransfer.setData('text/plain', id);
                          const frame = event.currentTarget.closest('[data-toolbar]');
                          if (frame instanceof HTMLElement) event.dataTransfer.setDragImage(frame, 16, 16);
                          setDragging(id);
                        }}
                        onDragEnd={finish}
                        title={t('moveToolbar')}
                        aria-label={t('moveToolbar')}
                        className="flex h-6 w-3.5 cursor-grab items-center justify-center text-text-subtle hover:text-text active:cursor-grabbing"
                      >
                        <svg width="8" height="13" viewBox="0 0 10 16" fill="currentColor" aria-hidden="true">
                          <circle cx="2.5" cy="3" r="1.4" />
                          <circle cx="7.5" cy="3" r="1.4" />
                          <circle cx="2.5" cy="8" r="1.4" />
                          <circle cx="7.5" cy="8" r="1.4" />
                          <circle cx="2.5" cy="13" r="1.4" />
                          <circle cx="7.5" cy="13" r="1.4" />
                        </svg>
                      </span>
                      {content[id]}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {gap(layout.length)}
    </>
  );
}
