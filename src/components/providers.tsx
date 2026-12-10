'use client';

import Link from 'next/link';
import { NextIntlClientProvider } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertsProvider } from '@/components/alerts-provider';
import { DEFAULT_CHART_SETTINGS, sanitizeChartSettings } from '@/lib/chart-settings';
import { initialChartLook } from '@/lib/chart-look';
import { ChartLookProvider } from '@/lib/chart-look-context';
import { setCurrentMessages } from '@/lib/local-i18n';
import { installLocalApi } from '@/local/api';
import { readSetting } from '@/local/settings';
import en from '../../messages/en.json';
import vi from '../../messages/vi.json';

const MESSAGES = { en, vi } as const;
type Locale = keyof typeof MESSAGES;
const LOCALE_KEY = 'stocky-replay:locale';
const THEME_KEY = 'stocky-theme';

function initialLocale(): Locale {
  try {
    const stored = localStorage.getItem(LOCALE_KEY);
    if (stored === 'en' || stored === 'vi') return stored;
  } catch {
    // Blocked storage: the browser's language decides.
  }
  return typeof navigator !== 'undefined' && navigator.language.toLowerCase().startsWith('vi') ? 'vi' : 'en';
}

if (typeof window !== 'undefined') installLocalApi();

/** The language, the theme and the stores every screen of the replay needs, with a bar that holds the switches. */
export function Providers({ children }: { children: React.ReactNode }) {
  const [locale, setLocale] = useState<Locale>('en');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');

  useEffect(() => {
    setLocale(initialLocale());
    setTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
  }, []);
  useEffect(() => {
    setCurrentMessages(locale, MESSAGES[locale]);
    document.documentElement.lang = locale;
  }, [locale]);
  // Before the first effect runs, so an action called early already speaks the language on screen.
  setCurrentMessages(locale, MESSAGES[locale]);

  const chooseLocale = useCallback((next: Locale) => {
    setLocale(next);
    try {
      localStorage.setItem(LOCALE_KEY, next);
    } catch {
      // Not remembered.
    }
  }, []);
  const toggleTheme = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // Not remembered.
    }
  }, [theme]);

  const chartLook = useMemo(
    () => initialChartLook(sanitizeChartSettings(readSetting<unknown>('chartSettings')) ?? DEFAULT_CHART_SETTINGS),
    [],
  );

  return (
    <NextIntlClientProvider locale={locale} messages={MESSAGES[locale]} timeZone="UTC">
      <ChartLookProvider initial={chartLook} signedIn>
        <AlertsProvider signedIn={false}>
          <div className="flex min-h-screen flex-col">
            <header className="flex items-center gap-4 border-b border-border px-4 py-2 sm:px-6">
              <Link href="/" className="text-base font-semibold text-text">
                Stocky Replay
              </Link>
              <span className="flex-1" />
              <button
                type="button"
                onClick={() => chooseLocale(locale === 'en' ? 'vi' : 'en')}
                className="rounded-md border border-border px-2 py-1 text-xs text-text-dim hover:text-text"
              >
                {locale === 'en' ? 'Tiếng Việt' : 'English'}
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                className="rounded-md border border-border px-2 py-1 text-xs text-text-dim hover:text-text"
                aria-label="Theme"
              >
                {theme === 'dark' ? '☀' : '☾'}
              </button>
            </header>
            <main className="flex-1 px-4 pb-16 pt-4 sm:px-6 lg:px-8">{children}</main>
          </div>
        </AlertsProvider>
      </ChartLookProvider>
    </NextIntlClientProvider>
  );
}
