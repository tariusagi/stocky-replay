'use client';

import type { Route } from 'next';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { displayTicker, formatPrice, priceCurrency } from '@/lib/format';

/** How often fired alerts are checked for. */
const POLL_MS = 10_000;
/** How long a toast stays up unless closed first. */
const TOAST_MS = 12_000;

interface FiredAlert {
  id: string;
  symbolId: string;
  condition: 'PRICE_ABOVE' | 'PRICE_BELOW';
  threshold: number;
  price: number | null;
  at: number | null;
  /** Where opening it goes: its paper trading session, or the symbol's page. */
  href: string;
}

/** A symbol coming into a filter's results, dropping out, or in several at once. */
interface FilterEvent {
  id: string;
  filterId: string;
  filterName: string;
  symbolId: string;
  kind: 'ENTERED' | 'LEFT' | 'OVERLAP';
  price: number | null;
  /** For an OVERLAP: every filter matching the symbol, by name. */
  filterNames?: string[] | null;
  at: number;
}

type Toast =
  | ({ type: 'price' } & FiredAlert)
  | ({ type: 'filter' } & FilterEvent)
  /** Many filter alerts at once, e.g. those from while the app was closed: one toast for them all. */
  | { type: 'summary'; id: string; count: number; symbolId: string };

/** When this device last checked for alerts, so what came in while the app was closed is shown on opening. */
const CHECKED_KEY = 'stocky.alertsCheckedAt';
/** More filter alerts than this at once become one summary toast. */
const SUMMARY_OVER = 3;
function readCheckedAt(): number {
  try {
    const saved = Number(localStorage.getItem(CHECKED_KEY));
    if (Number.isFinite(saved) && saved > 0) return saved;
  } catch {
    // Storage unavailable: from now on.
  }
  // A first check on this device starts from now: it should not replay old alerts.
  return Date.now();
}

function saveCheckedAt(time: number): void {
  try {
    localStorage.setItem(CHECKED_KEY, String(time));
  } catch {
    // Not remembered: the next opening starts from then.
  }
}

interface AlertsContextValue {
  /** Fired alerts the user has not seen yet, price alerts and filter alerts. */
  unread: number;
  /** Of those, the alerts from realtime filters. */
  unreadFilters: number;
  /** Held stocks flagged as needing a manual adjustment (dilution flags), across the portfolios. */
  adjusting: number;
  /** Checks now, e.g. after the list marked them read. */
  refresh: () => void;
}

const AlertsContext = createContext<AlertsContextValue>({ unread: 0, unreadFilters: 0, adjusting: 0, refresh: () => {} });

export function useAlerts(): AlertsContextValue {
  return useContext(AlertsContext);
}

/**
 * Watches for price alerts firing while the app is open: counts the unread
 * ones for the profile icon, and shows each new one as a toast. Alerts fired
 * before the page opened are counted but not toasted again.
 */
