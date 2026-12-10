'use client';

import { useTranslations } from 'next-intl';
import type { PatternSpec } from '@/lib/patterns';
import { PatternIcon } from './pattern-icon';

/**
 * One pattern on a chart, shown the way an indicator is: a pill in the row under the indicator one, its name on the left, a gear that
 * opens the pattern's settings, and a small ✕ on the right. A click on the name shows or hides the pattern on the chart at once.
 */
export function PatternPill({
  spec,
  count,
  onClick,
  onEdit,
}: {
  spec: PatternSpec;
  /** How many of this pattern the chart's bars show. */
  count: number;
  /** A click on the name: stop drawing the pattern (or draw it again), the way a click on an indicator pill hides and shows it. */
  onClick: () => void;
  /** The gear: open its settings. */
  onEdit: () => void;
}) {
  const t = useTranslations('PatternMenu');
  const names = useTranslations('Patterns');
  const label = spec.custom ? spec.name : names(`${spec.kind}.name`);

  return (
    <span
      className={`inline-flex select-none items-center rounded-full border text-[12px] transition-colors ${
        spec.hidden ? 'border-border-subtle text-text-muted hover:border-border-strong' : 'border-primary bg-primary-soft text-primary'
      }`}
    >
      <button
        type="button"
        aria-pressed={!spec.hidden}
        aria-label={label}
        onClick={onClick}
        title={label}
        className={`rounded-l-full py-1 pl-2.5 pr-1 ${spec.hidden ? 'hover:text-text' : ''}`}
      >
        <PatternIcon kind={spec.kind} />
      </button>
      {count > 0 && (
        <span className="tabular pr-1 text-[11px] font-semibold text-warning" title={t('detectedCount', { count })} aria-label={t('detectedCount', { count })}>
          {count}
        </span>
      )}
      <button
        type="button"
        onClick={onEdit}
        aria-label={t('editHint', { name: label })}
        title={t('editHint', { name: label })}
        className="mr-1 flex h-4 w-4 items-center justify-center rounded-full opacity-60 transition-opacity hover:bg-surface-raised hover:opacity-100"
      >
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" />
        </svg>
      </button>
    </span>
  );
}
