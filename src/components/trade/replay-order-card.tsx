'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import type { SymbolRef } from '@stocky/core';
import type { OrderType } from '@stocky/db/pure';
import { conformToMarket, marginFor, marketRules, openingCost, type TradingCosts, roundDownToLot, sizeByRisk } from '@stocky/db/pure';
import type { PaperOrderInput } from '@/app/trade/actions';
import type { ActionResult } from '@/lib/action-helpers';
import { saveTradeSettings } from '@/app/actions/trade-settings';
import { displayTicker, formatPrice, priceDecimals } from '@/lib/format';
import { HIDDEN_SYMBOL_LABEL } from '@/lib/hidden-symbol';
import { useHiddenSymbol } from '@/lib/hidden-symbol-context';
import { formatNotice } from '@/lib/notice';
import { useCurrency } from '@/lib/currency';
import { type Level, type OrderPlan, clampTo, levelBounds, planOrder } from '@/lib/replay-order-plan';
import type { TradeSettings } from '@/lib/trade-settings';
import type { ChartPriceLine } from '../price-chart';
import { NumberInput } from '../number-input';
import { DRAFT_OWNER } from './order-card';

interface ReplayOrderCardProps {
  /** Sends the order into the replay session. */
  onSubmitOrder: (input: PaperOrderInput) => Promise<ActionResult>;
  symbolId: string;
  symbol: SymbolRef | undefined;
  /** The price now: the latest replayed bar's close. */
  marketPrice: number | undefined;
  availableCash: number;
  equity: number;
  initialTradeSettings: TradeSettings;
  /** The lines of the order being set up, for the chart. */
  onPreview: (lines: ChartPriceLine[]) => void;
  /** Called after an order is accepted, with what happened, for a toast. */
  onPlaced: (message: string) => void;
  /** The ATR(14) of the chart's timeframe at the replay clock: the unit of the levels. */
  atr: number | null;
  /** A line of the order dropped on the chart at a new price. */
  draftMove?: { id: string; price: number; seq: number } | null;
  /** The take profit line of the order being set up was removed from the chart (right click): `seq` makes a repeat count. */
  draftRemove?: { seq: number } | null;
  /** The session's trading costs, for the fees in the cash an order needs. */
  costs?: TradingCosts;
  onPickError?: (message: string) => void;
  /** Told when the idea pop-up opens or closes, so the replay can wait while it is open. */
  onAskingIdea?: (open: boolean) => void;
  /**
   * The factor the prices here are shown at (a replay that hides its real prices): the levels and the price are the shown ones, and the
   * size, the cash and the risk are worked out from the real ones. 1 when they are real.
   */
  priceScale?: number;
  /** The previous day's close, in the real price: the day's price band is taken from it, as the engine takes it. Null where there is none. */
  dayReference?: number | null;
}

/** Only market orders are offered here: they fill at the next day's open. */
const TABS: OrderType[] = ['MARKET'];

/** A draft line's id and the level it stands for. */
const DRAFT_LEVELS: Record<string, Level> = {
  'draft-entry': 'entry',
  'draft-limit': 'limit',
  'draft-sl': 'sl',
  'draft-tp': 'tp',
};

const num = (value: string): number => (/^\d*\.?\d+$/.test(value.trim()) ? Number(value) : Number.NaN);

/**
 * The order ticket of a bar replay session: long only, with one button. Buy puts the order's lines on the chart, each at a distance of the
 * ATR(14) (the stop loss 3 ATR and the take profit 6 ATR from the entry, the entry itself by the order type); they can be dragged where the
 * order stays valid. Confirm places it, sized so the stop loss costs the risk set here, and Cancel drops it.
 */
const DEFAULT_CASH_LIMIT = 100;

