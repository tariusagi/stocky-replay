'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useTransition } from 'react';
import type { SymbolRef } from '@stocky/core';
import type { OrderSide, OrderType } from '@stocky/db';
import type { PaperOrderInput } from '@/app/trade/actions';
import type { ActionResult } from '@/lib/action-helpers';
import { saveTradeSettings } from '@/app/actions/trade-settings';
import { marginFor, marketRules, roundDownToLot, sizeByRisk } from '@stocky/db/pure';
import { LEVERAGE_OPTIONS, type TradeSettings } from '@/lib/trade-settings';
import type { ChartPriceLine } from '../price-chart';
import { displayTicker, formatPrice, priceDecimals } from '@/lib/format';
import { HIDDEN_SYMBOL_LABEL } from '@/lib/hidden-symbol';
import { useHiddenSymbol } from '@/lib/hidden-symbol-context';
import { formatNotice } from '@/lib/notice';
import { type Currency, useCurrency } from '@/lib/currency';
import { NumberInput } from '../number-input';

interface OrderCardProps {
  /** Sends the order: to the paper account, or into a replay session. */
  onSubmitOrder: (input: PaperOrderInput) => Promise<ActionResult>;
  symbolId: string;
  symbol: SymbolRef | undefined;
  marketPrice: number | undefined;
  availableCash: number;
  /** Account equity, which a risk percentage is taken of. */
  equity: number;
  /** The saved sizing mode and risk to start from. */
  initialTradeSettings: TradeSettings;
  /** Draft lines for the chart while the ticket is being filled in. */
  onPreview: (lines: ChartPriceLine[]) => void;
  /** Called after an order is accepted, with what happened, for a toast and a reload. */
  onPlaced: (message: string) => void;
  /** The latest price clicked on the chart; fills the armed price field. */
  chartPick?: { price: number; seq: number } | null;
  /** The market's latest ATR(14) on the chart timeframe, for default SL/TP. */
  atr: number | null;
  /** A draft line dropped on the chart at a new price. */
  draftMove?: { id: string; price: number; seq: number } | null;
  /** Explains why a clicked price was not taken, e.g. in a pop-up. */
  onPickError?: (message: string) => void;
}

/** The ticket's price fields that a chart click can fill. */
type PriceTarget = 'stop' | 'limit' | 'sl' | 'tp';

/** The order type tabs; each is named, and explained per side, under OrderCard. */
const TABS: OrderType[] = ['MARKET', 'LIMIT', 'STOP', 'STOP_LIMIT'];

/** The line owner of the order being placed, whose lines drag freely. */
export const DRAFT_OWNER = 'draft';

/** Default stop loss and take profit distances from the entry, in ATRs. */
const SL_ATR = 1.5;
const TP_ATR = 3;

/** A draft line's id and the ticket field it stands for. */
const DRAFT_FIELDS: Record<string, PriceTarget> = {
  'draft-stop': 'stop',
  'draft-limit': 'limit',
  'draft-sl': 'sl',
  'draft-tp': 'tp',
};

/** Parses a field for display maths. NaN for blank or malformed input. */
function num(value: string): number {
  return /^\d*\.?\d+$/.test(value.trim()) ? Number(value) : Number.NaN;
}

/**
 * Enough quantity decimals that one step is worth about a cent: 7 for BTC near
 * $60,000, 1 for DOGE near $0.10.
 */
function quantityDecimals(price: number): number {
  if (!(price > 0)) return 6;
  return Math.min(8, Math.max(0, Math.ceil(Math.log10(price)) + 2));
}

function floorTo(value: number, decimals: number): string {
  const factor = 10 ** decimals;
  return (Math.floor(value * factor) / factor).toFixed(decimals).replace(/\.?0+$/, '');
}

