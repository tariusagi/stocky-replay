'use client';

import { DATE_LOCALES } from '@/i18n/locales';
import { useLocale, useTranslations } from 'next-intl';
import { downloadSessions, importSessionFile } from '@/local/session-transfer';
import { calmarRatio, formatElapsed, replayCagr } from '@stocky/db/pure';
import Link from 'next/link';
import { useRouter } from '@/lib/use-router';
import { useEffect, useRef, useState, useTransition } from 'react';
import type { Interval } from '@stocky/core';
import type { TradeStats } from '@stocky/db';
import { StatsRow } from './trade-stats';
import { CommentText } from './review-comment-card';
import type { ReviewComment } from '@/lib/review-comment';
import {
  createReplaySession,
  deleteReplaySession,
  exportReplayTrades,
  renameReplaySession,
} from '@/app/trade/replay/actions';
import { closedColumns, closedPositionsTable, closedRow } from '@/lib/closed-positions-text';
import { ExportClosedDialog } from '../trade/export-closed-dialog';
import { directionClass, formatPrice, formatRelativeTime } from '@/lib/format';
import { durationText } from '@/lib/time-measure';
import { type ReplayFillMode, type ReplaySymbolOption, barsReplayed, formatReplayTime } from '@/lib/replay';
import type { TradingCosts } from '@stocky/db/pure';
import { ConfirmDialog } from '../confirm-dialog';
import type { ReplaySetupInitial } from './replay-setup-dialog';
import { NewSessionDialog } from './new-session-dialog';
import { cloneName } from '@/lib/replay-clone';
import { type Currency, CurrencyProvider } from '@/lib/currency';

/** A session as the list shows it: plain values, ready to render. */
export interface ReplaySessionSummary {
  id: string;
  name: string;
  /** What the reader wrote when creating it (shown when hovering the name); empty when none. */
  description: string;
  symbolId: string;
  symbolLabel: string;
  /** Dollars for crypto, dong for Vietnamese stocks. */
  currency: Currency;
  initialBalance: number;
  equity: number;
  startTime: number;
  cursorTime: number;
  initialInterval: Interval;
  hideDates: boolean;
  locked: boolean;
  createdAt: number;
  lastActiveAt: number;
  /** The comment written in the review, if any. */
  reviewComment: ReviewComment | null;
  /** Performance over the session's closed trades. */
  stats: TradeStats;
  /** The deepest equity fall with open positions marked at the market. */
  floatingDrawdown?: { maxDrawdown: number; maxDrawdownPercent: number };
  /** The settings a Clone copies into a new session's dialog. */
  clone: {
    /** The symbol was drawn at random: the copy draws one too. */
    randomSymbol: boolean;
    /** The start the reader picked; null when it was left to chance. */
    startTime: number | null;
    fillMode: ReplayFillMode;
    disableReset: boolean;
    costs: TradingCosts;
    /** The prices are hidden: the copy hides them too. */
    obscurePrice: boolean;
  };
}

function signedMoney(value: number, currency: Currency): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${formatPrice(Math.abs(value), currency)}`;
}

function signedPercent(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${Math.abs(value).toFixed(2)}%`;
}

function Figure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-text-subtle">{label}</dt>
      <dd className="tabular truncate text-[13px]">{children}</dd>
    </div>
  );
}

const LOCK_ICON = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 018 0v4" />
  </svg>
);

const YEAR_MS = 365.25 * 86_400_000;

/** What the site holds, and the warning that sessions live only in this browser. */
function DataNotes({ symbols }: { symbols: readonly ReplaySymbolOption[] }) {
  const t = useTranslations('ReplaySessions');
  const locale = useLocale();
  if (symbols.length === 0) return null;
  const first = Math.min(...symbols.map((s) => s.firstTime));
  const last = Math.max(...symbols.map((s) => s.lastTime));
  const spans = symbols.map((s) => (s.lastTime - s.firstTime) / YEAR_MS).sort((a, b) => a - b);
  const longest = Math.round(spans[spans.length - 1]!);
  const typical = Math.round(spans[Math.floor(spans.length / 2)]!);
  const month = new Intl.DateTimeFormat(locale === 'vi' ? 'vi-VN' : 'en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  return (
    <div className="space-y-2.5">
      <p className="rounded-inner border border-border-subtle bg-surface px-3.5 py-2.5 text-[13px] leading-relaxed text-text-muted">
        {t('dataNote', { count: symbols.length, from: month.format(first), to: month.format(last), longest, typical })}
      </p>
      <p role="note" className="rounded-inner border border-down/30 bg-down-soft px-3.5 py-2.5 text-[13px] leading-relaxed text-down">
        <strong className="font-semibold">{t('warnTitle')}</strong> {t('warnBody')}
      </p>
    </div>
  );
}

