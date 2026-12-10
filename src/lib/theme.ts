/** Stocky's colour themes; dark is the default. */
export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

/** Remembers a visitor's choice before they sign in. */
export const THEME_COOKIE = 'stocky-theme';

/** Where the choice was kept before it followed the account; still read as a fallback. */
export const THEME_STORAGE_KEY = 'stocky-theme';

export function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark';
}
