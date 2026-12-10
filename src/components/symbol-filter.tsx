'use client';

import { useTranslations } from 'next-intl';

/**
 * Lower case and without accents, so "hoa phat" finds "Hòa Phát".
 *
 * Vietnamese is routinely typed without its diacritics, and a search box that
 * silently finds nothing for "ngoai thuong" is worse than no search at all.
 * Kept local rather than imported from `@stocky/providers`, which is a
 * server-side package; the strategies list folds the same way for the same reason.
 */
function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/**
 * Whether a symbol answers a search: every word typed appears in its ticker,
 * id or any extra text given (a name, a base asset), ignoring case and accents.
 */
export function matchesSymbolQuery(query: string, ...texts: Array<string | null | undefined>): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fold(texts.filter(Boolean).join(' '));
  return words.every((word) => haystack.includes(word));
}

/** A small search box for narrowing a list of positions or trades to the symbols typed. */
export function SymbolFilter({
  value,
  onChange,
  className = '',
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  const t = useTranslations('SymbolFilter');
  return (
    <div className={`relative ${className}`}>
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={t('placeholder')}
        aria-label={t('label')}
        className="h-[28px] w-full rounded-md border border-border-subtle bg-bg pl-2 pr-6 text-[12px] text-text outline-none placeholder:text-text-subtle focus:border-primary"
      />
      {value.length > 0 && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label={t('clear')}
          className="absolute right-1 top-1/2 -translate-y-1/2 rounded px-1 text-[15px] leading-none text-text-muted hover:text-text"
        >
          ×
        </button>
      )}
    </div>
  );
}