/** The prompt behind Rename: one field, Enter to save. Shared with paper sessions. */
export function RenameDialog({
  session,
  onClose,
  onSave,
}: {
  session: { name: string } | null;
  onClose: () => void;
  onSave: (name: string) => Promise<string | null>;
}) {
  const t = useTranslations('ReplaySessions');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (session && !dialog.open) {
      setName(session.name);
      setError(null);
      dialog.showModal();
    } else if (!session && dialog.open) {
      dialog.close();
    }
  }, [session]);

  return (
    <dialog
      ref={dialogRef}
      onClose={() => {
        if (session) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      aria-labelledby="rename-title"
      className="m-auto w-[min(400px,calc(100vw-32px))] rounded-card border border-border-subtle bg-surface p-0 text-text shadow-2xl backdrop:bg-black/60"
    >
      <form
        className="space-y-3 p-5"
        onSubmit={(event) => {
          event.preventDefault();
          void onSave(name).then(setError);
        }}
      >
        <h2 id="rename-title" className="text-[16px] font-semibold">
          {t('renameTitle')}
        </h2>
        <input
          value={name}
          maxLength={60}
          autoFocus
          onChange={(event) => setName(event.target.value)}
          className="h-[38px] w-full rounded-inner border border-border-subtle bg-surface px-3 text-[14px] outline-none focus:border-primary"
        />
        {error && <p className="text-[12px] text-down">{error}</p>}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-inner border border-border-subtle px-4 py-2 text-[13px] font-medium hover:border-border-strong"
          >
            {t('cancel')}
          </button>
          <button type="submit" className="rounded-inner bg-primary px-4 py-2 text-[13px] font-medium text-white hover:opacity-90">
            {t('save')}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** What a session's figures come to: the numbers the list shows, and sorts by. */
function figuresOf(session: ReplaySessionSummary) {
  const pnl = session.equity - session.initialBalance;
  const percent = session.initialBalance > 0 ? (pnl / session.initialBalance) * 100 : 0;
  // The yearly return over the market time replayed, and over the deeper of the two falls (closed trades, and with open positions marked).
  const elapsed = session.cursorTime - session.startTime;
  const cagr = replayCagr(pnl, session.initialBalance, elapsed);
  const fall = Math.max(session.stats.maxDrawdownPercent, session.floatingDrawdown?.maxDrawdownPercent ?? 0);
  const calmar = calmarRatio(pnl, session.initialBalance, fall, elapsed);
  return { pnl, percent, cagr, fall, calmar };
}

type SortKey =
  | 'name' | 'duration' | 'percent' | 'cagr' | 'calmar'
  | 'trades' | 'winRate' | 'profitFactor' | 'fall' | 'created' | 'lastActive';

/** The value a column sorts by; null (nothing to compare) always sorts last. */
function sortValue(session: ReplaySessionSummary, key: SortKey): number | string | null {
  const f = figuresOf(session);
  switch (key) {
    case 'name': return session.name.toLowerCase();
    case 'duration': return session.cursorTime - session.startTime;
    case 'percent': return f.percent;
    case 'cagr': return f.cagr;
    case 'calmar': return f.calmar;
    case 'trades': return session.stats.trades;
    case 'winRate': return session.stats.winRate;
    case 'profitFactor': return session.stats.profitFactor;
    case 'fall': return f.fall;
    case 'created': return session.createdAt;
    case 'lastActive': return session.lastActiveAt;
  }
}

function sortSessions(list: ReplaySessionSummary[], key: SortKey, direction: 'asc' | 'desc'): ReplaySessionSummary[] {
  const sign = direction === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    const x = sortValue(a, key);
    const y = sortValue(b, key);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    const order = typeof x === 'string' && typeof y === 'string' ? x.localeCompare(y) : Number(x) - Number(y);
    return order === 0 ? 0 : order * sign;
  });
}

const VIEW_KEY = 'stocky:replay-sessions-view';

export function ReplaySessionsView({
  sessions,
  symbols,
}: {
  sessions: ReplaySessionSummary[];
  symbols: ReplaySymbolOption[];
}) {
  const t = useTranslations('ReplaySessions');
  const locale = useLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [creating, setCreating] = useState(false);
  // The settings a Clone opens New session with; null for a plain New session.
  const [cloning, setCloning] = useState<ReplaySetupInitial | null>(null);
  function startClone(session: ReplaySessionSummary): void {
    setCloning({
      name: cloneName(renamed[session.id] ?? session.name, sessions.map((s) => renamed[s.id] ?? s.name)),
      description: session.description,
      symbolId: session.clone.randomSymbol ? null : session.symbolId || null,
      randomSymbol: session.clone.randomSymbol,
      disableReset: session.clone.disableReset,
      setup: {
        initialBalance: String(session.initialBalance),
        interval: session.initialInterval,
        startTime: session.clone.startTime,
        hideDates: session.hideDates,
        fillMode: session.clone.fillMode,
        costs: session.clone.costs,
        obscurePrice: session.clone.obscurePrice,
      },
    });
    setCreating(true);
  }
  const [renaming, setRenaming] = useState<ReplaySessionSummary | null>(null);
  const [deleting, setDeleting] = useState<ReplaySessionSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Names just changed here, shown at once rather than after the list reloads.
  const [renamed, setRenamed] = useState<Record<string, string>>({});
  // A table by default; the choice is remembered in this browser.
  const [view, setView] = useState<'table' | 'cards'>('table');
  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === 'cards') setView('cards');
    } catch {
      // Storage blocked: the table.
    }
  }, []);
  function chooseView(next: 'table' | 'cards'): void {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {
      // Storage blocked: the choice lasts until the page is left.
    }
  }
  const [sort, setSort] = useState<{ key: SortKey; direction: 'asc' | 'desc' }>({ key: 'created', direction: 'desc' });
  function sortBy(key: SortKey): void {
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
        : { key, direction: key === 'name' ? 'asc' : 'desc' },
    );
  }

  const columns: { key: SortKey; label: string; right?: boolean }[] = [
    { key: 'name', label: t('name') },
    { key: 'duration', label: t('duration') },
    { key: 'percent', label: t('pnlPercent'), right: true },
    { key: 'cagr', label: t('cagr'), right: true },
    { key: 'calmar', label: t('calmar'), right: true },
    { key: 'trades', label: t('trades'), right: true },
    { key: 'winRate', label: t('winRate'), right: true },
    { key: 'profitFactor', label: t('profitFactor'), right: true },
    { key: 'fall', label: t('maxDrawdownPercent'), right: true },
    { key: 'created', label: t('created') },
    { key: 'lastActive', label: t('lastActive') },
  ];
  // The search box: sessions whose name or symbol contains what was typed.
  const [query, setQuery] = useState('');
  const needle = query.trim().toLowerCase();
  const shown = needle
    ? sessions.filter((s) => `${renamed[s.id] ?? s.name} ${s.symbolLabel}`.toLowerCase().includes(needle))
    : sessions;
  const sorted = sortSessions(shown, sort.key, sort.direction);

  // ---- picking sessions in the table, to export their trades ----
  const tExport = useTranslations('ClosedExport');
  const tAccount = useTranslations('Account');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [exported, setExported] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [deletingPicked, setDeletingPicked] = useState(false);
  const [fileMessage, setFileMessage] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  async function exportFile(): Promise<void> {
    setError(null);
    setFileMessage(null);
    const count = await downloadSessions(picked.length > 0 ? picked.map((session) => session.id) : undefined);
    if (count > 0) setFileMessage(t('exportFileDone', { count }));
  }
  async function importFile(file: File | undefined): Promise<void> {
    if (!file) return;
    setError(null);
    setFileMessage(null);
    const result = await importSessionFile(file).catch(() => null);
    if (!result) {
      setError(t('importFileBad'));
      return;
    }
    const notes = [t('importFileDone', { count: result.imported })];
    if (result.skipped > 0) notes.push(t('importFileSkipped', { count: result.skipped }));
    if (result.overLimit > 0) notes.push(t('importFileOverLimit', { count: result.overLimit }));
    setFileMessage(notes.join(' '));
    router.refresh();
  }
  // Only sessions still listed count (one deleted since it was ticked drops out).
  const picked = sorted.filter((session) => selected.has(session.id));
  const allPicked = sorted.length > 0 && picked.length === sorted.length;
  function toggle(id: string): void {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  async function exportTrades(): Promise<void> {
    if (picked.length === 0) return;
    setExporting(true);
    setError(null);
    try {
      const result = await exportReplayTrades(picked.map((session) => session.id));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const columns = closedColumns((key) => tExport(key));
      const parts = result.sessions.map((session) => {
        // A session still hiding its dates gives each time as the market time since its start.
        const timeOf = session.hiddenDates
          ? (time: number) => `+${formatElapsed(time - session.startTime)}`
          : (time: number) => formatReplayTime(time);
        const rows = session.trades.map((trade) =>
          closedRow(trade, {
            symbol: session.symbol,
            reason: trade.reason ? tAccount(`closeReasons.${trade.reason}.label`) : '',
            timeOf,
          }),
        );
        const title = `${renamed[session.id] ?? session.name} · ${session.symbol}`;
        return `${title}\n${rows.length > 0 ? closedPositionsTable(columns, rows) : t('noTrades')}`;
      });
      setExported(parts.join('\n\n'));
    } finally {
      setExporting(false);
    }
  }
  const table = (
    <div className="overflow-x-auto rounded-card border border-border-subtle bg-surface">
      <table className="w-full min-w-[1000px] border-collapse text-[12px]">
        <thead>
          <tr className="border-b border-border-subtle text-text-subtle">
            <th scope="col" className="w-8 py-2 pl-3 pr-0 text-left">
              <input
                type="checkbox"
                aria-label={t('selectAll')}
                checked={allPicked}
                ref={(box) => {
                  if (box) box.indeterminate = picked.length > 0 && !allPicked;
                }}
                onChange={() => setSelected(allPicked ? new Set() : new Set(sorted.map((session) => session.id)))}
                className="h-3.5 w-3.5 cursor-pointer accent-primary align-middle"
              />
            </th>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                aria-sort={sort.key === column.key ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                className={`whitespace-nowrap px-3 py-2 font-medium ${column.right ? 'text-right' : 'text-left'}`}
              >
                <button
                  type="button"
                  onClick={() => sortBy(column.key)}
                  className={`inline-flex items-center gap-1 hover:text-text ${sort.key === column.key ? 'text-text' : ''}`}
                >
                  {column.label}
                  <span aria-hidden="true" className="w-2 text-[9px]">
                    {sort.key === column.key ? (sort.direction === 'asc' ? '▲' : '▼') : ''}
                  </span>
                </button>
              </th>
            ))}
            <th scope="col" className="whitespace-nowrap px-3 py-2 text-left font-medium">
              {t('comment')}
            </th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((session) => {
            const { pnl, percent, cagr, calmar, fall } = figuresOf(session);
            const hidden = session.hideDates && !session.locked;
            const bars = barsReplayed(session).toLocaleString(DATE_LOCALES[locale]);
            const stats = session.stats;
            return (
              <tr key={session.id} className={`border-b border-border-subtle last:border-b-0 ${session.locked ? 'bg-bg' : ''}`}>
                <td className="w-8 py-2 pl-3 pr-0 align-top">
                  <input
                    type="checkbox"
                    aria-label={t('selectSession', { name: renamed[session.id] ?? session.name })}
                    checked={selected.has(session.id)}
                    onChange={() => toggle(session.id)}
                    className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-primary"
                  />
                </td>
                <td className="min-w-[200px] max-w-[280px] px-3 py-2 align-top">
                  <span className="flex items-baseline gap-1.5">
                    {session.locked && (
                      <span className="self-center text-text-muted" title={t('finishedTitle')}>
                        {LOCK_ICON}
                      </span>
                    )}
                    <Link
                      href={`/session/?id=${session.id}`}
                      title={session.description || undefined}
                      className="truncate font-medium hover:text-primary hover:underline"
                    >
                      {renamed[session.id] ?? session.name}
                    </Link>
                    <span className="shrink-0 text-[11px] text-text-muted">{session.symbolLabel}</span>
                  </span>
                  <span className="mt-1 flex items-center gap-0.5">
                    {!session.locked && (
                      <button type="button" onClick={() => setRenaming(session)} className="rounded-md px-1.5 py-0.5 text-text-muted hover:bg-surface-raised hover:text-text">
                        {t('rename')}
                      </button>
                    )}
                    <Link href={`/session/?id=${session.id}`} className="rounded-md px-1.5 py-0.5 font-medium text-primary hover:bg-primary-soft">
                      {session.locked ? t('view') : t('resume')}
                    </Link>
                    <button type="button" onClick={() => startClone(session)} className="rounded-md px-1.5 py-0.5 text-text-muted hover:bg-surface-raised hover:text-text">
                      {t('clone')}
                    </button>
                    <button type="button" onClick={() => setDeleting(session)} className="rounded-md px-1.5 py-0.5 text-text-muted hover:bg-down-soft hover:text-down">
                      {t('delete')}
                    </button>
                  </span>
                </td>
                <td className="tabular whitespace-nowrap px-3 py-2 align-top">
                  {hidden ? t('hiddenBars', { bars }) : durationText(session.startTime, session.cursorTime)}
                </td>
                <td className={`tabular whitespace-nowrap px-3 py-2 text-right ${directionClass(pnl)}`}>{signedPercent(percent)}</td>
                <td className={`tabular whitespace-nowrap px-3 py-2 text-right ${cagr === null ? '' : directionClass(cagr)}`}>
                  {cagr === null ? '—' : signedPercent(cagr * 100)}
                </td>
                <td className="tabular whitespace-nowrap px-3 py-2 text-right">
                  {calmar === null ? '—' : Number.isFinite(calmar) ? calmar.toFixed(2) : '∞'}
                </td>
                <td className="tabular whitespace-nowrap px-3 py-2 text-right">{stats.trades}</td>
                <td className="tabular whitespace-nowrap px-3 py-2 text-right">
                  {stats.winRate === null ? '—' : `${(stats.winRate * 100).toFixed(1)}%`}
                </td>
                <td className="tabular whitespace-nowrap px-3 py-2 text-right">
                  {stats.profitFactor === null ? '—' : Number.isFinite(stats.profitFactor) ? stats.profitFactor.toFixed(2) : '∞'}
                </td>
                <td className="tabular whitespace-nowrap px-3 py-2 text-right text-down">
                  {fall > 0 ? `${(fall * 100).toFixed(1)}%` : '0.0%'}
                </td>
                <td className="tabular whitespace-nowrap px-3 py-2">{formatReplayTime(session.createdAt, locale)}</td>
                <td className="whitespace-nowrap px-3 py-2">{formatRelativeTime(session.lastActiveAt, locale)}</td>
                <td className="min-w-[220px] max-w-[320px] px-3 py-2 align-top">
                  {session.reviewComment && (
                    <div className="line-clamp-3 text-[12px]" title={session.reviewComment.map((line) => line.map((run) => run.t).join('')).join('\n')}>
                      <CommentText comment={session.reviewComment} />
                    </div>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="w-full space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight">{t('title')}</h1>
          <p className="mt-0.5 text-[13px] text-text-muted">{t('subtitle')}</p>
        </div>
      </header>

      <DataNotes symbols={symbols} />

      {error && (
        <p role="alert" className="rounded-inner border border-down/30 bg-down-soft px-3 py-2 text-[13px] text-down">
          {error}
        </p>
      )}

      {symbols.length === 0 && (
        <p className="rounded-card border border-border-subtle bg-surface p-5 text-[13px] text-text-muted">
          {t.rich('emptyArchive', { code: (chunks) => <code className="text-text">{chunks}</code> })}
        </p>
      )}

      {fileMessage && <p className="text-[13px] text-text-muted" role="status">{fileMessage}</p>}

      {sessions.length === 0 ? (
        <section className="rounded-card border border-border-subtle bg-surface p-8 text-center">
          <h2 className="text-[16px] font-semibold">{t('firstTitle')}</h2>
          <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-text-muted">{t('firstBody')}</p>
        </section>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setCreating(true)}
          disabled={symbols.length === 0}
          className="rounded-inner bg-primary px-4 py-2 text-[14px] font-medium text-primary-fg hover:bg-primary-hover disabled:opacity-50"
        >
          {t('newSession')}
        </button>
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className="rounded-inner border border-border-subtle bg-surface px-3 py-2 text-[12px] font-medium text-text-muted transition-colors hover:border-border-strong hover:text-text"
        >
          {t('importFile')}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            void importFile(file);
          }}
        />
        {sessions.length > 0 && (
          <>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('searchPlaceholder')}
              aria-label={t('searchPlaceholder')}
              className="h-[36px] w-full max-w-sm rounded-inner border border-border-subtle bg-surface px-3 text-[13px] outline-none focus:border-primary sm:w-72"
            />
            <span className="tabular whitespace-nowrap text-[12px] text-text-muted" aria-live="polite">
              {t('matchCount', { count: shown.length })}
            </span>
            {view === 'table' && (
              <>
                <button
                  type="button"
                  onClick={() => void exportFile()}
                  className="rounded-inner border border-border-subtle bg-surface px-3 py-2 text-[12px] font-medium text-text-muted transition-colors hover:border-border-strong hover:text-text"
                >
                  {picked.length > 0 ? t('exportFileCount', { count: picked.length }) : t('exportFileAll')}
                </button>
                <button
                  type="button"
                  onClick={() => void exportTrades()}
                  disabled={picked.length === 0 || exporting}
                  className="rounded-inner border border-border-subtle bg-surface px-3 py-2 text-[12px] font-medium text-text-muted transition-colors hover:border-border-strong hover:text-text disabled:opacity-40"
                >
                  {picked.length > 0 ? t('exportTradesCount', { count: picked.length }) : t('exportTrades')}
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingPicked(true)}
                  disabled={picked.length === 0 || pending}
                  className="rounded-inner border border-border-subtle bg-surface px-3 py-2 text-[12px] font-medium text-text-muted transition-colors hover:border-down hover:text-down disabled:opacity-40"
                >
                  {picked.length > 0 ? t('deleteSelectedCount', { count: picked.length }) : t('deleteSelected')}
                </button>
              </>
            )}
            <div className="ml-auto flex rounded-inner bg-bg p-0.5" role="group" aria-label={t('viewLabel')}>
              {(['table', 'cards'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={view === mode}
                  aria-label={t(mode === 'table' ? 'viewTable' : 'viewCards')}
                  title={t(mode === 'table' ? 'viewTable' : 'viewCards')}
                  onClick={() => chooseView(mode)}
                  className={`rounded-md px-2.5 py-1.5 transition-colors ${
                    view === mode ? 'bg-surface text-text shadow-sm' : 'text-text-muted hover:text-text'
                  }`}
                >
                  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                    {mode === 'table' ? (
                      <path d="M2 3.5h12M2 8h12M2 12.5h12" strokeLinecap="round" />
                    ) : (
                      <>
                        <rect x="2" y="2" width="5" height="5" rx="1" />
                        <rect x="9" y="2" width="5" height="5" rx="1" />
                        <rect x="2" y="9" width="5" height="5" rx="1" />
                        <rect x="9" y="9" width="5" height="5" rx="1" />
                      </>
                    )}
                  </svg>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {sessions.length > 0 && shown.length === 0 ? (
        <p className="rounded-card border border-border-subtle bg-surface p-5 text-center text-[13px] text-text-muted">{t('noMatches')}</p>
      ) : sessions.length === 0 ? null : view === 'table' ? (
        <div className="space-y-2">
          {table}
          <ExportClosedDialog text={exported} onClose={() => setExported(null)} />
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
          {shown.map((session) => {
            const { pnl, percent, cagr, calmar } = figuresOf(session);
            const hidden = session.hideDates && !session.locked;
            const bars = barsReplayed(session).toLocaleString(DATE_LOCALES[locale]);
            return (
              <li
                key={session.id}
                className={`flex min-w-0 flex-col rounded-card border border-border-subtle p-4 ${session.locked ? 'bg-bg' : 'bg-surface'}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    {session.locked && (
                      <span className="text-text-muted" title={t('finishedTitle')}>
                        {LOCK_ICON}
                      </span>
                    )}
                    <span className="truncate text-[15px] font-semibold" title={session.description || undefined}>{renamed[session.id] ?? session.name}</span>
                    <span className="text-[13px] text-text-muted">· {session.symbolLabel}</span>
                    {session.locked && (
                      <span className="rounded bg-surface-raised px-1.5 py-0.5 text-[11px] text-text-muted">{t('finished')}</span>
                    )}
                  </div>
                  <div className="flex gap-1.5">
                    {!session.locked && (
                      <button
                        type="button"
                        onClick={() => setRenaming(session)}
                        className="rounded-md px-2.5 py-1 text-[12px] text-text-muted hover:bg-surface-raised hover:text-text"
                      >
                        {t('rename')}
                      </button>
                    )}
                    <Link
                      href={`/session/?id=${session.id}`}
                      className="rounded-md border border-primary/40 px-3 py-1 text-[12px] font-medium text-primary hover:bg-primary-soft"
                    >
                      {session.locked ? t('view') : t('resume')}
                    </Link>
                    <button
                      type="button"
                      onClick={() => startClone(session)}
                      className="rounded-md px-2.5 py-1 text-[12px] text-text-muted hover:bg-surface-raised hover:text-text"
                    >
                      {t('clone')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleting(session)}
                      className="rounded-md px-2.5 py-1 text-[12px] text-text-muted hover:bg-down-soft hover:text-down"
                    >
                      {t('delete')}
                    </button>
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-2">
                  <Figure label={t('duration')}>
                    {hidden ? t('hiddenBars', { bars }) : durationText(session.startTime, session.cursorTime)}
                  </Figure>
                  <Figure label={t('pnlPercent')}>
                    <span className={directionClass(pnl)}>{signedPercent(percent)}</span>
                  </Figure>
                  <Figure label={t('cagr')}>
                    {cagr === null ? '—' : <span className={directionClass(cagr)}>{signedPercent(cagr * 100)}</span>}
                  </Figure>
                  <Figure label={t('calmar')}>{calmar === null ? '—' : Number.isFinite(calmar) ? calmar.toFixed(2) : '∞'}</Figure>
                  <Figure label={t('created')}>{formatReplayTime(session.createdAt, locale)}</Figure>
                  <Figure label={t('lastActive')}>{formatRelativeTime(session.lastActiveAt, locale)}</Figure>
                </dl>
                <CurrencyProvider currency={session.currency}>
                  <StatsRow stats={session.stats} floating={session.floatingDrawdown} />
                </CurrencyProvider>
                {session.reviewComment && (
                  <div className="mt-3 border-t border-border-subtle pt-3">
                    <p className="mb-1 text-[11px] text-text-subtle">{t('comment')}</p>
                    <CommentText comment={session.reviewComment} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {creating && (
        <NewSessionDialog
          open
          {...(cloning ? { initial: cloning } : {})}
          onClose={() => {
            setCreating(false);
            setCloning(null);
          }}
          onSubmit={async (values) => {
            const result = await createReplaySession(values);
            if (!result.ok) return result.error;
            setCreating(false);
            setCloning(null);
            router.push(`/session/?id=${result.id}`);
            return null;
          }}
        />
      )}

      <RenameDialog
        session={renaming && { name: renamed[renaming.id] ?? renaming.name }}
        onClose={() => setRenaming(null)}
        onSave={async (name) => {
          if (!renaming) return null;
          const result = await renameReplaySession(renaming.id, name);
          if (!result.ok) return result.error;
          // As the server stores it: trimmed, inner spaces collapsed.
          setRenamed((previous) => ({ ...previous, [renaming.id]: name.trim().replace(/\s+/g, ' ') }));
          setRenaming(null);
          startTransition(() => router.refresh());
          return null;
        }}
      />

      <ConfirmDialog
        open={deleting !== null}
        title={t('deleteTitle')}
        confirmLabel={t('deleteConfirm')}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          const target = deleting;
          setDeleting(null);
          if (!target) return;
          startTransition(async () => {
            const result = await deleteReplaySession(target.id);
            setError(result.ok ? null : result.error);
            router.refresh();
          });
        }}
      >
        {t.rich('deleteBody', {
          name: deleting?.name ?? '',
          b: (chunks) => <strong className="text-text">{chunks}</strong>,
        })}
      </ConfirmDialog>
      <ConfirmDialog
        open={deletingPicked}
        title={t('deleteSelectedTitle', { count: picked.length })}
        confirmLabel={t('deleteSelectedConfirm', { count: picked.length })}
        onCancel={() => setDeletingPicked(false)}
        onConfirm={() => {
          const ids = picked.map((session) => session.id);
          setDeletingPicked(false);
          if (ids.length === 0) return;
          startTransition(async () => {
            let failure: string | null = null;
            for (const id of ids) {
              const result = await deleteReplaySession(id);
              if (!result.ok) failure = result.error;
            }
            setSelected(new Set());
            setError(failure);
            router.refresh();
          });
        }}
      >
        {t('deleteSelectedBody', { count: picked.length })}
      </ConfirmDialog>
      {pending && <span className="sr-only">{t('working')}</span>}
    </div>
  );
}
