'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import type { PaperPositionRecord } from '@stocky/db';
import { marketRules } from '@stocky/db/pure';
import { directionClass, formatPrice } from '@/lib/format';
import { type Currency, useCurrency } from '@/lib/currency';
import { NumberInput } from '../number-input';

interface ClosePositionDialogProps {
  /** The position to close; null keeps the dialog shut. */
  position: PaperPositionRecord | null;
  /** Its market's name, e.g. "BTC". */
  asset: string;
  /** Latest price, for the estimates. */
  price: number | undefined;
  /** The factor the prices are shown at, when a replay hides them: the estimates are worked out from the real prices. */
  priceScale?: number;
  /** `quantity` is omitted when closing the whole position. */
  onConfirm: (quantity?: string) => void;
  onCancel: () => void;
}

const PRESETS = [0.25, 0.5, 0.75];

/** Enough decimals for any sensible slice of a crypto position. */
const QUANTITY_DECIMALS = 8;

/** A share of a position, down to whole lots where its market trades in lots. */
function sliceOf(quantity: string, fraction: number, lotSize: number): string {
  if (fraction >= 1) return quantity; // exact, with no float rounding at all
  if (lotSize > 0) return String(Math.floor((Number(quantity) * fraction) / lotSize) * lotSize);
  const factor = 10 ** QUANTITY_DECIMALS;
  const slice = Math.floor(Number(quantity) * fraction * factor) / factor;
  return slice.toFixed(QUANTITY_DECIMALS).replace(/\.?0+$/, '');
}

