'use client';

import { useTranslations } from 'next-intl';
import { useRef } from 'react';

const KEY_STEP = 20;

/**
 * A bar along the bottom edge of a pane that sets the pane's height: drag it, or focus it and press the up and down arrows. It reports
 * the height it would have; the owner keeps it within its limits.
 */
export function PaneResizeHandle({
  height,
  label,
  onChange,
}: {
  height: number;
  /** What it resizes, named for a screen reader: "RSI 14", "the price chart". */
  label: string;
  onChange: (height: number) => void;
}) {
  const t = useTranslations('Chart');
  const drag = useRef<{ startY: number; startHeight: number } | null>(null);

  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={t('resizePane', { label })}
      title={t('resizePane', { label })}
      aria-valuenow={Math.round(height)}
      tabIndex={0}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startY: event.clientY, startHeight: height };
      }}
      onPointerMove={(event) => {
        if (drag.current) onChange(drag.current.startHeight + (event.clientY - drag.current.startY));
      }}
      onPointerUp={() => {
        drag.current = null;
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          onChange(height - KEY_STEP);
        } else if (event.key === 'ArrowDown') {
          event.preventDefault();
          onChange(height + KEY_STEP);
        }
      }}
      className="group flex h-2 cursor-row-resize touch-none items-center justify-center outline-none"
    >
      <span className="h-[3px] w-10 rounded-full bg-border-subtle transition-colors group-hover:bg-primary group-focus-visible:bg-primary" />
    </div>
  );
}