export function AlertsProvider({ signedIn, children }: { signedIn: boolean; children: React.ReactNode }) {
  const t = useTranslations('Alerts');
  const [unread, setUnread] = useState(0);
  const [unreadFilters, setUnreadFilters] = useState(0);
  const [adjusting, setAdjusting] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  // From this device's last check: alerts that came in while the app was closed are toasted too.
  const since = useRef<number | null>(null);
  const shown = useRef(new Set<string>());

  const dismiss = useCallback((id: string) => setToasts((list) => list.filter((toast) => toast.id !== id)), []);

  const check = useCallback(async () => {
    if (!signedIn) return;
    try {
      since.current ??= readCheckedAt();
      const response = await fetch(`/api/alerts/unread?since=${since.current}`, { cache: 'no-store' });
      if (!response.ok) return;
      const data = (await response.json()) as {
        count: number;
        filterCount?: number;
        adjusting?: number;
        fresh: FiredAlert[];
        filterEvents?: FilterEvent[];
        /** All the filter alerts after `since`; `filterEvents` holds the latest 20. */
        filterFreshCount?: number;
        now: number;
      };
      setUnread(data.count);
      setUnreadFilters(data.filterCount ?? 0);
      setAdjusting(data.adjusting ?? 0);
      // The next check asks for what fired after this one, by the server's clock.
      since.current = data.now;
      saveCheckedAt(data.now);
      const events = (data.filterEvents ?? []).filter((event) => !shown.current.has(event.id));
      for (const event of events) shown.current.add(event.id);
      // A pile of them (after a while away) is one toast, not a wall of them.
      const filterToasts: Toast[] =
        events.length > SUMMARY_OVER
          ? [{ type: 'summary', id: `summary-${data.now}`, count: Math.max(events.length, data.filterFreshCount ?? 0), symbolId: events[0]!.symbolId }]
          : events.map((event) => ({ type: 'filter' as const, ...event }));
      const fresh: Toast[] = [
        ...data.fresh.map((alert) => ({ type: 'price' as const, ...alert })),
        ...filterToasts,
      ].filter((toast) => toast.type !== 'price' || !shown.current.has(toast.id));
      for (const alert of fresh) {
        shown.current.add(alert.id);
        setTimeout(() => dismiss(alert.id), TOAST_MS);
      }
      if (fresh.length > 0) setToasts((list) => [...fresh, ...list].slice(0, 5));
    } catch {
      // Offline for a moment: the next check catches up.
    }
  }, [signedIn, dismiss]);

  useEffect(() => {
    if (!signedIn) return;
    void check();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void check();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [signedIn, check]);

  const refresh = useCallback(() => void check(), [check]);

  return (
    <AlertsContext.Provider value={{ unread, unreadFilters, adjusting, refresh }}>
      {children}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex w-[min(360px,calc(100vw-32px))] flex-col gap-2" aria-live="polite">
          {toasts.map((alert) => {
            const currency = priceCurrency(alert.symbolId);
            if (alert.type === 'summary') {
              return (
                <div key={alert.id} role="status" className="flex items-start gap-3 rounded-card border border-primary/40 bg-surface p-3.5 shadow-2xl">
                  <span className="mt-0.5 text-primary" aria-hidden="true">
                    <BellIcon />
                  </span>
                  <Link href="/alerts" onClick={() => dismiss(alert.id)} className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold">{t('filterSummaryToast', { count: alert.count })}</span>
                    <span className="block text-[12px] text-text-muted">{t('filterSummarySeeAll')}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => dismiss(alert.id)}
                    aria-label={t('dismiss')}
                    className="rounded-md px-1.5 text-[16px] leading-none text-text-muted hover:text-text"
                  >
                    ×
                  </button>
                </div>
              );
            }
            if (alert.type === 'filter') {
              const overlap = alert.kind === 'OVERLAP';
              return (
                <div
                  key={alert.id}
                  role="status"
                  className={`flex items-start gap-3 rounded-card border bg-surface p-3.5 shadow-2xl ${
                    overlap ? 'border-primary/40' : alert.kind === 'ENTERED' ? 'border-up/40' : 'border-down/40'
                  }`}
                >
                  <span className={`mt-0.5 ${overlap ? 'text-primary' : alert.kind === 'ENTERED' ? 'text-up' : 'text-down'}`} aria-hidden="true">
                    <BellIcon />
                  </span>
                  <Link
                    // An overlap is about the symbol, not one filter, so it opens the filters page.
                    href={(overlap ? '/filters' : `/filters?f=${encodeURIComponent(alert.filterId)}`) as Route}
                    onClick={() => dismiss(alert.id)}
                    className="min-w-0 flex-1"
                  >
                    <span className="block text-[13px] font-semibold">
                      {overlap
                        ? t('filterOverlapToast', {
                            ticker: displayTicker(alert.symbolId),
                            count: alert.filterNames?.length ?? 0,
                          })
                        : t(alert.kind === 'ENTERED' ? 'filterEnteredToast' : 'filterLeftToast', {
                            ticker: displayTicker(alert.symbolId),
                            filter: alert.filterName,
                          })}
                    </span>
                    {/* The filters it is in, which is the point of the alert. */}
                    {overlap && alert.filterNames && alert.filterNames.length > 0 && (
                      <span className="block truncate text-[12px] text-primary">{alert.filterNames.join(' · ')}</span>
                    )}
                    {!overlap && alert.price !== null && (
                      <span className="block text-[12px] text-text-muted">
                        {t('filterAt', { price: formatPrice(alert.price, currency) })}
                      </span>
                    )}
                  </Link>
                  <button
                    type="button"
                    onClick={() => dismiss(alert.id)}
                    aria-label={t('dismiss')}
                    className="rounded-md px-1.5 text-[16px] leading-none text-text-muted hover:text-text"
                  >
                    ×
                  </button>
                </div>
              );
            }
            return (
              <div
                key={alert.id}
                role="status"
                className="flex items-start gap-3 rounded-card border border-primary/40 bg-surface p-3.5 shadow-2xl"
              >
                <span className="mt-0.5 text-primary" aria-hidden="true">
                  <BellIcon />
                </span>
                <Link href={alert.href as Route} onClick={() => dismiss(alert.id)} className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold">
                    {t(alert.condition === 'PRICE_ABOVE' ? 'firedUp' : 'firedDown', {
                      ticker: displayTicker(alert.symbolId),
                      level: formatPrice(alert.threshold, currency),
                    })}
                  </span>
                  {alert.price !== null && (
                    <span className="block text-[12px] text-text-muted">
                      {t('firedAt', { price: formatPrice(alert.price, currency) })}
                    </span>
                  )}
                </Link>
                <button
                  type="button"
                  onClick={() => dismiss(alert.id)}
                  aria-label={t('dismiss')}
                  className="rounded-md px-1.5 text-[16px] leading-none text-text-muted hover:text-text"
                >
                  ×
                </button>
              </div>
            );
          })}
        </div>
      )}
    </AlertsContext.Provider>
  );
}

export function BellIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 8a6 6 0 0112 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 003.4 0" />
    </svg>
  );
}