function signedMoney(value: number, currency: Currency): string {
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${formatPrice(Math.abs(value), currency)}`;
}

/**
 * Asks how much of a position to close: an exact quantity, a preset share, or
 * any share on the slider. Shows roughly what that is worth and what it would
 * realise at the current price. Defaults to half of it (all of it when half is less than the market's smallest lot).
 */
export function ClosePositionDialog({
  position,
  asset,
  price,
  priceScale = 1,
  onConfirm,
  onCancel,
}: ClosePositionDialogProps) {
  const currency = useCurrency();
  const t = useTranslations('CloseDialog');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [quantity, setQuantity] = useState('');

  // Start from 50% each time the dialog opens on a position. Keyed on the
  // id: the account reloads every few seconds with fresh objects, and that
  // must not wipe out a quantity the user is in the middle of typing.
  const positionId = position?.id ?? null;
  const openedWith = position?.quantity ?? '';
  useEffect(() => {
    if (positionId) {
      const half = sliceOf(openedWith, 0.5, marketRules(position!.symbolId).lotSize);
      setQuantity(Number(half) > 0 ? half : openedWith);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positionId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (positionId && !dialog.open) dialog.showModal();
    else if (!positionId && dialog.open) dialog.close();
  }, [positionId]);

  const total = position ? Number(position.quantity) : 0;
  const amount = /^\d*\.?\d+$/.test(quantity.trim()) ? Number(quantity) : Number.NaN;
  const valid = Number.isFinite(amount) && amount > 0 && amount <= total;
  const percent = total > 0 && Number.isFinite(amount) ? Math.min(100, Math.max(0, (amount / total) * 100)) : 0;
  const whole = valid && amount === total;

  const entry = position ? Number(position.entryPrice) : 0;
  // The estimates are in the real prices: the shown ones divided by the scale.
  const realEntry = entry / priceScale;
  const realPrice = price === undefined ? undefined : price / priceScale;
  const pnl =
    valid && realPrice !== undefined && position
      ? (position.side === 'LONG' ? realPrice - realEntry : realEntry - realPrice) * amount
      : null;

  const error =
    quantity.trim() === ''
      ? t('enterQuantity')
      : !Number.isFinite(amount)
        ? t('notNumber')
        : amount <= 0
          ? t('notPositive')
          : amount > total
            ? t('tooMuch', { qty: position?.quantity ?? '', asset })
            : null;

  function confirm(event: React.FormEvent): void {
    event.preventDefault();
    if (!valid) return;
    onConfirm(whole ? undefined : quantity.trim());
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={() => {
        if (position) onCancel();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onCancel();
      }}
      aria-labelledby="close-position-title"
      className="m-auto w-[min(400px,calc(100vw-32px))] rounded-card border border-border-subtle bg-surface p-0 text-text shadow-2xl backdrop:bg-black/60"
    >
      {position && (
        <form onSubmit={confirm} noValidate className="p-5">
          <h2 id="close-position-title" className="text-[16px] font-semibold">
            {t('title', { asset, side: position.side })}
          </h2>
          <p className="tabular mt-1 text-[12px] text-text-muted">
            {t('summary', { qty: position.quantity, asset, entry: formatPrice(entry, currency) })}
            {price !== undefined && <> · {t('now', { price: formatPrice(price, currency) })}</>}
          </p>

          <label className="mt-4 block">
            <span className="mb-1.5 block text-[12px] font-medium text-text-muted">
              {t('quantity')}
            </span>
            <span className="flex h-[38px] items-center rounded-inner border border-border-subtle bg-surface focus-within:border-primary">
              <NumberInput
                autoComplete="off"
                autoFocus
                value={quantity}
                onValueChange={setQuantity}
                className="tabular h-full min-w-0 flex-1 bg-transparent px-3 text-[14px] outline-none"
              />
              <span className="pr-3 text-[12px] text-text-subtle">{asset}</span>
            </span>
          </label>

          <div className="mt-2.5 flex items-center gap-3">
            <span className="relative block h-4 min-w-0 flex-1">
            <input
              type="range"
              min={1}
              max={100}
              step={1}
              value={Math.max(1, Math.round(percent))}
              onChange={(event) =>
                setQuantity(
                  sliceOf(position.quantity, Number(event.target.value) / 100, marketRules(position.symbolId).lotSize),
                )
              }
              aria-label={t('share')}
              aria-valuetext={t('shareValue', { percent: Math.round(percent) })}
              className="m-0 block h-4 w-full cursor-pointer accent-[var(--primary)]"
            />
            {PRESETS.map((fraction) => {
              const at = fraction * 100;
              return (
                <button
                  key={fraction}
                  type="button"
                  onClick={() => setQuantity(sliceOf(position.quantity, fraction, marketRules(position.symbolId).lotSize))}
                  aria-label={`${at}%`}
                  title={`${at}%`}
                  tabIndex={-1}
                  style={{ left: `calc(8px + (100% - 16px) * ${(at - 1) / 99})` }}
                  className="absolute top-1/2 z-10 h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full border border-border-strong bg-white p-0"
                />
              );
            })}
            </span>
            <span className="tabular w-11 text-right text-[12px] text-text-muted">
              {Math.round(percent)}%
            </span>
          </div>

          <dl className="tabular mt-4 space-y-1 rounded-inner bg-bg px-3 py-2.5 text-[12px]">
            <div className="flex justify-between">
              <dt className="text-text-muted">{t('value')}</dt>
              <dd className="font-medium">
                {valid && realPrice !== undefined ? formatPrice(amount * realPrice, currency) : '—'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-text-muted">{t('pnl')}</dt>
              <dd className={`font-medium ${pnl === null ? '' : directionClass(pnl)}`}>
                {pnl === null ? '—' : signedMoney(pnl, currency)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-text-muted">{t('staysOpen')}</dt>
              <dd>
                {!valid
                  ? '—'
                  : whole
                    ? t('wholeCloses')
                    : `${Number((total - amount).toFixed(QUANTITY_DECIMALS))} ${asset}`}
              </dd>
            </div>
          </dl>
          <p className="mt-1.5 text-[11px] text-text-subtle">
            {t('note')}
          </p>

          {error && quantity.trim() !== '' && (
            <p role="alert" className="mt-3 rounded-inner border border-down/30 bg-down-soft px-3 py-2 text-[12px] text-down">
              {error}
            </p>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-inner border border-border-subtle px-4 py-2 text-[13px] font-medium transition-colors hover:border-border-strong"
            >
              {t('cancel')}
            </button>
            <button
              type="submit"
              disabled={!valid}
              className="rounded-inner bg-down px-4 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              {whole ? t('closePosition') : valid ? t('closeAmount', { qty: quantity.trim(), asset }) : t('close')}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
