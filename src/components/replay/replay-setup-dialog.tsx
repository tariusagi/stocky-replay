'use client';

import { VIETNAM_TIME_ZONE } from '@/lib/vietnam-time';
import { DATE_LOCALES } from '@/i18n/locales';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { INTERVALS, type Interval, intervalToMs } from '@stocky/core';
import { priceCurrency } from '@/lib/format';
import { parseExcludedSymbols } from '@/lib/replay-exclude';
import {
  DEFAULT_MIN_REPLAY_YEARS,
  DEFAULT_REPLAY_BALANCE,
  MAX_REPLAY_YEARS,
  MIN_REPLAY_YEARS,
  type ReplayFillMode,
  type ReplaySetup,
  type ReplaySymbolOption,
  formatReplayTime,
  fromDateTimeInput,
  replayStartRange,
  toDateTimeInput,
} from '@/lib/replay';
import { type TradingCosts, defaultCosts } from '@stocky/db/pure';
import { DEFAULT_RSI_START, sanitizeRsiStart } from '@/lib/replay-rsi-start';
import { type CostsInput, CostsFields, costsInput, costsValue } from '../costs-fields';
import { NumberInput } from '../number-input';
import { fitTextareaHeight, useAutoHeight } from '@/lib/use-auto-height';
import { DEFAULT_MIN_AVERAGE_VOLUME, type RandomExchange } from '@/lib/replay-exclude';

export interface ReplaySetupValues {
  name: string;
  description?: string;
  symbolId: string;
  setup: ReplaySetup;
  /** The symbol is drawn at random by the server and stays hidden until the session is finished. */
  randomSymbol?: boolean;
  /** With `randomSymbol`: the tickers the draw leaves out, comma separated. */
  excludeSymbols?: string;
  /** With `randomSymbol`: the draw leaves out every symbol of the reader's finished sessions. */
  excludeReplayed?: boolean;
  /** With `randomSymbol`: the exchanges the draw picks from (HOSE, HNX, UPCOM). */
  exchanges?: RandomExchange[];
  /** With `randomSymbol`: the least average daily volume (shares) the draw accepts. */
  minAverageVolume?: number;
  /** The session has no Reset button. */
  disableReset?: boolean;
}

/** A session's settings to start a new one from (Clone): every field as the dialog would send it. */
export interface ReplaySetupInitial {
  name: string;
  description: string;
  /** Null when the symbol was drawn at random (and so is not known here). */
  symbolId: string | null;
  randomSymbol: boolean;
  disableReset: boolean;
  setup: ReplaySetup & { costs: TradingCosts };
}

