import { useTranslations } from 'next-intl';
import { type ExposureLot, type TradeStats, calmarRatio, exposureStats, formatElapsed, replayCagr } from '@stocky/db/pure';
import { directionClass, formatPrice } from '@/lib/format';
import { type Currency, useCurrency } from '@/lib/currency';

function signedMoney(value: number, currency: Currency): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${formatPrice(Math.abs(value), currency)}`;
}

/** "2d 4h", "3h 20m", "45m": a holding time to the nearest minute. */
function formatDuration(ms: number, t: (key: 'days' | 'hours' | 'minutes', values: Record<string, number>) => string): string {
  const total = Math.round(ms / 60_000);
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const minutes = total % 60;
  if (days > 0) return t('days', { days, hours });
  if (hours > 0) return t('hours', { hours, minutes });
  return t('minutes', { minutes });
}

/** Money with its sign coloured, or a dash when there is none. */
function Signed({ value }: { value: number | null }) {
  const currency = useCurrency();
  if (value === null) return <span className="text-text-subtle">—</span>;
  return <span className={directionClass(value)}>{signedMoney(value, currency)}</span>;
}

/** The session's trading performance, under its headline figures. */
export function StatsRow({ stats, floating, bare = false, compact = false }: { stats: TradeStats; /** The deepest equity fall with open positions marked at the market, when known. */ floating?: { maxDrawdown: number; maxDrawdownPercent: number } | null; /** Without the divider above it. */ bare?: boolean; /** Two columns, for a narrow panel. */ compact?: boolean }) {
  const currency = useCurrency();
  const t = useTranslations('TradeStats');
  const account = useTranslations('Account');
  const frame = bare ? '' : 'mt-3 border-t border-border-subtle pt-3';
  if (stats.trades === 0) {
    return <p className={`${frame} text-[12px] text-text-subtle`}>{t('none')}</p>;
  }
  const profitFactor =
    stats.profitFactor === null ? '—' : Number.isFinite(stats.profitFactor) ? stats.profitFactor.toFixed(2) : '∞';
  return (
    <dl className={`${frame} grid grid-cols-2 gap-x-4 gap-y-2 ${compact ? '' : 'sm:grid-cols-3 lg:grid-cols-5'}`}>
      <Figure label={t('closedTrades')}>
        {stats.trades}{' '}
        <span className="text-text-subtle">{t('winsLosses', { wins: stats.wins, losses: stats.losses })}</span>
      </Figure>
      <Figure label={t('winRate')}>{stats.winRate === null ? '—' : `${(stats.winRate * 100).toFixed(1)}%`}</Figure>
      <Figure label={t('profitFactor')}>
        <span className={stats.profitFactor !== null && stats.profitFactor >= 1 ? 'text-up' : 'text-down'}>
          {profitFactor}
        </span>
      </Figure>
      <Figure label={t('expectancy')}>
        <Signed value={stats.expectancy} />
      </Figure>
      <Figure label={t('maxDrawdown')}>
        {stats.maxDrawdown > 0 ? (
          <span className="text-down">
            −{formatPrice(stats.maxDrawdown, currency)} ({(stats.maxDrawdownPercent * 100).toFixed(1)}%)
          </span>
        ) : (
          '$0.00'
        )}
      </Figure>
      {floating && (
        <Figure label={t('floatingDrawdown')}>
          {floating.maxDrawdown > 0 ? (
            <span className="text-down">
              −{formatPrice(floating.maxDrawdown, currency)} ({(floating.maxDrawdownPercent * 100).toFixed(1)}%)
            </span>
          ) : (
            formatPrice(0, currency)
          )}
        </Figure>
      )}
      <Figure label={t('avgHolding')}>
        {stats.averageHoldingMs === null ? '—' : formatDuration(stats.averageHoldingMs, t)}
      </Figure>
      <Figure label={t('avgWinLoss')}>
        <Signed value={stats.averageWin} /> / <Signed value={stats.averageLoss} />
      </Figure>
      <Figure label={t('largest')}>
        <Signed value={stats.largestWin} /> / <Signed value={stats.largestLoss} />
      </Figure>
      {Object.keys(stats.byExit).length > 0 && (
        <Figure label={t('exits')}>
          {Object.entries(stats.byExit)
            .map(([reason, count]) => `${account(`closeReasons.${reason}.label` as 'closeReasons.MANUAL.label')} ${count}`)
            .join(' · ')}
        </Figure>
      )}
      {Object.keys(stats.byOrderType).length > 0 && (
        <Figure label={t('orderTypes')}>
          {Object.entries(stats.byOrderType)
            .map(([type, count]) => `${account(`types.${type}` as 'types.MARKET')} ${count}`)
            .join(' · ')}
        </Figure>
      )}
      <Figure label={t('maxConsecutive')}>
        <span className="text-up">{t('wins', { count: stats.maxConsecutiveWins })}</span> /{' '}
        <span className="text-down">{t('losses', { count: stats.maxConsecutiveLosses })}</span>
      </Figure>
    </dl>
  );
}

function Figure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-text-subtle">{label}</dt>
      <dd className="tabular text-[13px] leading-snug">{children}</dd>
    </div>
  );
}


/**
 * A replay session's statistics as a two-column table, `elapsedMs` being the market time replayed since the session's start
 * (the last initial bar).
 */
export function ReplayStatsTable({
  stats,
  floating,
  lots,
  initialBalance,
  elapsedMs,
}: {
  stats: TradeStats;
  /** The deepest equity fall with open positions marked at the market; null until it has been worked out. */
  floating: { maxDrawdown: number; maxDrawdownPercent: number } | null;
  lots: readonly ExposureLot[];
  initialBalance: number;
  elapsedMs: number;
}) {
  const t = useTranslations('TradeStats');
  const percent = initialBalance > 0 ? (stats.totalPnl / initialBalance) * 100 : 0;
  const profitFactor =
    stats.profitFactor === null ? '—' : Number.isFinite(stats.profitFactor) ? stats.profitFactor.toFixed(2) : '∞';
  // Calmar against the deeper of the two falls: the open positions' floating losses count too.
  const fall = Math.max(stats.maxDrawdownPercent, floating?.maxDrawdownPercent ?? 0);
  const calmar = calmarRatio(stats.totalPnl, initialBalance, fall, elapsedMs);
  const calmarText = calmar === null ? '—' : Number.isFinite(calmar) ? calmar.toFixed(2) : '∞';
  const cagr = replayCagr(stats.totalPnl, initialBalance, elapsedMs);
  const exposure = exposureStats(lots, initialBalance);
  const perYear = elapsedMs >= 86_400_000 ? (stats.trades / (elapsedMs / (365 * 86_400_000))).toFixed(1) : '—';
  return (
    <dl className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5">
      <StatRow label={t('pnl')}>
        <Amount value={stats.totalPnl} />
      </StatRow>
      <StatRow label={t('pnlPercent')}>
        <span className={directionClass(percent)}>
          {percent > 0 ? '+' : percent < 0 ? '−' : ''}
          {Math.abs(percent).toFixed(2)}%
        </span>
      </StatRow>
      <StatRow label={t('winRate')}>{stats.winRate === null ? '—' : `${(stats.winRate * 100).toFixed(1)}%`}</StatRow>
      <StatRow label={t('maxDrawdownRealizedPercent')}>
        {stats.maxDrawdownPercent > 0 ? (
          <span className="text-down">−{(stats.maxDrawdownPercent * 100).toFixed(1)}%</span>
        ) : (
          '0.0%'
        )}
      </StatRow>
      <StatRow label={t('floatingDrawdown')}>
        {floating === null ? '—' : floating.maxDrawdown > 0 ? <span className="text-down">−{plainAmount(floating.maxDrawdown)}</span> : plainAmount(0)}
      </StatRow>
      <StatRow label={t('floatingDrawdownPercent')}>
        {floating === null ? '—' : floating.maxDrawdownPercent > 0 ? <span className="text-down">−{(floating.maxDrawdownPercent * 100).toFixed(1)}%</span> : '0.0%'}
      </StatRow>
      <StatRow label={t('profitFactor')}>
        <span className={stats.profitFactor === null ? '' : stats.profitFactor >= 1 ? 'text-up' : 'text-down'}>{profitFactor}</span>
      </StatRow>
      <StatRow label={t('calmar')}>{calmarText}</StatRow>
      <StatRow label={t('cagr')}>{cagr === null ? '—' : <Amount value={initialBalance * cagr} />}</StatRow>
      <StatRow label={t('cagrPercent')}>
        {cagr === null ? '—' : <span className={directionClass(cagr)}>{cagr > 0 ? '+' : cagr < 0 ? '−' : ''}{Math.abs(cagr * 100).toFixed(2)}%</span>}
      </StatRow>
      <StatRow label={t('maxPositions')}>{exposure.maxPositions}</StatRow>
      <StatRow label={t('maxCapitalUse')}>{(exposure.maxCapitalUse * 100).toFixed(1)}%</StatRow>
      <StatRow label={t('replayedTime')}>{formatElapsed(elapsedMs)}</StatRow>
      <StatRow label={t('avgHolding')}>
        {stats.averageHoldingMs === null ? '—' : formatDuration(stats.averageHoldingMs, t)}
      </StatRow>
      <StatRow label={t('closedTrades')}>{stats.trades}</StatRow>
      <StatRow label={t('tradesPerYear')}>{perYear}</StatRow>
    </dl>
  );
}

/**
 * One statistic: its name, then its value right aligned. The table is four columns (name, value, name, value), so each
 * statistic is two grid cells, and two statistics share a row.
 */
function StatRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="min-w-0 truncate text-[11px] text-text-subtle" title={label}>
        {label}
      </dt>
      <dd className="tabular whitespace-nowrap text-right text-[12px] leading-snug">{children}</dd>
    </>
  );
}

/** A signed money figure without its currency: the table names none. */
function Amount({ value }: { value: number | null }) {
  if (value === null) return <span className="text-text-subtle">—</span>;
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return <span className={directionClass(value)}>{sign}{plainAmount(value)}</span>;
}

/** An amount with its grouping and no currency mark, e.g. 223,206,485. */
function plainAmount(value: number): string {
  return Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: 2 });
}
