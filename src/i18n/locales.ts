/** The interface languages Stocky ships. */
export const LOCALES = ['en', 'vi'] as const;
export type Locale = (typeof LOCALES)[number];

/** Vietnamese, for everyone who has not chosen a language: the browser's language is not asked. */
export const DEFAULT_LOCALE: Locale = 'vi';

/** Remembers a visitor's choice before they sign in, and on every device after. */
export const LOCALE_COOKIE = 'stocky-locale';

/** Each language named in itself, as a language switch should show it. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  vi: 'Tiếng Việt',
};

/** The BCP 47 tag to format dates with in each language. */
export const DATE_LOCALES: Record<Locale, string> = {
  en: 'en-GB',
  vi: 'vi-VN',
};

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/**
 * The best supported language from an Accept-Language header, e.g.
 * "vi-VN,vi;q=0.9,en;q=0.8" → 'vi'. Regions are ignored; null when the
 * browser asks for nothing we have.
 */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale | null {
  if (!header) return null;
  const ranked = header
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
      const weight = q ? Number(q.slice(2)) : 1;
      return { language: tag.toLowerCase().split('-')[0], weight: Number.isFinite(weight) ? weight : 0, index };
    })
    .filter((entry) => entry.weight > 0)
    // Highest weight first; equal weights keep the browser's order.
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  return ranked.map((entry) => entry.language).find(isLocale) ?? null;
}