interface ReplaySetupDialogProps {
  open: boolean;
  /** `reset` keeps the symbol and name, and warns that everything else goes. */
  mode: 'create' | 'reset';
  symbols: readonly ReplaySymbolOption[];
  /** The symbol, fixed, when resetting. */
  symbolId?: string;
  initialInterval?: Interval;
  initialBalance?: string;
  /** Reset: the session's symbol is drawn at random and hidden, so the reset draws a new one (the draw's options are offered). */
  redrawSymbol?: boolean;
  /** Create: the settings to begin with (a clone), each still editable. */
  initial?: ReplaySetupInitial;
  onClose: () => void;
  /** Resolves to an error to show, or null once done. */
  onSubmit: (values: ReplaySetupValues) => Promise<string | null>;
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="flex rounded-inner bg-bg p-0.5" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`flex-1 rounded-[7px] px-2.5 py-1.5 text-[12px] transition-colors ${
            value === option.value ? 'bg-surface font-medium text-text' : 'text-text-muted hover:text-text'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}


/** A small "i" that shows a tip on hover or focus: the dialog's guide text lives here, to save room. */
function Tip({ text }: { text: string }) {
  return (
    <span
      title={text}
      aria-label={text}
      tabIndex={0}
      className="ml-1.5 inline-flex h-3.5 w-3.5 shrink-0 cursor-help items-center justify-center rounded-full border border-border-strong text-[9px] font-semibold leading-none text-text-subtle"
    >
      i
    </span>
  );
}

const EXCLUDE_REPLAYED_KEY = 'stocky.replay.excludeReplayed';

/** Where the excluded tickers are remembered in this browser. */
const EXCLUDE_KEY = 'stocky.replay.excludeSymbols';
const EXCHANGES_KEY = 'stocky.replay.randomExchanges';
const MIN_VOLUME_KEY = 'stocky.replay.minAverageVolume';
const RANDOM_EXCHANGE_OPTIONS: readonly RandomExchange[] = ['HOSE', 'HNX', 'UPCOM'];

/** The stocks a new session can be started on by name: HOSE only. */
const isHose = (symbol: ReplaySymbolOption) => symbol.id.startsWith('HOSE:');
/** How many matches the list shows at once. */
const MAX_MATCHES = 8;

/**
 * Type a ticker, pick it from the matches shown as you type: those starting with the text first, then those containing it.
 * The chosen symbol stays until another is picked; leaving the field without picking puts the chosen one's ticker back.
 */
function SymbolCombobox({
  options,
  value,
  onChange,
  disabled,
  placeholder,
  emptyText,
  label,
}: {
  options: readonly ReplaySymbolOption[];
  value: string;
  onChange: (id: string) => void;
  disabled: boolean;
  placeholder: string;
  emptyText: string;
  label: string;
}) {
  const chosen = options.find((option) => option.id === value);
  const [text, setText] = useState(chosen?.label ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  // The field shows the chosen ticker whenever it is not being edited.
  useEffect(() => {
    if (!open) setText(chosen?.label ?? '');
  }, [chosen, open]);
  const matches = useMemo(() => {
    const query = text.trim().toUpperCase();
    if (!query || query === chosen?.label.toUpperCase()) return options.slice(0, MAX_MATCHES);
    const starts: ReplaySymbolOption[] = [];
    const contains: ReplaySymbolOption[] = [];
    for (const option of options) {
      const name = option.label.toUpperCase();
      if (name.startsWith(query)) starts.push(option);
      else if (name.includes(query)) contains.push(option);
    }
    return [...starts, ...contains].slice(0, MAX_MATCHES);
  }, [text, options, chosen]);
  function pick(option: ReplaySymbolOption): void {
    onChange(option.id);
    setText(option.label);
    setOpen(false);
  }
  return (
    <div className="relative">
      <input
        type="text"
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        aria-autocomplete="list"
        value={text}
        disabled={disabled}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        onFocus={(event) => {
          setOpen(true);
          event.currentTarget.select();
        }}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setText(event.target.value.toUpperCase());
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setOpen(true);
            setActive((index) => Math.min(index + 1, matches.length - 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActive((index) => Math.max(index - 1, 0));
          } else if (event.key === 'Enter' && open) {
            // Enter picks the highlighted match, not the form's submit.
            event.preventDefault();
            const option = matches[active];
            if (option) pick(option);
          } else if (event.key === 'Escape' && open) {
            // Closes the list, not the dialog.
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
          }
        }}
        className={`${FIELD} disabled:opacity-50`}
      />
      {open && !disabled && (
        <ul role="listbox" className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-inner border border-border-subtle bg-surface py-1 shadow-lg">
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-[12px] text-text-subtle">{emptyText}</li>
          ) : (
            matches.map((option, index) => (
              <li
                key={option.id}
                role="option"
                aria-selected={option.id === value}
                // mousedown, before the field's blur closes the list.
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(option);
                }}
                onMouseEnter={() => setActive(index)}
                className={`cursor-pointer px-3 py-1.5 text-[13px] ${index === active ? 'bg-bg' : ''} ${option.id === value ? 'font-medium' : ''}`}
              >
                {option.label}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

const FIELD =
  'h-[38px] w-full rounded-inner border border-border-subtle bg-surface px-3 text-[14px] outline-none focus:border-primary';

/**
 * The form behind New session and Reset: symbol, balance, timeframe, a start
 * (chosen or random), whether dates are hidden, and how a bar that reaches two
 * levels is settled. Built on the native `<dialog>`, like ConfirmDialog.
 */
export function ReplaySetupDialog({
  open,
  mode,
  symbols,
  symbolId: fixedSymbolId,
  initialInterval = '1d',
  initialBalance = DEFAULT_REPLAY_BALANCE,
  redrawSymbol = false,
  initial,
  onClose,
  onSubmit,
}: ReplaySetupDialogProps) {
  const t = useTranslations('ReplaySetup');
  const locale = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  // A clone of a random-symbol session starts on a Vietnamese stock, the market its symbol is drawn from.
  const [symbolId, setSymbolId] = useState(
    fixedSymbolId ??
      (initial?.symbolId && symbols.some((s) => s.id === initial.symbolId && isHose(s)) ? initial.symbolId : null) ??
      symbols.find(isHose)?.id ??
      '',
  );
  const [name, setName] = useState(initial?.name ?? '');
  const [nameEdited, setNameEdited] = useState(initial !== undefined);
  const [description, setDescription] = useState(initial?.description ?? '');
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  useAutoHeight(descriptionRef, description);
  const [balance, setBalance] = useState(initial?.setup.initialBalance ?? initialBalance);
  const [interval, setTimeframe] = useState<Interval>(initial?.setup.interval ?? initialInterval);
  const [startMode, setStartMode] = useState<'random' | 'pick'>(
    initial && initial.setup.startTime !== null ? 'pick' : 'random',
  );
  const [startInput, setStartInput] = useState(
    initial && initial.setup.startTime !== null ? toDateTimeInput(initial.setup.startTime) : '',
  );
  const [hideDates, setHideDates] = useState(initial?.setup.hideDates ?? true);
  const [fillMode, setFillMode] = useState<ReplayFillMode>(initial?.setup.fillMode ?? 'WORST_CASE');
  const [costs, setCosts] = useState<CostsInput>(costsInput(initial?.setup.costs ?? defaultCosts('VND')));
  // A clone's costs are its own until another market is picked.
  const clonedCurrencyRef = useRef<string | null>(
    initial ? (initial.randomSymbol ? 'VND' : priceCurrency(initial.symbolId ?? '')) : null,
  );
  const [randomSymbol, setRandomSymbol] = useState(initial?.randomSymbol ?? false);
  // The tickers a random draw leaves out, remembered in this browser for the next session.
  const [excludeSymbols, setExcludeSymbols] = useState('');
  const [excludeReplayed, setExcludeReplayed] = useState(true);
  useEffect(() => {
    try {
      setExcludeSymbols(localStorage.getItem(EXCLUDE_KEY) ?? '');
      setExcludeReplayed(localStorage.getItem(EXCLUDE_REPLAYED_KEY) !== 'false');
    } catch {
      // Storage blocked: start empty.
    }
  }, []);
  // The exchanges the draw picks from (HOSE alone to begin with) and its volume floor, remembered in this browser too.
  const [exchanges, setExchanges] = useState<RandomExchange[]>(['HOSE']);
  const [minVolume, setMinVolume] = useState(String(DEFAULT_MIN_AVERAGE_VOLUME));
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(EXCHANGES_KEY) ?? 'null') as unknown;
      if (Array.isArray(saved)) {
        const valid = RANDOM_EXCHANGE_OPTIONS.filter((option) => saved.includes(option));
        if (valid.length > 0) setExchanges(valid);
      }
      const volume = localStorage.getItem(MIN_VOLUME_KEY);
      if (volume !== null && /^\d+$/.test(volume)) setMinVolume(volume);
    } catch {
      // Storage blocked or unreadable: keep the defaults.
    }
  }, []);
  const [disableReset, setDisableReset] = useState(initial?.disableReset ?? false);
  // The prices shown multiplied by a random factor until the session is finished: a new session only.
  const [obscurePrice, setObscurePrice] = useState(initial?.setup.obscurePrice ?? false);
  // The start is asked to be where RSI(14) is above or below a level: off to begin with, and then below 30.
  // With a random start: the years of bars that must follow it.
  const [minYears, setMinYears] = useState(
    initial?.setup.minYears ?? DEFAULT_MIN_REPLAY_YEARS,
  );
  const [rsiOn, setRsiOn] = useState(false);
  const [rsiOp, setRsiOp] = useState<'above' | 'below'>(DEFAULT_RSI_START.op);
  const [rsiValue, setRsiValue] = useState(String(DEFAULT_RSI_START.value));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Drawn at random from the dropdown's market: every other setting works as for a chosen symbol, and the server draws one it fits.
  const blind = mode === 'create' && randomSymbol;
  // The symbol is drawn at random now: for a new session that asks for it, and for a reset of one whose symbol is hidden (it is drawn again).
  const drawing = blind || (mode === 'reset' && redrawSymbol);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setError(null);
      dialog.showModal();
      // Shown now: a description prefilled by a clone is measured for its real height.
      fitTextareaHeight(descriptionRef.current);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const symbol = symbols.find((s) => s.id === symbolId);
  const hoseSymbols = useMemo(() => symbols.filter(isHose), [symbols]);
  const range = useMemo(() => (symbol ? replayStartRange(symbol, interval) : null), [symbol, interval]);
  // The timeframes this symbol has the history for: every one for crypto;
  // hourly and coarser, or daily and coarser, for a Vietnamese stock.
  const timeframes = useMemo(
    () => (symbol ? INTERVALS.filter((option) => replayStartRange(symbol, option) !== null) : [...INTERVALS]),
    [symbol],
  );
  useEffect(() => {
    if (timeframes.length > 0 && !timeframes.includes(interval)) setTimeframe(timeframes[0]!);
  }, [timeframes, interval]);
  // Bars finer than the timeframe to settle a two-level bar with, if any.
  const finest = symbol?.bases?.[0]?.base ?? '1m';
  const finerBars = intervalToMs(finest) < intervalToMs(interval);
  useEffect(() => {
    if (!finerBars && fillMode === 'MINUTE') setFillMode('WORST_CASE');
  }, [finerBars, fillMode]);
  // A new session starts with $100,000, or a billion dong for a Vietnamese stock,
  // until the user types a balance of their own.
  const [balanceEdited, setBalanceEdited] = useState(initial !== undefined);
  useEffect(() => {
    if (mode !== 'create' || balanceEdited || !symbol) return;
    // A random symbol is a Vietnamese stock, so its balance is in dong.
    setBalance(randomSymbol || priceCurrency(symbol.id) === 'VND' ? '1000000000' : DEFAULT_REPLAY_BALANCE);
  }, [mode, balanceEdited, symbol, randomSymbol]);
  // Its costs follow the market: Vietnamese stocks' fee and tax, none on crypto.
  const symbolCurrency = symbol ? priceCurrency(symbol.id) : null;
  useEffect(() => {
    if (mode !== 'create' || !symbolCurrency) return;
    if (clonedCurrencyRef.current === symbolCurrency) return;
    clonedCurrencyRef.current = null;
    setCosts(costsInput(defaultCosts(symbolCurrency)));
  }, [mode, symbolCurrency]);

  // A new session is named after its symbol until the user names it.
  useEffect(() => {
    if (mode === 'create' && !nameEdited && blind) setName(t('defaultNameRandom'));
    else if (mode === 'create' && !nameEdited && symbol) setName(t('defaultName', { symbol: symbol.label }));
  }, [mode, nameEdited, symbol, blind]);

  // Keep a picked start inside what this symbol and timeframe allow.
  useEffect(() => {
    if (!range) return;
    const picked = fromDateTimeInput(startInput);
    if (picked === null) {
      setStartInput(toDateTimeInput(Math.round((range.min + range.max) / 2 / 60_000) * 60_000));
    } else if (picked < range.min) {
      setStartInput(toDateTimeInput(range.min));
    } else if (picked > range.max) {
      setStartInput(toDateTimeInput(range.max));
    }
  }, [range, startInput]);

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    if (!symbol || !range) {
      setError(t('noHistory'));
      return;
    }
    const startTime = startMode === 'pick' ? fromDateTimeInput(startInput) : null;
    if (startMode === 'pick' && startTime === null) {
      setError(t('pickStart'));
      return;
    }
    if (drawing && exchanges.length === 0) {
      setError(t('pickExchange'));
      return;
    }
    const rsiStart = rsiOn ? sanitizeRsiStart({ op: rsiOp, value: rsiValue }) : null;
    if (rsiOn && !rsiStart) {
      setError(t('badRsiStart'));
      return;
    }
    setBusy(true);
    const problem = await onSubmit({
      name,
      ...(mode === 'create' ? { description } : {}),
      symbolId,
      randomSymbol: blind,
      ...(drawing
        ? { excludeSymbols, excludeReplayed, exchanges, minAverageVolume: Number(minVolume.replace(/[,\s]/g, '') || DEFAULT_MIN_AVERAGE_VOLUME) }
        : {}),
      disableReset: mode === 'create' && disableReset,
      setup: {
        initialBalance: balance.replace(/[,\s$]/g, ''),
        interval,
        startTime,
        hideDates,
        fillMode,
        ...(rsiStart ? { rsiStart } : {}),
        ...(startMode === 'random' ? { minYears } : {}),
        ...(mode === 'create' ? { costs: costsValue(costs), obscurePrice } : {}),
      },
    });
    setBusy(false);
    setError(problem);
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={() => {
        if (open) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      aria-labelledby="replay-setup-title"
      className="m-auto w-[min(440px,calc(100vw-32px))] rounded-card border border-border-subtle bg-surface p-0 text-text shadow-2xl backdrop:bg-black/60"
    >
      <form onSubmit={(event) => void submit(event)} className="space-y-3.5 p-5">
        <h2 id="replay-setup-title" className="text-[16px] font-semibold">
          {mode === 'create' ? t('newTitle') : t('resetTitle')}
        </h2>
        {mode === 'reset' && (
          <p className="rounded-inner border border-down/30 bg-down-soft px-3 py-2 text-[12px] leading-relaxed text-down">
            {t('resetWarning')}
          </p>
        )}

        {mode === 'create' && (
          <label className="block">
            <span className="mb-1.5 block text-[12px] font-medium text-text-muted">{t('name')}</span>
            <input
              value={name}
              maxLength={60}
              onChange={(event) => {
                setName(event.target.value);
                setNameEdited(true);
              }}
              className={FIELD}
            />
          </label>
        )}

        {mode === 'create' && (
          <label className="block">
            <span className="mb-1.5 block text-[12px] font-medium text-text-muted">{t('description')}</span>
            <textarea
              ref={descriptionRef}
              value={description}
              maxLength={1000}
              rows={3}
              placeholder={t('descriptionPlaceholder')}
              onChange={(event) => setDescription(event.target.value)}
              className={`${FIELD} h-auto resize-none overflow-hidden py-2`}
            />
          </label>
        )}

        <div className="block">
          <span className="mb-1.5 flex justify-between text-[12px] font-medium text-text-muted">
            {t('symbol')}
            {symbol && (
              <span className="font-normal text-text-subtle">
                {t('historyFrom', {
                  date: new Intl.DateTimeFormat(DATE_LOCALES[locale], {
                    month: 'short',
                    year: 'numeric',
                    timeZone: VIETNAM_TIME_ZONE,
                  }).format(symbol.firstTime),
                })}
              </span>
            )}
          </span>
          {mode === 'create' ? (
            <SymbolCombobox
              options={hoseSymbols}
              value={symbolId}
              onChange={setSymbolId}
              disabled={randomSymbol}
              placeholder={t('symbolPlaceholder')}
              emptyText={t('symbolNoMatch')}
              label={t('symbol')}
            />
          ) : (
            <div className={`${FIELD} flex items-center bg-bg text-text-muted`}>{symbol?.label ?? symbolId}</div>
          )}
        </div>

        <div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={rsiOn}
                onChange={(event) => setRsiOn(event.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              {t('rsiStart')}
              <Tip text={t('rsiStartHint')} />
            </label>
            <select
              value={rsiOp}
              onChange={(event) => setRsiOp(event.target.value as 'above' | 'below')}
              disabled={!rsiOn}
              aria-label={t('rsiStart')}
              className="h-[30px] rounded-inner border border-border-subtle bg-surface px-2 text-[13px] outline-none focus:border-primary disabled:opacity-50"
            >
              <option value="below">{t('rsiBelow')}</option>
              <option value="above">{t('rsiAbove')}</option>
            </select>
            <input
              type="number"
              min={1}
              max={99}
              step="any"
              value={rsiValue}
              onChange={(event) => setRsiValue(event.target.value)}
              disabled={!rsiOn}
              aria-label={t('rsiLevel')}
              className="tabular h-[30px] w-[72px] rounded-inner border border-border-subtle bg-surface px-2 text-[13px] outline-none focus:border-primary disabled:opacity-50"
            />
          </div>
        </div>

        {mode === 'create' && (
          <div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
              <label className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={randomSymbol}
                  onChange={(event) => setRandomSymbol(event.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                {t('randomSymbol')}
                <Tip text={t('randomSymbolHint')} />
              </label>
              <label className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={obscurePrice}
                  onChange={(event) => setObscurePrice(event.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                {t('obscurePrice')}
                <Tip text={t('obscurePriceHint')} />
              </label>
              <label className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={disableReset}
                  onChange={(event) => setDisableReset(event.target.checked)}
                  className="h-4 w-4 accent-primary"
                />
                {t('disableReset')}
                <Tip text={t('disableResetHint')} />
              </label>
            </div>
          </div>
        )}

        {drawing && (
          <div>
            {drawing && (
              <div className="mt-3">
                <span className="mb-1.5 flex items-center text-[12px] font-medium text-text-muted">
                  {t('exchanges')}
                  {mode === 'reset' && <Tip text={t('resetRedrawHint')} />}
                </span>
                <div className="flex flex-wrap gap-x-5 gap-y-1.5">
                  {RANDOM_EXCHANGE_OPTIONS.map((option) => (
                    <label key={option} className="flex items-center gap-2 text-[13px]">
                      <input
                        type="checkbox"
                        checked={exchanges.includes(option)}
                        onChange={(event) => {
                          const next = RANDOM_EXCHANGE_OPTIONS.filter((o) =>
                            o === option ? event.target.checked : exchanges.includes(o),
                          );
                          setExchanges(next);
                          try {
                            localStorage.setItem(EXCHANGES_KEY, JSON.stringify(next));
                          } catch {
                            // Storage blocked: kept until the page is left.
                          }
                        }}
                        className="h-4 w-4 accent-primary"
                      />
                      {option}
                    </label>
                  ))}
                </div>
              </div>
            )}
            {drawing && (
              <label className="mt-3 block">
                <span className="mb-1.5 flex items-center text-[12px] font-medium text-text-muted">
                  {t('minVolume')}
                  <Tip text={t('minVolumeHint')} />
                </span>
                <NumberInput
                  value={minVolume}
                  onValueChange={(value) => {
                    setMinVolume(value);
                    try {
                      localStorage.setItem(MIN_VOLUME_KEY, value.replace(/[,\s]/g, ''));
                    } catch {
                      // Storage blocked: kept until the page is left.
                    }
                  }}
                  className={`${FIELD} tabular`}
                />
              </label>
            )}
            {drawing && (
              <label className="mt-3 flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={excludeReplayed}
                  onChange={(event) => {
                    setExcludeReplayed(event.target.checked);
                    try {
                      localStorage.setItem(EXCLUDE_REPLAYED_KEY, String(event.target.checked));
                    } catch {
                      // Storage blocked: kept until the page is left.
                    }
                  }}
                  className="h-4 w-4 accent-primary"
                />
                {t('excludeReplayed')}
                <Tip text={t('excludeReplayedHint')} />
              </label>
            )}
            {drawing && (
              <label className="mt-3 block">
                <span className="mb-1.5 flex items-center text-[12px] font-medium text-text-muted">
                  {t('excludeSymbols')}
                  <Tip text={t('excludeSymbolsHint', { count: parseExcludedSymbols(excludeSymbols).length })} />
                </span>
                <input
                  type="text"
                  value={excludeSymbols}
                  onChange={(event) => {
                    const next = event.target.value.toUpperCase();
                    setExcludeSymbols(next);
                    try {
                      localStorage.setItem(EXCLUDE_KEY, next);
                    } catch {
                      // Storage blocked: kept until the page is left.
                    }
                  }}
                  placeholder={t('excludeSymbolsPlaceholder')}
                  spellCheck={false}
                  autoComplete="off"
                  className={FIELD}
                />
              </label>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="mb-1.5 block text-[12px] font-medium text-text-muted">{t('initialBalance')}</span>
            <NumberInput
              value={balance}
              onValueChange={(value) => {
                setBalance(value);
                setBalanceEdited(true);
              }}
              className={`${FIELD} tabular`}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[12px] font-medium text-text-muted">{t('initialTimeframe')}</span>
            <select
              value={interval}
              onChange={(event) => setTimeframe(event.target.value as Interval)}
              className={FIELD}
            >
              {timeframes.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </div>

        {mode === 'create' && <CostsFields value={costs} onChange={setCosts} />}

        <div>
          <span className="mb-1.5 flex items-center text-[12px] font-medium text-text-muted">
            {t('startDate')}
            {range && (
              <Tip
                text={t('rangeHint', {
                  min: formatReplayTime(range.min, locale),
                  max: formatReplayTime(range.max, locale),
                })}
              />
            )}
          </span>
          <Segmented
            label={t('startDate')}
            value={startMode}
            onChange={setStartMode}
            options={[
              { value: 'random', label: t('random') },
              { value: 'pick', label: t('pickDate') },
            ]}
          />
          {startMode === 'random' && (
            <div className="mt-2 flex items-center gap-2">
              <span className="flex items-center text-[12px] font-medium text-text-muted">
                {t('minYears')}
                <Tip text={t('minYearsHint')} />
              </span>
              <div className="ml-auto flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMinYears((years) => Math.max(MIN_REPLAY_YEARS, years - 1))}
                  disabled={minYears <= MIN_REPLAY_YEARS}
                  aria-label={t('minYearsLess')}
                  className="flex h-[30px] w-[30px] items-center justify-center rounded-inner border border-border-subtle text-[16px] leading-none text-text-muted hover:border-border-strong hover:text-text disabled:opacity-40"
                >
                  −
                </button>
                <input
                  type="number"
                  min={MIN_REPLAY_YEARS}
                  max={MAX_REPLAY_YEARS}
                  step={1}
                  value={minYears}
                  onChange={(event) => {
                    const value = Math.round(Number(event.target.value));
                    if (Number.isFinite(value)) setMinYears(Math.min(MAX_REPLAY_YEARS, Math.max(MIN_REPLAY_YEARS, value)));
                  }}
                  aria-label={t('minYears')}
                  className="tabular h-[30px] w-[56px] rounded-inner border border-border-subtle bg-surface px-2 text-center text-[13px] outline-none focus:border-primary"
                />
                <button
                  type="button"
                  onClick={() => setMinYears((years) => Math.min(MAX_REPLAY_YEARS, years + 1))}
                  disabled={minYears >= MAX_REPLAY_YEARS}
                  aria-label={t('minYearsMore')}
                  className="flex h-[30px] w-[30px] items-center justify-center rounded-inner border border-border-subtle text-[16px] leading-none text-text-muted hover:border-border-strong hover:text-text disabled:opacity-40"
                >
                  +
                </button>
                <span className="ml-1 text-[12px] text-text-muted">{t('years')}</span>
              </div>
            </div>
          )}
          {startMode === 'pick' && range && (
            <input
              type="datetime-local"
              value={startInput}
              min={toDateTimeInput(range.min)}
              max={toDateTimeInput(range.max)}
              onChange={(event) => setStartInput(event.target.value)}
              className={`${FIELD} tabular mt-2`}
              aria-label={t('startDateTime')}
            />
          )}
          {!range && <p className="mt-1.5 text-[11px] leading-relaxed text-text-subtle">{t('noHistoryHere')}</p>}
        </div>

        <div>
          <span className="mb-1.5 flex items-center text-[12px] font-medium text-text-muted">
            {t('dates')}
            <Tip text={hideDates ? t('hiddenHint') : t('shownHint')} />
          </span>
          <Segmented
            label={t('dates')}
            value={hideDates ? 'hidden' : 'shown'}
            onChange={(value) => setHideDates(value === 'hidden')}
            options={[
              { value: 'hidden', label: t('hidden') },
              { value: 'shown', label: t('shown') },
            ]}
          />
        </div>

        {finerBars && (
          <div>
            <span className="mb-1.5 flex items-center text-[12px] font-medium text-text-muted">
              {t('twoLevels')}
              <Tip
                text={
                  fillMode === 'WORST_CASE' ? t('worstCaseHint') : finest === '1m' ? t('minuteHint') : t('finerHint', { base: finest })
                }
              />
            </span>
            <Segmented
              label={t('twoLevels')}
              value={fillMode}
              onChange={setFillMode}
              options={[
                { value: 'WORST_CASE', label: t('worstCase') },
                { value: 'MINUTE', label: finest === '1m' ? t('minute') : t('finer', { base: finest }) },
              ]}
            />
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-inner border border-down/30 bg-down-soft px-3 py-2 text-[12px] text-down">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-inner border border-border-subtle px-4 py-2 text-[13px] font-medium transition-colors hover:border-border-strong"
          >
            {t('cancel')}
          </button>
          <button
            type="submit"
            disabled={busy || !range}
            className={`rounded-inner px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50 ${
              mode === 'reset' ? 'bg-down' : 'bg-primary'
            }`}
          >
            {busy ? t('working') : mode === 'create' ? t('start') : t('resetConfirm')}
          </button>
        </div>
      </form>
    </dialog>
  );
}
