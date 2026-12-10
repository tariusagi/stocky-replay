'use client';

import { useCallback, useEffect, useState } from 'react';

const KEY = 'stocky.replay.panes';
export const PANE_MIN = 220;
export const PANE_MAX = 640;
/** The room the chart between the panes keeps, whatever they are dragged to. */
const CHART_MIN = 420;

/** The widths of the panes at the chart's left and right, kept in this browser. */
export function usePaneWidths(defaults: { left: number; right: number }) {
  const [widths, setWidths] = useState(defaults);
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { left?: unknown; right?: unknown } | null;
      const ok = (value: unknown): value is number => typeof value === 'number' && value >= PANE_MIN && value <= PANE_MAX;
      if (raw) setWidths((now) => ({ left: ok(raw.left) ? raw.left : now.left, right: ok(raw.right) ? raw.right : now.right }));
    } catch {
      // Storage blocked or unreadable: the default arrangement.
    }
    // The defaults are constants.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const save = useCallback((next: { left: number; right: number }) => {
    setWidths(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Storage blocked: the arrangement lasts until the page is left.
    }
  }, []);
  return { widths, setWidths, save };
}

/**
 * A grab bar between two columns of a grid, in the gap beside the pane it sizes: drag it to resize, double click to restore the default.
 * Sits over the grid (the grid being `relative`); `side` says which pane it sizes, and so which edge of the grid it is measured from.
 */
export function PaneHandle({
  side,
  width,
  otherWidth,
  label,
  onResize,
  onCommit,
  onReset,
}: {
  side: 'left' | 'right';
  width: number;
  otherWidth: number;
  label: string;
  onResize: (width: number) => void;
  onCommit: (width: number) => void;
  onReset: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const clamp = (value: number, total: number) => Math.round(Math.max(PANE_MIN, Math.min(PANE_MAX, total - otherWidth - CHART_MIN, value)));
  const place = side === 'left' ? { left: `calc(${width}px + 4px)` } : { right: `calc(${width}px + 4px)` };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={PANE_MIN}
      aria-valuemax={PANE_MAX}
      aria-valuenow={width}
      tabIndex={0}
      title={label}
      style={place}
      className="group absolute inset-y-0 z-10 hidden w-2 cursor-col-resize touch-none select-none xl:block"
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 40 : 10;
        const grow = (side === 'left' ? event.key === 'ArrowRight' : event.key === 'ArrowLeft') ? step : (side === 'left' ? event.key === 'ArrowLeft' : event.key === 'ArrowRight') ? -step : 0;
        if (grow === 0) return;
        event.preventDefault();
        onCommit(clamp(width + grow, Number.POSITIVE_INFINITY));
      }}
      onPointerDown={(event) => {
        const grid = event.currentTarget.parentElement;
        if (!grid) return;
        event.preventDefault();
        const startX = event.clientX;
        const startWidth = width;
        const total = grid.getBoundingClientRect().width;
        let latest = startWidth;
        setDragging(true);
        const move = (e: PointerEvent) => {
          latest = clamp(startWidth + (side === 'left' ? e.clientX - startX : startX - e.clientX), total);
          onResize(latest);
        };
        const done = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', done);
          window.removeEventListener('pointercancel', done);
          setDragging(false);
          onCommit(latest);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', done);
        window.addEventListener('pointercancel', done);
      }}
    >
      {/* Stays in view as the page scrolls, like the panes it sizes. */}
      <div className="sticky top-[82px] flex h-[calc(100dvh-98px)] items-center justify-center">
        <div
          className={`flex h-16 w-2 flex-col items-center justify-center gap-1 rounded-full border transition-colors ${
            dragging ? 'border-primary bg-primary' : 'border-border-strong bg-surface-raised group-hover:border-primary group-hover:bg-primary group-focus-visible:border-primary'
          }`}
        >
          {[0, 1, 2].map((dot) => (
            <span key={dot} className={`h-1 w-1 rounded-full ${dragging ? 'bg-white' : 'bg-text-muted group-hover:bg-white'}`} />
          ))}
        </div>
      </div>
    </div>
  );
}