export function ReplayOrderCard({
  onSubmitOrder,
  symbolId,
  symbol,
  marketPrice,
  availableCash,
  equity,
  initialTradeSettings,
  onPreview,
  onPlaced,
  atr,
  draftMove,
  draftRemove,
  costs,
  onPickError,
  onAskingIdea,
  priceScale = 1,
  dayReference = null,
}: ReplayOrderCardProps) {
  const currency = useCurrency();
  const t = useTranslations('ReplayTicket');
  const orders = useTranslations('OrderCard');
  const trading = useTranslations('Trading');
  const fields = useTranslations('Fields');
  const [pending, startTransition] = useTransition();
  const hideSymbol = useHiddenSymbol();
  const rules = marketRules(symbolId);
  const [type, setType] = useState<OrderType>('MARKET');
  /** The levels while the order is being set up; null when no order is. */
  const [plan, setPlan] = useState<OrderPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [riskUnit, setRiskUnit] = useState(initialTradeSettings.riskUnit);
  const [riskValue, setRiskValue] = useState(initialTradeSettings.riskValue);
  /** The risk is all the cash there is: set for each new order, on until the reader unticks it or types a risk. */
  const [maxCash, setMaxCash] = useState(false);
  /** The share of the available cash this order may tie up, in %: 100 for each new order until the reader moves the slider. */
  const [cashLimit, setCashLimit] = useState(DEFAULT_CASH_LIMIT);
  const settingUp = plan !== null;
  /** Confirm was pressed: the pop-up asks for the idea before the order is placed. */
  const [asking, setAsking] = useState(false);
  const [idea, setIdea] = useState('');
  const ideaDialog = useRef<HTMLDialogElement>(null);
  const ideaGiven = useRef(false);
  /** Where the pop-up has been dragged to, from the middle of the screen. */
  const [ideaOffset, setIdeaOffset] = useState({ x: 0, y: 0 });

  const decimals = priceDecimals(symbol?.tickSize, marketPrice ?? 0);
  // The price step as shown: the market's step, scaled with the prices.
  const tick = (symbol?.tickSize ?? 10 ** -decimals) * priceScale;
  const base = hideSymbol ? HIDDEN_SYMBOL_LABEL : (symbol?.baseAsset ?? displayTicker(symbolId));
  const leverage = initialTradeSettings.leverageOn && rules.leverage ? initialTradeSettings.leverage : 1;

  // The sizing choice is remembered in the account, as the other ticket does: sized by risk, here always.
  const saved = useRef(JSON.stringify({ sizing: initialTradeSettings.sizing, riskUnit: initialTradeSettings.riskUnit, riskValue: initialTradeSettings.riskValue }));
  useEffect(() => {
    const json = JSON.stringify({ sizing: 'risk', riskUnit, riskValue });
    if (json === saved.current || !/^\d*\.?\d+$/.test(riskValue)) return;
    const timer = setTimeout(() => {
      saved.current = json;
      void saveTradeSettings({ ...initialTradeSettings, sizing: 'risk', riskUnit, riskValue });
    }, 600);
    return () => clearTimeout(timer);
  }, [riskUnit, riskValue, initialTradeSettings]);

  // A new market means a new ticket.
  useEffect(() => {
    setPlan(null);
    setError(null);
  }, [symbolId]);

  // ---- the size: what the stop loss may cost ----
  // The market order's entry is the price now, as the engine fills it: the size and the cash follow that, not the price when Buy was pressed.
  const live: OrderPlan | null = useMemo(
    () => (plan !== null && plan.type === 'MARKET' && marketPrice !== undefined ? { ...plan, entry: marketPrice } : plan),
    [plan, marketPrice],
  );
  const reference = live === null ? Number.NaN : live.type === 'STOP_LIMIT' && live.limit !== null ? live.limit : live.entry;
  // The size, the cash and the risk are in the real prices: the shown ones divided by the scale.
  // The engine moves a stop, a limit and the stop loss onto the exchange's price steps and the day's band before it sizes the order: so is it here,
  // or the cash this card shows would not be the cash the order takes.
  const conformed = (() => {
    if (live === null || !(reference > 0)) return null;
    const real = (value: number) => String(value / priceScale);
    const levels = {
      limitPrice: live.type === 'LIMIT' ? real(live.entry) : live.type === 'STOP_LIMIT' && live.limit !== null ? real(live.limit) : null,
      stopPrice: live.type === 'STOP' || live.type === 'STOP_LIMIT' ? real(live.entry) : null,
      stopLoss: real(live.stopLoss),
    };
    return conformToMarket(symbolId, levels, dayReference === null ? null : String(dayReference)).values;
  })();
  // A stop limit's entry is its limit, a limit's its limit, a stop's its trigger, a market order's the price now.
  const realReference = Number(conformed?.limitPrice ?? conformed?.stopPrice ?? reference / priceScale);
  const realStop = live === null ? Number.NaN : Number(conformed?.stopLoss ?? live.stopLoss / priceScale);
  const riskInput = num(riskValue);
  const riskAmount = riskUnit === 'percent' ? (equity * riskInput) / 100 : riskInput;
  const sizing =
    live !== null && reference > 0 && live.stopLoss > 0 && riskAmount > 0
      ? sizeByRisk({
          riskAmount: riskAmount.toFixed(8),
          entry: String(realReference),
          stopLoss: String(realStop),
          // Not held back by the cash: the cash needed is worked out and compared below.
          availableCash: '1000000000000000000',
          leverage,
        })
      : null;
  const riskQuantity = sizing?.ok ? Number(roundDownToLot(symbolId, sizing.quantity)) : 0;
  /** The cash this order may tie up: the share of the cash there is that the slider allows. */
  const limitCash = (Math.max(0, availableCash) * cashLimit) / 100;

  // The cash the order ties up (its margin), against what there is; and, when short, the risk this stop can carry with the cash there is.
  const cashFor = (qty: number): number =>
    live === null
      ? 0
      : Number(marginFor(String(qty), String(realReference), leverage, String(realStop))) +
        (costs ? Number(openingCost(costs, 'LONG', String(qty), String(realReference))) : 0);
  /** The most lots `cash` backs at the stop as it stands: the size grows until the cash runs out, then the search narrows. */
  const affordableQuantity = (cash: number = Math.max(0, availableCash)): number => {
    const fits = (qty: number) => cashFor(qty) <= cash;
    let high = Math.max(riskQuantity, 1);
    for (let step = 0; step < 60 && fits(high); step += 1) high *= 2;
    let low = 0;
    for (let step = 0; step < 60 && high - low > 1e-9; step += 1) {
      const mid = (low + high) / 2;
      if (fits(mid)) low = mid;
      else high = mid;
    }
    return Number(roundDownToLot(symbolId, String(low)));
  };
  // The cash limit: an order that would tie up more than the slider allows is cut to what it allows (at 100% the cash itself is the limit, and
  // an order beyond it is flagged as short, as before).
  const limited = cashLimit < 100 && riskQuantity > 0 && cashFor(riskQuantity) > limitCash + 1e-9;
  const quantity = limited ? affordableQuantity(limitCash) : riskQuantity;
  const cashNeeded = quantity > 0 ? cashFor(quantity) : 0;
  const cashShort = quantity > 0 && cashNeeded > Math.max(0, availableCash) + 1e-9;
  const cashShortMax = (() => {
    if (!cashShort || live === null) return null;
    const maxRisk = affordableQuantity() * Math.abs(realReference - realStop);
    return riskUnit === 'percent' && equity > 0 ? `${(Math.floor((maxRisk / equity) * 10_000) / 100).toFixed(2)}%` : formatPrice(Math.floor(maxRisk), currency);
  })();

  /** The risk that puts all the cash there is into the order at the stop as it stands, in the risk's unit; null while there is no order. */
  const maxCashRisk = (): string | null => {
    if (live === null || !(reference > 0) || live.stopLoss <= 0) return null;
    const maxRisk = affordableQuantity(limitCash) * Math.abs(realReference - realStop);
    if (riskUnit !== 'percent') return String(Math.floor(maxRisk));
    if (!(equity > 0)) return null;
    return Number(Math.min(100, Math.floor((maxRisk / equity) * 10_000) / 100).toFixed(2)).toString();
  };

  // Max cash: the risk follows the stop, the price and the cash as they move, so the order keeps using all the cash there is.
  useEffect(() => {
    if (!maxCash) return;
    const risk = maxCashRisk();
    if (risk !== null) setRiskValue(risk);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [maxCash, plan, reference, availableCash, cashLimit, leverage, riskUnit, equity, costs, symbolId]);

  // ---- the lines on the chart ----
  // The market order's entry is the price now, so it follows the replay while the order is being set up.
  // Whether lines are on the chart: with none to draw, nothing is sent on every price tick (a fresh empty list would redraw the account's lines).
  const drawn = useRef(false);
  useEffect(() => {
    if (live === null || marketPrice === undefined) {
      if (drawn.current) onPreview([]);
      drawn.current = false;
      return;
    }
    drawn.current = true;
    const trade = quantity > 0 ? { side: 'LONG' as const, entry: reference, quantity, scale: priceScale } : undefined;
    // The stop loss's figure is worked out afresh at each price it is dragged to: the risk, unless the cash cuts it.
    const slTrade = trade && riskAmount > 0 ? { ...trade, riskSized: { risk: riskAmount } } : trade;
    const drag = { ownerId: DRAFT_OWNER, draggable: true, alwaysDraggable: true } as const;
    const bounds = (level: Level) => levelBounds(level, live, marketPrice, tick);
    const lines: ChartPriceLine[] = [
      {
        id: 'draft-entry',
        price: live.entry,
        title: live.type === 'STOP_LIMIT' || live.type === 'STOP' ? orders('lineStop', { side: 'BUY' }) : live.type === 'LIMIT' ? orders('lineLimit', { side: 'BUY' }) : t('entry'),
        tone: 'primary',
        style: 'solid',
        ...(live.type === 'MARKET' ? { ownerId: DRAFT_OWNER } : { ...drag, bounds: bounds('entry') }),
        // A stop order's trigger: tagged with how far above the price now it is.
        ...(live.type === 'STOP' || live.type === 'STOP_LIMIT' ? { tag: true, distanceFrom: marketPrice } : {}),
      },
      { id: 'draft-sl', price: live.stopLoss, title: 'SL', tone: 'down', style: 'solid', tag: true, pnlAt: slTrade, ...drag, bounds: bounds('sl') },
    ];
    if (live.takeProfit !== null) {
      lines.push({ id: 'draft-tp', price: live.takeProfit, title: 'TP', tone: 'up', style: 'solid', tag: true, pnlAt: trade, ...drag, bounds: bounds('tp'), removeLabel: t('removeTp') });
    }
    if (live.limit !== null) {
      lines.push({ id: 'draft-limit', price: live.limit, title: orders('lineLimit', { side: 'BUY' }), tone: 'warn', style: 'solid', ...drag, bounds: bounds('limit') });
    }
    onPreview(lines);
  }, [live, marketPrice, quantity, reference, riskAmount, availableCash, leverage, tick, onPreview, orders, t, priceScale]);
  useEffect(() => () => onPreview([]), [onPreview]);

  // The take profit taken off the chart: the order goes in without one.
  const removeSeq = draftRemove?.seq;
  useEffect(() => {
    if (removeSeq === undefined) return;
    setPlan((now) => (now === null ? now : { ...now, takeProfit: null }));
    // Only a new removal applies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [removeSeq]);

  // A line dropped on the chart moves its level. The chart has stopped it at the bounds already; this makes sure.
  const moveSeq = draftMove?.seq;
  useEffect(() => {
    const level = draftMove ? DRAFT_LEVELS[draftMove.id] : undefined;
    if (!draftMove || !level || plan === null || live === null || marketPrice === undefined) return;
    const dropped = clampTo(Number(draftMove.price.toFixed(decimals)), levelBounds(level, live, marketPrice, tick));
    if (!(dropped > 0)) {
      onPickError?.(t('badLevel'));
      return;
    }
    setPlan({ ...plan, ...(level === 'entry' ? { entry: dropped } : level === 'limit' ? { limit: dropped } : level === 'sl' ? { stopLoss: dropped } : { takeProfit: dropped }) });
    setError(null);
    // Only a new drop applies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveSeq]);

  /** The risk as typed or stepped: Max cash lets go of it, since the value is no longer the cash's. */
  function changeRisk(next: string): void {
    setMaxCash(false);
    setRiskValue(next);
  }

  /** One step of 0.1 up or down, kept from 0 up and, for a percentage, to 100. */
  function stepRisk(direction: 1 | -1): void {
    const current = num(riskValue);
    const base = Number.isFinite(current) ? current : 0;
    const top = riskUnit === 'percent' ? 100 : Number.POSITIVE_INFINITY;
    changeRisk(String(Math.min(top, Math.max(0, Math.round((base + direction * 0.1) * 10) / 10))));
  }

  function buy(): void {
    if (marketPrice === undefined || atr === null) return;
    const next = planOrder(type, marketPrice, atr);
    if (!next) {
      setError(t('noLevels'));
      return;
    }
    setMaxCash(true);
    setCashLimit(DEFAULT_CASH_LIMIT);
    // Round the levels to the market's price step.
    const round = (value: number) => Number(value.toFixed(decimals));
    setPlan({ ...next, entry: round(next.entry), stopLoss: round(next.stopLoss), takeProfit: next.takeProfit === null ? null : round(next.takeProfit), limit: next.limit === null ? null : round(next.limit) });
    setError(null);
  }

  function cancel(): void {
    setPlan(null);
    setError(null);
  }

  function confirm(): void {
    if (live === null) return;
    setIdea('');
    setIdeaOffset({ x: 0, y: 0 });
    ideaGiven.current = false;
    setAsking(true);
    onAskingIdea?.(true);
  }

  useEffect(() => {
    const dialog = ideaDialog.current;
    if (!dialog) return;
    if (asking && !dialog.open) dialog.showModal();
    else if (!asking && dialog.open) dialog.close();
  }, [asking]);

  function place(ideaText: string): void {
    if (live === null) return;
    setError(null);
    const price = (value: number) => value.toFixed(decimals);
    startTransition(async () => {
      const result = await onSubmitOrder({
        symbolId,
        side: 'BUY',
        type: live.type,
        quantity: '',
        risk: { unit: riskUnit, value: riskValue, leverage, cashLimitPct: cashLimit },
        limitPrice: live.type === 'LIMIT' ? price(live.entry) : live.type === 'STOP_LIMIT' && live.limit !== null ? price(live.limit) : undefined,
        stopPrice: live.type === 'STOP' || live.type === 'STOP_LIMIT' ? price(live.entry) : undefined,
        stopLoss: price(live.stopLoss),
        takeProfit: live.takeProfit === null ? undefined : price(live.takeProfit),
        lockStop: true,
        idea: ideaText,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setPlan(null);
      onPlaced(result.message ?? t('placed'));
    });
  }

  const ready = marketPrice !== undefined && atr !== null && atr > 0;
  const problem = settingUp && quantity <= 0 ? (sizing && !sizing.ok ? formatNotice(trading, fields, sizing.notice) : t('tooSmall')) : null;

  return (
    <section className="rounded-card border border-border-subtle bg-surface">
      <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
        <h2 className="text-[15px] font-semibold">{orders('title')}</h2>
        <span className="tabular text-[12px] text-text-muted">
          {base} {marketPrice !== undefined ? formatPrice(marketPrice, currency) : ''}
        </span>
      </div>
      <div className="space-y-3 p-4">
        {TABS.length > 1 && <div className="flex border-b border-border-subtle" role="tablist" aria-label={orders('orderType')}>
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={type === tab}
              disabled={settingUp}
              onClick={() => setType(tab)}
              className={`-mb-px flex-1 whitespace-nowrap border-b-2 px-1 pb-2 text-[13px] transition-colors disabled:opacity-50 ${
                type === tab ? 'border-primary font-medium text-text' : 'border-transparent text-text-muted hover:text-text'
              }`}
            >
              {orders(`types.${tab}`)}
            </button>
          ))}
        </div>}
        <p className="text-[12px] leading-relaxed text-text-subtle">{t(`hint.${type}`)}</p>

        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <label htmlFor="replay-risk" className="text-[12px] font-medium text-text-muted">
            {riskUnit === 'percent' ? orders('percentRiskOfEquity') : orders('riskPerTrade')}
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              aria-label={orders('riskLess')}
              onClick={() => stepRisk(-1)}
              className="flex h-[34px] w-7 items-center justify-center rounded-inner border border-border-subtle text-[16px] leading-none text-text-muted transition-colors hover:border-border-strong hover:text-text"
            >
              −
            </button>
            <div className="flex h-[34px] items-center rounded-inner border border-border-subtle bg-surface focus-within:border-primary">
              <NumberInput
                id="replay-risk"
                autoComplete="off"
                value={riskValue}
                onValueChange={changeRisk}
                className="tabular h-full w-16 min-w-0 bg-transparent px-2 text-center text-[14px] outline-none disabled:opacity-50"
              />
              <div className="mr-1 flex rounded-md bg-bg p-0.5" role="group" aria-label={orders('riskUnit')}>
                {(['percent', 'amount'] as const).map((unit) => (
                  <button
                    key={unit}
                    type="button"
                    aria-pressed={riskUnit === unit}
                    onClick={() => setRiskUnit(unit)}
                    className={`rounded px-2 py-0.5 text-[11px] ${riskUnit === unit ? 'bg-surface font-medium text-text' : 'text-text-muted'}`}
                  >
                    {unit === 'percent' ? '%' : currency === 'VND' ? '₫' : '$'}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              aria-label={orders('riskMore')}
              onClick={() => stepRisk(1)}
              className="flex h-[34px] w-7 items-center justify-center rounded-inner border border-border-subtle text-[16px] leading-none text-text-muted transition-colors hover:border-border-strong hover:text-text"
            >
              +
            </button>
            <label className="ml-1 flex items-center gap-1.5 text-[12px] text-text-muted">
              <input
                type="checkbox"
                checked={maxCash}
                disabled={!settingUp}
                onChange={(event) => setMaxCash(event.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--primary)] disabled:opacity-50"
              />
              {orders('maxCash')}
            </label>
          </div>
        </div>

        {riskUnit === 'percent' && (
          <MarkedRange
            id="replay-risk-slider"
            label={orders('percentRiskOfEquity')}
            min={1}
            max={20}
            value={Math.min(20, Math.max(1, Math.round(riskInput) || 1))}
            marks={[2, 5, 10]}
            onChange={(value) => changeRisk(String(value))}
          />
        )}

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[12px]">
            <label htmlFor="replay-cash-limit" className="font-medium text-text-muted">
              {t('cashLimit')}
            </label>
            <span className="tabular text-text-muted">
              {cashLimit}% · {formatPrice(limitCash, currency)}
            </span>
          </div>
          <MarkedRange
            id="replay-cash-limit"
            min={1}
            max={100}
            value={cashLimit}
            marks={[25, 50, 75]}
            title={t('cashLimitHint')}
            onChange={setCashLimit}
          />
        </div>

        {settingUp && (
          <p
            role={cashShort ? 'alert' : undefined}
            className={`tabular rounded-inner px-3 py-2 text-[12px] ${cashShort ? 'animate-pulse bg-down-soft font-semibold text-down' : 'bg-bg text-text-muted'}`}
          >
            {cashShort
              ? t('cashShort', { max: cashShortMax ?? '' })
              : quantity > 0
                ? t('size', { quantity: String(quantity), risk: formatPrice(quantity * Math.abs(reference - (plan?.stopLoss ?? reference)), currency), cash: formatPrice(cashNeeded, currency) }) +
                  (limited ? ` ${t('cashLimited', { percent: cashLimit })}` : '')
                : (problem ?? '')}
          </p>
        )}
        {settingUp && <p className="text-[11px] leading-relaxed text-text-subtle">{t('dragHint')}</p>}

        {error && (
          <p role="alert" className="rounded-inner border border-down/30 bg-down-soft px-3 py-2 text-[12px] text-down">
            {error}
          </p>
        )}

        {settingUp ? (
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={confirm}
              disabled={pending || quantity <= 0 || cashShort}
              className="confirm-pulse rounded-inner bg-up py-2.5 text-[14px] font-semibold text-[#06140f] transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {t('confirm')}
            </button>
            <button
              type="button"
              onClick={cancel}
              disabled={pending}
              className="rounded-inner border border-border-subtle py-2.5 text-[14px] font-medium transition-colors hover:border-border-strong disabled:opacity-50"
            >
              {t('cancel')}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={buy}
            disabled={!ready}
            className="w-full rounded-inner bg-up py-2.5 text-[14px] font-semibold text-[#06140f] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {t('buy')}
          </button>
        )}
      </div>
      <dialog
        ref={ideaDialog}
        // Escape goes back to the ticket without placing the order; OK places it with the idea.
        onClose={() => {
          setAsking(false);
          onAskingIdea?.(false);
          if (ideaGiven.current) place(idea);
        }}
        aria-labelledby="replay-idea-title"
        style={{ transform: `translate(${ideaOffset.x}px, ${ideaOffset.y}px)` }}
        className="m-auto w-[min(440px,calc(100vw-32px))] rounded-card border border-border-subtle bg-surface p-0 text-text shadow-2xl backdrop:bg-black/60"
      >
        {asking && (
          <form
            method="dialog"
            className="space-y-3 p-5"
            onSubmit={() => {
              ideaGiven.current = true;
            }}
          >
            {/* Drag the title to move the pop-up out of the way of the chart. */}
            <h2
              id="replay-idea-title"
              title={t('ideaDrag')}
              className="-mx-5 -mt-5 cursor-move touch-none select-none rounded-t-card border-b border-border-subtle bg-bg px-5 py-3 text-[16px] font-semibold"
              onPointerDown={(event) => {
                event.preventDefault();
                const start = { x: event.clientX - ideaOffset.x, y: event.clientY - ideaOffset.y };
                const move = (e: PointerEvent) => setIdeaOffset({ x: e.clientX - start.x, y: e.clientY - start.y });
                const done = () => {
                  window.removeEventListener('pointermove', move);
                  window.removeEventListener('pointerup', done);
                  window.removeEventListener('pointercancel', done);
                };
                window.addEventListener('pointermove', move);
                window.addEventListener('pointerup', done);
                window.addEventListener('pointercancel', done);
              }}
            >
              {t('ideaTitle')}
            </h2>
            <textarea
              autoFocus
              value={idea}
              onChange={(event) => setIdea(event.target.value)}
              maxLength={500}
              rows={3}
              placeholder={t('ideaPlaceholder')}
              className="w-full resize-none rounded-inner border border-border-subtle bg-bg px-3 py-2 text-[14px] outline-none focus:border-primary"
            />
            <div className="flex justify-end">
              <button type="submit" className="rounded-inner bg-primary px-5 py-2 text-[13px] font-medium text-white transition-opacity hover:opacity-90">
                {t('ideaOk')}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </section>
  );
}

/** A range slider with small white dots at `marks`, each of which moves it exactly there when clicked. */
function MarkedRange({
  id,
  label,
  min,
  max,
  value,
  marks,
  title,
  onChange,
}: {
  id: string;
  label?: string;
  min: number;
  max: number;
  value: number;
  marks: number[];
  title?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="relative h-4">
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        aria-label={label}
        title={title}
        onChange={(event) => onChange(Number(event.target.value))}
        className="m-0 block h-4 w-full accent-[var(--primary)]"
      />
      {marks.map((mark) => (
        <button
          key={mark}
          type="button"
          tabIndex={-1}
          aria-label={`${mark}%`}
          title={`${mark}%`}
          onClick={() => onChange(mark)}
          style={{ left: `calc(8px + (100% - 16px) * ${(mark - min) / (max - min)})` }}
          className="absolute top-1/2 z-10 h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full border border-border-strong bg-white p-0"
        />
      ))}
    </div>
  );
}