export function OrderCard({
  onSubmitOrder,
  symbolId,
  symbol,
  marketPrice,
  availableCash,
  equity,
  initialTradeSettings,
  onPreview,
  onPlaced,
  chartPick,
  atr,
  draftMove,
  onPickError,
}: OrderCardProps) {
  const currency = useCurrency();
  const t = useTranslations('OrderCard');
  const trading = useTranslations('Trading');
  const fields = useTranslations('Fields');
  const [pending, startTransition] = useTransition();
  // What the market allows: Vietnamese stocks trade whole lots of 100, long
  // only (selling is closing a position) and without leverage.
  const rules = marketRules(symbolId);
  const [side, setSide] = useState<OrderSide>('BUY');
  useEffect(() => {
    if (!rules.shortSelling) setSide('BUY');
  }, [rules.shortSelling]);
  const [type, setType] = useState<OrderType>('MARKET');
  const [quantity, setQuantity] = useState('');
  const [limitPrice, setLimitPrice] = useState('');
  const [stopPrice, setStopPrice] = useState('');
  const [tpOn, setTpOn] = useState(false);
  const [takeProfit, setTakeProfit] = useState('');
  const [slOn, setSlOn] = useState(false);
  const [stopLoss, setStopLoss] = useState('');
  const [error, setError] = useState<string | null>(null);

  // ---- sizing: a quantity, or one derived from a risk to the stop loss ----
  const [sizing, setSizing] = useState(initialTradeSettings.sizing);
  const [riskUnit, setRiskUnit] = useState(initialTradeSettings.riskUnit);
  const [riskValue, setRiskValue] = useState(initialTradeSettings.riskValue);
  const [leverageOn, setLeverageOn] = useState(initialTradeSettings.leverageOn);
  const [leverageChoice, setLeverageChoice] = useState(initialTradeSettings.leverage);
  const riskMode = sizing === 'risk';

  // Remember the sizing choices in the account, a moment after the last change.
  const savedTradeSettings = useRef(JSON.stringify(initialTradeSettings));
  useEffect(() => {
    const next = { sizing, riskUnit, riskValue, leverageOn, leverage: leverageChoice };
    const json = JSON.stringify(next);
    if (json === savedTradeSettings.current || !/^\d*\.?\d+$/.test(riskValue)) return;
    const timer = setTimeout(() => {
      savedTradeSettings.current = json;
      void saveTradeSettings(next);
    }, 600);
    return () => clearTimeout(timer);
  }, [sizing, riskUnit, riskValue, leverageOn, leverageChoice]);

  // Risk is measured to the stop loss, so risk mode always has one, also
  // after Cancel or a placed order has cleared the ticket.
  useEffect(() => {
    if (riskMode && !slOn) setSlOn(true);
  }, [riskMode, slOn]);
  // The price field last focused. It stays armed after focus moves to the
  // chart, so a click there drops its price in, until another field is used.
  const [pickTarget, setPickTarget] = useState<PriceTarget | null>(null);

  const hideSymbol = useHiddenSymbol();
  const base = hideSymbol ? HIDDEN_SYMBOL_LABEL : (symbol?.baseAsset ?? displayTicker(symbolId));
  const isBuy = side === 'BUY';
  const needsLimit = type === 'LIMIT' || type === 'STOP_LIMIT';
  const needsStop = type === 'STOP' || type === 'STOP_LIMIT';
  const decimals = priceDecimals(symbol?.tickSize, marketPrice ?? 0);

  // A new market means a new ticket: prices from the old one are meaningless.
  useEffect(() => {
    setQuantity('');
    setLimitPrice('');
    setStopPrice('');
    setTakeProfit('');
    setStopLoss('');
    setError(null);
    setPickTarget(null);
  }, [symbolId]);

  const lastPrice = marketPrice !== undefined ? marketPrice.toFixed(decimals) : '';

  // Only a field that is on screen can take a picked price.
  const armed: PriceTarget | null =
    pickTarget === 'stop' && needsStop
      ? 'stop'
      : pickTarget === 'limit' && needsLimit
        ? 'limit'
        : pickTarget === 'sl' && slOn
          ? 'sl'
          : pickTarget === 'tp' && tpOn
            ? 'tp'
            : null;

  /**
   * Why a clicked price does not fit the field for this order type and side,
   * or null if it does. A limit waits for a better price and a stop for a
   * worse one, so each must sit on its own side of the market; a stop loss
   * and take profit sit on either side of the order's expected entry.
   */
  function pickProblem(target: PriceTarget, price: number): string | null {
    const market = marketPrice;
    const now = market === undefined ? '' : ` (${formatPrice(market, currency)})`;

    if (target === 'limit' && type === 'LIMIT' && market !== undefined) {
      if (isBuy && price >= market) {
        return t('pickBuyLimit', { now });
      }
      if (!isBuy && price <= market) {
        return t('pickSellLimit', { now });
      }
    }

    if (target === 'stop' && market !== undefined) {
      if (isBuy && price <= market) {
        return t('pickBuyStop', { now });
      }
      if (!isBuy && price >= market) {
        return t('pickSellStop', { now });
      }
    }

    if ((target === 'sl' || target === 'tp') && Number.isFinite(reference)) {
      const entry = ` (${formatPrice(reference, currency)})`;
      if (target === 'sl' && (isBuy ? price >= reference : price <= reference)) {
        return t('pickStopLoss', { side, entry });
      }
      if (target === 'tp' && (isBuy ? price <= reference : price >= reference)) {
        return t('pickTakeProfit', { side, entry });
      }
    }
    return null;
  }

  // A click on the chart fills the armed field, rounded to the market's tick,
  // unless the price is on the wrong side for it; then the reason pops up.
  const pickSeq = chartPick?.seq;
  useEffect(() => {
    if (!chartPick || !armed) return;
    const value = chartPick.price.toFixed(decimals);
    const problem = pickProblem(armed, Number(value));
    if (problem) {
      onPickError?.(problem);
      return;
    }
    setField(armed, value);
    setError(null);
    // Only a new click should fill; changing the armed field must not replay the last one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickSeq]);

  // A draft line dragged on the chart moves its field, if the price fits it.
  const moveSeq = draftMove?.seq;
  useEffect(() => {
    const target = draftMove ? DRAFT_FIELDS[draftMove.id] : undefined;
    if (!draftMove || !target) return;
    const value = draftMove.price.toFixed(decimals);
    const problem = pickProblem(target, Number(value));
    if (problem) {
      onPickError?.(problem);
      return;
    }
    setField(target, value);
    setError(null);
    // Only a new drop should apply.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moveSeq]);

  /**
   * Sets a price field. A new entry price also fills in any ticked SL or TP
   * still empty, from that entry.
   */
  function setField(target: PriceTarget, value: string): void {
    ({ stop: setStopPrice, limit: setLimitPrice, sl: setStopLoss, tp: setTakeProfit })[target](value);
    if (target === 'stop' || target === 'limit') fillDefaults(entryWith(target, value));
  }

  /** The entry the order would have if `target` held `value`. */
  function entryWith(target: 'stop' | 'limit', value: string): number {
    if (type === 'MARKET') return marketPrice ?? Number.NaN;
    if (type === 'STOP') return num(target === 'stop' ? value : stopPrice);
    return num(target === 'limit' ? value : limitPrice);
  }

  // Default protection from the market's volatility: the stop loss 1.5 ATR and
  // the take profit 3 ATR from the entry, each on its own side for the order.
  function defaultLevel(kind: 'sl' | 'tp', entry: number, buy: boolean): string | null {
    if (!(entry > 0) || atr === null || !(atr > 0)) return null;
    const distance = (kind === 'sl' ? SL_ATR : TP_ATR) * atr;
    const below = kind === 'sl' ? buy : !buy;
    const price = below ? entry - distance : entry + distance;
    return price > 0 ? price.toFixed(decimals) : null;
  }

  /**
   * Fills the ticked SL and TP from `entry`: only empty ones, unless
   * `replace`. `sl`/`tp` say which to fill when not the ticked ones, e.g. a
   * box being ticked right now.
   */
  function fillDefaults(
    entry: number,
    options: { buy?: boolean; replace?: boolean; sl?: boolean; tp?: boolean } = {},
  ): void {
    const buy = options.buy ?? isBuy;
    if ((options.sl ?? slOn) && (options.replace || !stopLoss.trim())) {
      const value = defaultLevel('sl', entry, buy);
      if (value) setStopLoss(value);
    }
    if ((options.tp ?? tpOn) && (options.replace || !takeProfit.trim())) {
      const value = defaultLevel('tp', entry, buy);
      if (value) setTakeProfit(value);
    }
  }

  function selectType(next: OrderType): void {
    setType(next);
    setError(null);
    // Seed the price fields from the market, as trading tickets do, so the user
    // adjusts a sensible number instead of typing one from scratch.
    if ((next === 'LIMIT' || next === 'STOP_LIMIT') && !limitPrice) setLimitPrice(lastPrice);
    if ((next === 'STOP' || next === 'STOP_LIMIT') && !stopPrice) setStopPrice(lastPrice);
    fillDefaults(
      next === 'MARKET'
        ? (marketPrice ?? Number.NaN)
        : next === 'STOP'
          ? num(stopPrice || lastPrice)
          : num(limitPrice || lastPrice),
    );
  }

  const reference =
    type === 'MARKET' ? (marketPrice ?? Number.NaN) : type === 'STOP' ? num(stopPrice) : num(limitPrice);

  // In risk mode: quantity = risk / |entry − stop loss|, capped by what the
  // cash can back: its buying power at the leverage, or with unlimited
  // leverage, what it can lose at the stop. The server recomputes it from live
  // prices when the order is placed.
  const leverage = riskMode && leverageOn && rules.leverage ? leverageChoice : 1;
  const unlimited = leverage === 0;
  const buyingPower = Math.max(0, availableCash) * leverage;
  const riskInput = num(riskValue);
  const riskAmount = riskUnit === 'percent' ? (equity * riskInput) / 100 : riskInput;
  const slPrice = num(stopLoss);
  const riskSizing =
    riskMode && reference > 0 && slPrice > 0 && riskAmount > 0
      ? sizeByRisk({
          riskAmount: riskAmount.toFixed(8),
          entry: String(reference),
          stopLoss: stopLoss.trim(),
          availableCash: Math.max(0, availableCash).toFixed(8),
          leverage,
        })
      : null;
  // Sized by risk, then down to whole lots where the market trades in lots.
  const effectiveQuantity = riskMode
    ? riskSizing?.ok
      ? roundDownToLot(symbolId, riskSizing.quantity)
      : ''
    : quantity;
  // Capped: the full risk would need more cash than is available, so the
  // quantity is the most that can be bought and stays put while the stop is
  // moved. It frees up once the stop is at least `freeDistance` from entry.
  const capped = riskMode && riskSizing?.ok === true && riskSizing.capped;
  const freeDistance = capped ? riskAmount / Number(effectiveQuantity) : null;
  const freeStop =
    freeDistance === null ? null : isBuy ? reference - freeDistance : reference + freeDistance;
  const WARN = 'text-[#f59e0b]';
  const qty = num(effectiveQuantity);
  const orderValue = qty * reference;
  const hasValue = Number.isFinite(orderValue) && orderValue > 0;
  // Cash the order locks (isolated margin) and where it would be liquidated.
  const margin =
    hasValue && leverage !== 1
      ? Number(marginFor(effectiveQuantity, String(reference), leverage, slPrice > 0 ? stopLoss.trim() : null))
      : orderValue;
  // At L the margin is 1/L of the value, so the position is wiped out 1/L
  // from its entry whatever the quantity: known as soon as there is an entry.
  // Unlimited is liquidated at its stop loss, so it waits for one.
  const liquidation =
    leverage === 1 || !(reference > 0)
      ? null
      : unlimited
        ? slPrice > 0
          ? slPrice
          : null
        : isBuy
          ? reference * (1 - 1 / leverage)
          : reference * (1 + 1 / leverage);

  function outcomeAt(price: number): { pnl: number; percent: number } | null {
    if (!hasValue || !Number.isFinite(price)) return null;
    const pnl = (isBuy ? price - reference : reference - price) * qty;
    return { pnl, percent: (pnl / orderValue) * 100 };
  }

  const tp = tpOn ? num(takeProfit) : Number.NaN;
  const sl = slOn ? num(stopLoss) : Number.NaN;
  const tpWrongSide = Number.isFinite(tp) && Number.isFinite(reference) && (isBuy ? tp <= reference : tp >= reference);
  const slWrongSide = Number.isFinite(sl) && Number.isFinite(reference) && (isBuy ? sl >= reference : sl <= reference);

  // Draw the ticket on the chart as it is filled in.
  const limitValue = num(limitPrice);
  const stopValue = num(stopPrice);
  useEffect(() => {
    const lines: ChartPriceLine[] = [];
    // The order being placed can be adjusted by dragging its lines.
    const drag = { ownerId: DRAFT_OWNER, draggable: true, alwaysDraggable: true };
    // Their labels show what closing there would gain or lose, live while
    // dragged. Sized by risk, the quantity follows the stop, so the stop's
    // label works it out afresh: the risk, unless the cash cap cuts it.
    const trade = reference > 0 && qty > 0
      ? { side: isBuy ? ('LONG' as const) : ('SHORT' as const), entry: reference, quantity: qty }
      : undefined;
    const slTrade =
      trade && riskMode && riskAmount > 0
        ? {
            ...trade,
            riskSized: unlimited
              ? { risk: Math.min(riskAmount, Math.max(0, availableCash)) }
              : { risk: riskAmount, maxQuantity: (Math.max(0, availableCash) * leverage) / reference },
          }
        : trade;
    if (needsStop && Number.isFinite(stopValue)) {
      lines.push({ id: 'draft-stop', price: stopValue, title: t('lineStop', { side }), tone: 'primary', style: 'largeDashed', ...drag });
    }
    if (needsLimit && Number.isFinite(limitValue)) {
      lines.push({ id: 'draft-limit', price: limitValue, title: t('lineLimit', { side }), tone: 'primary', style: 'largeDashed', ...drag });
    }
    if (Number.isFinite(tp)) {
      lines.push({ id: 'draft-tp', price: tp, title: t('lineNewTp'), tone: 'up', style: 'largeDashed', pnlAt: trade, ...drag });
    }
    if (Number.isFinite(sl)) {
      lines.push({ id: 'draft-sl', price: sl, title: t('lineNewSl'), tone: 'down', style: 'largeDashed', pnlAt: slTrade, ...drag });
    }
    // A leveraged order is wiped out here: its whole margin is gone.
    if (liquidation !== null && Number.isFinite(liquidation) && liquidation > 0) {
      lines.push({ id: 'draft-liquidation', price: liquidation, title: t('lineLiquidation'), tone: 'danger', style: 'solid' });
    }
    onPreview(lines);
  }, [
    isBuy, needsLimit, needsStop, limitValue, stopValue, tp, sl, liquidation, onPreview,
    reference, qty, riskMode, riskAmount, unlimited, leverage, availableCash, side, t,
  ]);

  useEffect(() => () => onPreview([]), [onPreview]);

  function fillPercent(fraction: number): void {
    if (!(reference > 0) || !(availableCash > 0)) return;
    // Picking a share of cash is sizing by quantity again.
    setSizing('quantity');
    const affordable = (availableCash * fraction) / reference;
    setQuantity(
      fraction <= 0
        ? ''
        : rules.lotSize > 0
          ? String(Math.floor(affordable / rules.lotSize) * rules.lotSize)
          : floorTo(affordable, quantityDecimals(reference)),
    );
  }

  // The slider shows the share of available cash the current quantity uses, so
  // it follows a typed quantity and the preset buttons as well as its own drags.
  const canSize = reference > 0 && availableCash > 0;
  const sizePercent =
    canSize && hasValue ? Math.min(100, Math.max(0, Math.round((orderValue / availableCash) * 100))) : 0;

  /**
   * Abandons the order being filled in: clears its quantity, prices, SL and
   * TP (which also takes its preview lines off the chart) and any message.
   * The side and order type stay, ready for the next attempt.
   */
  function clearTicket(): void {
    setQuantity('');
    setLimitPrice('');
    setStopPrice('');
    setSlOn(false);
    setTpOn(false);
    setStopLoss('');
    setTakeProfit('');
    setPickTarget(null);
    setError(null);
  }

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await onSubmitOrder({
        symbolId,
        side,
        type,
        quantity: effectiveQuantity,
        risk: riskMode ? { unit: riskUnit, value: riskValue, leverage } : undefined,
        limitPrice: needsLimit ? limitPrice : undefined,
        stopPrice: needsStop ? stopPrice : undefined,
        stopLoss: slOn ? stopLoss : undefined,
        takeProfit: tpOn ? takeProfit : undefined,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      // A toast says so (the page shows it); the ticket just clears.
      const message = result.message ?? t('placed');
      // An empty ticket draws nothing, so the chart shows the account's
      // levels again, the new order among them.
      setQuantity('');
      setLimitPrice('');
      setStopPrice('');
      setTpOn(false);
      setSlOn(false);
      setTakeProfit('');
      setStopLoss('');
      setPickTarget(null);
      onPlaced(message);
    });
  }

  return (
    <section className="rounded-card border border-border-subtle bg-surface">
      <div className="flex items-center justify-between border-b border-border-subtle px-4 py-3">
        <h2 className="text-[15px] font-semibold">{t('title')}</h2>
        <span className="tabular text-[12px] text-text-muted">
          {hideSymbol ? HIDDEN_SYMBOL_LABEL : displayTicker(symbolId)} {marketPrice !== undefined ? formatPrice(marketPrice, currency) : ''}
        </span>
      </div>

      <form onSubmit={submit} className="space-y-3.5 p-4">
        <div
          className={`grid gap-1 rounded-inner bg-bg p-0.5 ${rules.shortSelling ? 'grid-cols-2' : 'grid-cols-1'}`}
          role="group"
          aria-label={t('side')}
        >
          {(rules.shortSelling ? (['BUY', 'SELL'] as const) : (['BUY'] as const)).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => {
                // The other side's levels sit on the wrong side of the entry.
                fillDefaults(reference, { buy: option === 'BUY', replace: option !== side });
                setSide(option);
              }}
              aria-pressed={side === option}
              className={`rounded-[7px] py-1.5 text-[13px] font-medium transition-colors ${
                side === option
                  ? option === 'BUY'
                    ? 'bg-up-soft text-up'
                    : 'bg-down-soft text-down'
                  : 'text-text-muted hover:text-text'
              }`}
            >
              {option === 'BUY' ? (rules.shortSelling ? t('buyLong') : t('buy')) : t('sellShort')}
            </button>
          ))}
        </div>

        <div className="flex border-b border-border-subtle" role="tablist" aria-label={t('orderType')}>
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={type === tab}
              onClick={() => selectType(tab)}
              className={`-mb-px flex-1 whitespace-nowrap border-b-2 px-1 pb-2 text-[13px] transition-colors ${
                type === tab
                  ? 'border-primary font-medium text-text'
                  : 'border-transparent text-text-muted hover:text-text'
              }`}
            >
              {t(`types.${tab}`)}
            </button>
          ))}
        </div>

        <p className="text-[12px] leading-relaxed text-text-subtle">{t(`hints.${type}.${side}`)}</p>

        {needsStop && (
          <PriceField
            id="order-stop"
            label={fields('stopPrice')}
            value={stopPrice}
            armed={armed === 'stop'}
            onFocus={() => setPickTarget('stop')}
            onChange={setStopPrice}
            onBlur={() => fillDefaults(reference)}
            onUseLast={lastPrice ? () => setField('stop', lastPrice) : undefined}
          />
        )}
        {needsLimit && (
          <PriceField
            id="order-limit"
            label={fields('limitPrice')}
            value={limitPrice}
            armed={armed === 'limit'}
            onFocus={() => setPickTarget('limit')}
            onChange={setLimitPrice}
            onBlur={() => fillDefaults(reference)}
            onUseLast={lastPrice ? () => setField('limit', lastPrice) : undefined}
          />
        )}
        {type === 'MARKET' && (
          <div className="flex h-[38px] items-center justify-between rounded-inner border border-dashed border-border-subtle px-3 text-[13px] text-text-muted">
            <span>{t('price')}</span>
            <span className="tabular">
              {t('market')}
              {marketPrice !== undefined ? ` ≈ ${formatPrice(marketPrice, currency)}` : ''}
            </span>
          </div>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[12px] font-medium text-text-muted">{t('sizeBy')}</span>
            <div className="flex rounded-inner bg-bg p-0.5" role="group" aria-label={t('sizeBy')}>
              {(['quantity', 'risk'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={sizing === option}
                  onClick={() => {
                    setSizing(option);
                    // Risk mode needs a stop loss to size from.
                    if (option === 'risk') fillDefaults(reference, { sl: true, tp: false });
                  }}
                  className={`rounded-[7px] px-2.5 py-0.5 text-[12px] transition-colors ${
                    sizing === option ? 'bg-surface font-medium text-text' : 'text-text-muted'
                  }`}
                >
                  {option === 'risk' ? t('sizeRisk') : t('sizeQuantity')}
                </button>
              ))}
            </div>
          </div>

          {riskMode && rules.leverage && (
            <div className="mb-3">
              <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-text-muted">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={leverageOn}
                    onChange={(event) => setLeverageOn(event.target.checked)}
                    className="accent-primary"
                  />
                  {t('leverage')}
                </label>
                {leverageOn && !unlimited && (
                  <span className="font-normal text-text-subtle">
                    {t('buyingPower')} <span className="tabular font-medium text-text">{formatPrice(buyingPower, currency)}</span>
                  </span>
                )}
              </div>
              {leverageOn && (
                <select
                  aria-label={t('leverage')}
                  value={leverageChoice}
                  onChange={(event) => setLeverageChoice(Number(event.target.value))}
                  className="h-[34px] w-full rounded-inner border border-border-subtle bg-surface px-2 text-[13px] outline-none focus:border-primary"
                >
                  {LEVERAGE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option === 0 ? t('unlimited') : `${option}x`}
                    </option>
                  ))}
                </select>
              )}
              {leverageOn && unlimited && (
                <p
                  role="alert"
                  className="mt-1.5 rounded-inner border border-down/30 bg-down-soft px-2.5 py-1.5 text-[11px] leading-relaxed text-down"
                >
                  {t('unlimitedWarning', {
                    margin: hasValue ? ` (${formatPrice(margin, currency)})` : '',
                    value: hasValue ? ` (${formatPrice(orderValue, currency)})` : '',
                    cash: formatPrice(Math.max(0, availableCash), currency),
                    capped: String(capped),
                  })}
                </p>
              )}
            </div>
          )}

          {riskMode && (
            <div className="mb-3">
              <label htmlFor="order-risk" className="mb-1.5 flex justify-between text-[12px] font-medium text-text-muted">
                {t('risk')}
                <span className="font-normal text-text-subtle">
                  {riskUnit === 'percent' ? t('ofEquity') : t('perTrade')}
                </span>
              </label>
              <div className="flex h-[38px] items-center rounded-inner border border-border-subtle bg-surface focus-within:border-primary">
                <NumberInput
                  id="order-risk"
                  autoComplete="off"
                  value={riskValue}
                  onFocus={() => setPickTarget(null)}
                  onValueChange={setRiskValue}
                  className="tabular h-full min-w-0 flex-1 bg-transparent px-3 text-[14px] outline-none"
                />
                <div className="mr-1 flex rounded-md bg-bg p-0.5" role="group" aria-label={t('riskUnit')}>
                  {(['percent', 'amount'] as const).map((unit) => (
                    <button
                      key={unit}
                      type="button"
                      aria-pressed={riskUnit === unit}
                      onClick={() => setRiskUnit(unit)}
                      className={`rounded px-2 py-0.5 text-[11px] ${
                        riskUnit === unit ? 'bg-surface font-medium text-text' : 'text-text-muted'
                      }`}
                    >
                      {unit === 'percent' ? '%' : '$'}
                    </button>
                  ))}
                </div>
              </div>
              {riskUnit === 'percent' && (
                <div className="mt-1.5 grid grid-cols-4 gap-1">
                  {['0.5', '1', '2', '3'].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRiskValue(preset)}
                      aria-pressed={riskValue === preset}
                      className={`rounded-md border py-1 text-[11px] transition-colors ${
                        riskValue === preset
                          ? 'border-primary bg-primary-soft text-primary'
                          : 'border-border-subtle text-text-muted hover:border-border-strong hover:text-text'
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <label htmlFor="order-qty" className="mb-1.5 flex justify-between text-[12px] font-medium text-text-muted">
            {t('quantity')}
            {riskMode ? (
              capped ? (
                <span className={`font-normal ${WARN}`}>{t('cappedByCash')}</span>
              ) : (
                <span className="font-normal text-text-subtle">{t('fromRisk')}</span>
              )
            ) : (
              rules.lotSize > 0 && (
                <span className="font-normal text-text-subtle">{t('lotHint', { lot: rules.lotSize })}</span>
              )
            )}
          </label>
          <div
            className={`flex h-[38px] items-center rounded-inner border focus-within:border-primary ${
              capped ? 'border-[#f59e0b]/60' : 'border-border-subtle'
            } ${riskMode ? 'bg-bg' : 'bg-surface'}`}
          >
            <NumberInput
              id="order-qty"
              autoComplete="off"
              readOnly={riskMode}
              onFocus={() => setPickTarget(null)}
              value={effectiveQuantity}
              onValueChange={setQuantity}
              placeholder={rules.lotSize > 0 ? String(rules.lotSize) : '0.00'}
              className="tabular h-full min-w-0 flex-1 bg-transparent px-3 text-[14px] outline-none placeholder:text-text-subtle"
            />
            <span className="pr-3 text-[12px] text-text-subtle">{base}</span>
          </div>
          {/* Shares of available cash: cash not already set aside by pending orders.
              Sized by risk, the quantity is worked out, so these step aside. */}
          {!riskMode && (
            <>
              <div className="mt-1.5 grid grid-cols-5 gap-1">
                {[0.1, 0.25, 0.5, 0.75, 1].map((fraction) => (
                  <button
                    key={fraction}
                    type="button"
                    onClick={() => fillPercent(fraction)}
                    disabled={!(reference > 0)}
                    className="rounded-md border border-border-subtle py-1 text-[11px] text-text-muted transition-colors hover:border-border-strong hover:text-text disabled:opacity-40"
                  >
                    {Number((fraction * 100).toFixed(1))}%
                  </button>
                ))}
              </div>
              <div className="mt-2 flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={sizePercent}
                  disabled={!canSize}
                  onChange={(event) => fillPercent(Number(event.target.value) / 100)}
                  aria-label={t('qtyPercent')}
                  aria-valuetext={t('qtyPercentValue', { percent: sizePercent })}
                  className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-40"
                />
                <span className="tabular w-10 text-right text-[12px] text-text-muted">{sizePercent}%</span>
              </div>
            </>
          )}
        </div>

        <div className="space-y-2.5 rounded-inner border border-border-subtle p-3">
          <Protection
            id="order-sl"
            label={fields('stopLoss')}
            note={
              liquidation !== null && Number.isFinite(liquidation) && liquidation > 0 ? (
                <span className="font-medium text-[#ff1a1a]">
                  {t('liquidatedAt', { price: formatPrice(liquidation, currency) })}
                </span>
              ) : null
            }
            enabled={slOn}
            onToggle={(on) => {
              setSlOn(on);
              if (on) fillDefaults(reference, { sl: true, tp: false });
            }}
            locked={riskMode}
            value={stopLoss}
            armed={armed === 'sl'}
            onFocus={() => {
              setPickTarget('sl');
              fillDefaults(reference, { sl: true, tp: false });
            }}
            onChange={setStopLoss}
            wrongSide={slWrongSide ? t('wrongSide', { direction: isBuy ? 'below' : 'above' }) : null}
            outcome={outcomeAt(sl)}
          />
          <Protection
            id="order-tp"
            label={fields('takeProfit')}
            enabled={tpOn}
            onToggle={(on) => {
              setTpOn(on);
              if (on) fillDefaults(reference, { sl: false, tp: true });
            }}
            value={takeProfit}
            armed={armed === 'tp'}
            onFocus={() => {
              setPickTarget('tp');
              fillDefaults(reference, { sl: false, tp: true });
            }}
            onChange={setTakeProfit}
            wrongSide={tpWrongSide ? t('wrongSide', { direction: isBuy ? 'above' : 'below' }) : null}
            outcome={outcomeAt(tp)}
          />
        </div>

        <dl className="tabular space-y-1 rounded-inner bg-bg px-3 py-2 text-[12px]">
          <div className="flex justify-between">
            <dt className="text-text-muted">
              {leverage !== 1 ? t('margin', { leverage }) : isBuy ? t('cost') : t('marginRequired')}
            </dt>
            <dd className="font-medium">{hasValue ? formatPrice(margin, currency) : '—'}</dd>
          </div>
          {leverage !== 1 && hasValue && (
            <div className="flex justify-between">
              <dt className="text-text-muted">{t('positionValue')}</dt>
              <dd>{formatPrice(orderValue, currency)}</dd>
            </div>
          )}
          {liquidation !== null && Number.isFinite(liquidation) && (
            <div className="flex justify-between">
              <dt className="text-text-muted">{t('liquidationPrice')}</dt>
              <dd className="text-down">{formatPrice(liquidation, currency)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-text-muted">{t('available')}</dt>
            <dd>{formatPrice(availableCash, currency)}</dd>
          </div>
          {riskMode && riskSizing?.ok && (
            <>
              <div className="flex justify-between">
                <dt className="text-text-muted">{t('riskAtStop')}</dt>
                <dd className={`font-medium ${capped ? WARN : 'text-down'}`}>
                  {formatPrice(Number(riskSizing.risk), currency)}
                  {capped
                    ? ` ${t('ofAsked', { amount: formatPrice(riskAmount, currency) })}`
                    : equity > 0 &&
                      ` ${t('ofEquityPercent', { percent: ((Number(riskSizing.risk) / equity) * 100).toFixed(2) })}`}
                </dd>
              </div>
              {Number.isFinite(tp) && reference > 0 && (
                <div className="flex justify-between">
                  <dt className="text-text-muted">{t('rewardRatio')}</dt>
                  <dd className="font-medium text-up">
                    {formatPrice(Math.abs(tp - reference) * qty, currency)} · 1 :{' '}
                    {(Math.abs(tp - reference) / Math.abs(reference - slPrice)).toFixed(2)}
                  </dd>
                </div>
              )}
            </>
          )}
        </dl>
        {riskMode && (
          <p className={`-mt-2 text-[11px] leading-relaxed ${capped ? WARN : 'text-text-subtle'}`}>
            {!(slPrice > 0)
              ? t('setStopToSize')
              : riskSizing && !riskSizing.ok
                ? formatNotice(trading, fields, riskSizing.notice)
                : riskSizing?.ok && riskSizing.capped
                  ? t('capped', {
                      mode: unlimited ? 'unlimited' : leverage !== 1 ? 'leveraged' : 'cash',
                      cash: formatPrice(availableCash, currency),
                      power: formatPrice(buyingPower, currency),
                      leverage,
                      qty: effectiveQuantity,
                      base,
                      risk: formatPrice(riskAmount, currency),
                      side,
                      freeStop: freeStop !== null ? formatPrice(freeStop, currency) : '—',
                      freeDistance: freeDistance !== null ? formatPrice(freeDistance, currency) : '—',
                      raise: String(leverage !== 1 && !unlimited),
                    })
                  : t('slippage')}
          </p>
        )}

        {error && (
          <p role="alert" className="rounded-inner border border-down/30 bg-down-soft px-3 py-2 text-[12px] text-down">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={pending}
          className={`w-full rounded-inner py-2.5 text-[14px] font-medium text-white transition-opacity disabled:opacity-60 ${
            isBuy ? 'bg-up' : 'bg-down'
          }`}
        >
          {pending ? t('placing') : t('submit', { side, base })}
        </button>
        <button
          type="button"
          onClick={clearTicket}
          disabled={pending}
          className="-mt-1.5 w-full rounded-inner border border-border-subtle py-2 text-[13px] font-medium text-text-muted transition-colors hover:border-border-strong hover:text-text disabled:opacity-60"
        >
          {t('cancel')}
        </button>
      </form>
    </section>
  );
}

/** The armed field's hint: its price can come from a click on the chart. */
function PickHint() {
  const t = useTranslations('OrderCard');
  return <span className="font-normal text-primary">{t('pickHint')}</span>;
}

/** Marks the field a chart click will fill. */
const ARMED_CLASS = 'border-primary ring-1 ring-primary';

function PriceField({
  id,
  label,
  value,
  armed,
  onFocus,
  onChange,
  onBlur,
  onUseLast,
}: {
  id: string;
  label: string;
  value: string;
  armed: boolean;
  onFocus: () => void;
  onChange: (value: string) => void;
  /** Leaving the field: a typed entry is complete now. */
  onBlur?: () => void;
  onUseLast?: () => void;
}) {
  const t = useTranslations('OrderCard');
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 flex justify-between text-[12px] font-medium text-text-muted">
        {label}
        {armed && <PickHint />}
      </label>
      <div
        className={`flex h-[38px] items-center rounded-inner border bg-surface focus-within:border-primary ${
          armed ? ARMED_CLASS : 'border-border-subtle'
        }`}
      >
        <NumberInput
          id={id}
          autoComplete="off"
          onFocus={onFocus}
          onBlur={onBlur}
          value={value}
          onValueChange={onChange}
          placeholder="0.00"
          className="tabular h-full min-w-0 flex-1 bg-transparent px-3 text-[14px] outline-none placeholder:text-text-subtle"
        />
        {onUseLast && (
          <button
            type="button"
            onClick={onUseLast}
            className="mr-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary-soft"
          >
            {t('last')}
          </button>
        )}
        <span className="pr-3 text-[12px] text-text-subtle">USD</span>
      </div>
    </div>
  );
}

function Protection({
  id,
  label,
  enabled,
  onToggle,
  value,
  armed,
  onFocus,
  onChange,
  wrongSide,
  outcome,
  locked = false,
  note = null,
}: {
  id: string;
  label: string;
  /** Shown after the label, e.g. where a leveraged order is liquidated. */
  note?: React.ReactNode;
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  /** Kept on, e.g. a stop loss while sizing by risk. */
  locked?: boolean;
  value: string;
  armed: boolean;
  onFocus: () => void;
  onChange: (value: string) => void;
  wrongSide: string | null;
  outcome: { pnl: number; percent: number } | null;
}) {
  const currency = useCurrency();
  const t = useTranslations('OrderCard');
  return (
    <div>
      <label className="flex cursor-pointer items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          checked={enabled}
          disabled={locked}
          title={locked ? t('requiredForRisk') : undefined}
          onChange={(event) => onToggle(event.target.checked)}
          className="h-3.5 w-3.5 accent-[var(--primary)]"
        />
        {label}
        {note}
        {enabled && armed && (
          <span className="ml-auto text-[12px]">
            <PickHint />
          </span>
        )}
      </label>
      {enabled && (
        <div className="mt-2">
          <div
            className={`flex h-[36px] items-center rounded-inner border bg-surface focus-within:border-primary ${
              armed ? ARMED_CLASS : 'border-border-subtle'
            }`}
          >
            <NumberInput
              id={id}
              aria-label={t('fieldPrice', { label })}
              autoComplete="off"
              onFocus={onFocus}
              value={value}
              onValueChange={onChange}
              placeholder={t('triggerPrice')}
              className="tabular h-full min-w-0 flex-1 bg-transparent px-3 text-[13px] outline-none placeholder:text-text-subtle"
            />
            <span className="pr-3 text-[12px] text-text-subtle">{currency}</span>
          </div>
          {wrongSide ? (
            <p className="mt-1 text-[11px] text-down">{wrongSide}</p>
          ) : (
            outcome && (
              <p className={`tabular mt-1 text-[11px] ${outcome.pnl >= 0 ? 'text-up' : 'text-down'}`}>
                {t('ifTriggers', {
                  pnl: `${outcome.pnl >= 0 ? '+' : '−'}${formatPrice(Math.abs(outcome.pnl), currency)}`,
                  percent: `${outcome.percent >= 0 ? '+' : ''}${outcome.percent.toFixed(2)}%`,
                })}
              </p>
            )
          )}
        </div>
      )}
    </div>
  );
}
