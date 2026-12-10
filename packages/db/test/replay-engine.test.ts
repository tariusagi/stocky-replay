import { describe, expect, it } from 'vitest';
import {
  type ReplayMarket,
  advanceBar,
  marketOrderWaitsInside,
  barIsAmbiguous,
  cancelAllOrders,
  closeAllPositions,
  closePosition,
  equityOf,
  modifyOrder,
  placeOrder,
  updateProtection,
} from '../src/replay/engine';
import {
  type ReplayState,
  initialReplayState,
  parseReplayState,
  serializeReplayState,
} from '../src/replay/state';
import { tradingCalendar } from '../src/settlement';

const T0 = Date.UTC(2023, 2, 12);
const market = (price: string, time = T0): ReplayMarket => ({
  sessionId: 's1',
  symbolId: 'CRYPTO:BTCUSDT',
  label: 'BTC',
  price,
  time,
});
const ctx = { sessionId: 's1', label: 'BTC' };
const bar = (open: number, high: number, low: number, close: number, time = T0 + 3_600_000) => ({
  time,
  open,
  high,
  low,
  close,
});

function ok(result: ReturnType<typeof placeOrder>): ReplayState {
  if (!result.ok) throw new Error(result.notice.key);
  return result.state;
}

describe('replay engine: orders', () => {
  it('pays the session’s costs on opening and closing, the P&L net of both', () => {
    const costs = { feePct: 0.1, sellTaxPct: 0.1 };
    const opened = ok(placeOrder(initialReplayState('100000'), { ...market('20000'), costs }, {
      side: 'BUY',
      type: 'MARKET',
      quantity: '1',
    }));
    // 20,000 of margin and a 0.1% fee of 20.
    expect(opened.positions[0]!.fees).toBe('20');
    expect(opened.cash).toBe('79980');
    const closed = ok(closePosition(opened, { ...market('22000'), costs }, opened.positions[0]!.id));
    // Selling pays 0.2% of 22,000: 44.
    expect(closed.closed[0]).toMatchObject({ fees: '64', realizedPnl: '1936' });
    expect(closed.cash).toBe('101936');
    expect(closed.realizedPnl).toBe('1936');
  });

  it('reads positions saved before costs as having paid none', () => {
    const saved = serializeReplayState(ok(placeOrder(initialReplayState('100000'), market('20000'), {
      side: 'BUY', type: 'MARKET', quantity: '1',
    })));
    const old = { ...saved, positions: (saved.positions as Array<Record<string, unknown>>).map(({ fees: _f, ...rest }) => rest) };
    expect(parseReplayState(old, '100000').positions[0]!.fees).toBe('0');
  });

  it('fills a market order at the replay price and locks its margin', () => {
    const result = placeOrder(initialReplayState('100000'), market('20000'), {
      side: 'BUY',
      type: 'MARKET',
      quantity: '1',
    });
    expect(result.notice).toEqual({
      key: 'marketFilled',
      values: { side: 'BUY', qty: '1', asset: 'BTC', price: '$20,000.00' },
    });
    const state = ok(result);
    expect(state.cash).toBe('80000');
    expect(state.positions).toHaveLength(1);
    expect(state.positions[0]).toMatchObject({ side: 'LONG', entryPrice: '20000', margin: '20000', orderType: 'MARKET' });
  });

  it('refuses what the live account refuses', () => {
    const base = initialReplayState('1000');
    expect(placeOrder(base, market('20000'), { side: 'BUY', type: 'MARKET', quantity: '1' })).toEqual({
      ok: false,
      notice: { key: 'notEnoughCash' },
    });
    const limitAbove = placeOrder(initialReplayState('100000'), market('20000'), {
      side: 'BUY',
      type: 'STOP',
      quantity: '1',
      stopPrice: '19000',
    });
    expect(limitAbove.ok).toBe(false);
  });

  it('sizes by risk from equity, as the live ticket does', () => {
    const state = ok(
      placeOrder(initialReplayState('100000'), market('20000'), {
        side: 'BUY',
        type: 'MARKET',
        quantity: '',
        stopLoss: '19900',
        risk: { unit: 'percent', value: '1', leverage: 100 },
      }),
    );
    // 1% of $100k over a $100 stop = 10 BTC; at 100x its margin is $2,000.
    expect(state.positions[0]).toMatchObject({ quantity: '10', leverage: 100, margin: '2000' });
    expect(state.cash).toBe('98000');
  });

  it('rests a limit order and fills it where the bar reaches it', () => {
    const resting = ok(
      placeOrder(initialReplayState('100000'), market('20000'), {
        side: 'BUY',
        type: 'LIMIT',
        quantity: '1',
        limitPrice: '19500',
      }),
    );
    expect(resting.orders).toHaveLength(1);
    // Did not reach it.
    expect(advanceBar(resting, bar(20000, 20100, 19600, 19700), ctx).state.orders).toHaveLength(1);
    // Reached it: fills at the limit.
    const { state, events } = advanceBar(resting, bar(19800, 19900, 19400, 19600), ctx);
    expect(state.orders).toHaveLength(0);
    expect(state.positions[0]?.entryPrice).toBe('19500');
    expect(events[0]?.notice).toEqual({
      key: 'orderFilled',
      values: { type: 'LIMIT', side: 'BUY', qty: '1', asset: 'BTC', price: '$19,500.00' },
    });
    // Opened below it: fills at the better open.
    expect(advanceBar(resting, bar(19300, 19400, 19200, 19300), ctx).state.positions[0]?.entryPrice).toBe('19300');
  });

  it('triggers a stop-limit, then fills it when the limit is reachable', () => {
    const resting = ok(
      placeOrder(initialReplayState('100000'), market('20000'), {
        side: 'BUY',
        type: 'STOP_LIMIT',
        quantity: '1',
        stopPrice: '20500',
        limitPrice: '20400',
      }),
    );
    // Gapped up through the stop to 20600 and never came back to 20400.
    const triggered = advanceBar(resting, bar(20600, 20800, 20550, 20700), ctx);
    expect(triggered.state.orders[0]?.triggeredAt).not.toBeNull();
    expect(triggered.state.positions).toHaveLength(0);
    const filled = advanceBar(triggered.state, bar(20500, 20550, 20350, 20450), ctx);
    expect(filled.state.positions[0]?.entryPrice).toBe('20400');
  });

  it('moves a pending order only somewhere it could have been placed', () => {
    const resting = ok(
      placeOrder(initialReplayState('100000'), market('20000'), {
        side: 'BUY',
        type: 'LIMIT',
        quantity: '1',
        limitPrice: '19500',
      }),
    );
    const id = resting.orders[0]!.id;
    expect(modifyOrder(resting, market('20000'), id, { limitPrice: '19000' }).ok).toBe(true);
    const bad = modifyOrder(resting, market('20000'), id, { stopLoss: '19600' });
    expect(bad.ok).toBe(false);
    const cancelled = cancelAllOrders(resting);
    expect(cancelled.notice).toEqual({ key: 'cancelledOrders', values: { count: 1 } });
  });
});

describe('replay engine: exits', () => {
  const long = (stopLoss?: string, takeProfit?: string) =>
    ok(
      placeOrder(initialReplayState('100000'), market('20000'), {
        side: 'BUY',
        type: 'MARKET',
        quantity: '1',
        stopLoss,
        takeProfit,
      }),
    );

  it('closes at the stop loss the bar reached, returning margin minus the loss', () => {
    const { state, events } = advanceBar(long('19000', '22000'), bar(19800, 19900, 18900, 19100), ctx);
    expect(state.positions).toHaveLength(0);
    expect(state.closed[0]).toMatchObject({ closeReason: 'STOP_LOSS', exitPrice: '19000', realizedPnl: '-1000' });
    expect(state.cash).toBe('99000');
    expect(state.realizedPnl).toBe('-1000');
    expect(events[0]?.notice).toEqual({
      key: 'exitClosed',
      values: { reason: 'STOP_LOSS', asset: 'BTC', side: 'LONG', price: '$19,000.00', pnl: '−$1,000.00' },
    });
  });

  it('takes the loss when a bar reached both the stop and the target (worst case)', () => {
    const { state } = advanceBar(long('19000', '21000'), bar(20000, 21500, 18500, 20000), ctx);
    expect(state.closed[0]?.closeReason).toBe('STOP_LOSS');
  });

  it('closes at the open when the bar gapped past the stop', () => {
    const { state } = advanceBar(long('19000'), bar(18000, 18200, 17800, 18100), ctx);
    expect(state.closed[0]).toMatchObject({ closeReason: 'STOP_LOSS', exitPrice: '18000' });
  });

  it('takes the target when only it was reached', () => {
    const { state } = advanceBar(long('19000', '21000'), bar(20100, 21200, 20050, 21100), ctx);
    expect(state.closed[0]).toMatchObject({ closeReason: 'TAKE_PROFIT', exitPrice: '21000', realizedPnl: '1000' });
  });

  it('lets a position filled inside a bar hit its stop there, but not its target', () => {
    const resting = ok(
      placeOrder(initialReplayState('100000'), market('20000'), {
        side: 'BUY',
        type: 'LIMIT',
        quantity: '1',
        limitPrice: '19500',
        stopLoss: '19000',
        takeProfit: '19900',
      }),
    );
    // Reaches the target, the entry and the stop: entered, then stopped out.
    const both = advanceBar(resting, bar(20000, 20000, 18900, 19200), ctx);
    expect(both.state.closed[0]?.closeReason).toBe('STOP_LOSS');
    // Reaches the entry and the target only: the target waits for the next bar.
    const targetOnly = advanceBar(resting, bar(20000, 20000, 19400, 19950), ctx);
    expect(targetOnly.state.positions).toHaveLength(1);
  });

  it('liquidates a leveraged position without a stop when its margin is gone', () => {
    const leveraged = ok(
      placeOrder(initialReplayState('100000'), market('20000'), {
        side: 'BUY',
        type: 'MARKET',
        quantity: '',
        stopLoss: '19900',
        risk: { unit: 'amount', value: '1000', leverage: 100 },
      }),
    );
    // Remove the stop, then fall past the 1% liquidation price (19,800).
    const id = leveraged.positions[0]!.id;
    const naked = ok(updateProtection(leveraged, market('20000'), id, { stopLoss: '', takeProfit: '' }));
    const { state } = advanceBar(naked, bar(19950, 19960, 19700, 19750), ctx);
    expect(state.closed[0]).toMatchObject({ closeReason: 'LIQUIDATION', exitPrice: '19800' });
  });

  it('closes part of a position, with its share of the margin', () => {
    const position = long();
    const id = position.positions[0]!.id;
    const result = closePosition(position, market('21000'), id, '0.25');
    const state = ok(result);
    expect(state.positions[0]).toMatchObject({ quantity: '0.75', margin: '15000' });
    expect(state.closed[0]).toMatchObject({ quantity: '0.25', partial: true, realizedPnl: '250' });
    expect(result.notice).toEqual({
      key: 'closedPartial',
      values: { asset: 'BTC', price: '$21,000.00', pnl: '+$250.00', qty: '0.25', total: '1' },
    });
    expect(equityOf(state, '21000')).toBe('101000');
    expect(ok(closeAllPositions(state, market('21000'))).cash).toBe('101000');
  });
});

describe('replay engine: settling and storage', () => {
  it('knows when a bar needs its minutes to settle', () => {
    const state = ok(
      placeOrder(initialReplayState('100000'), market('20000'), {
        side: 'BUY',
        type: 'MARKET',
        quantity: '1',
        stopLoss: '19000',
        takeProfit: '21000',
      }),
    );
    expect(barIsAmbiguous(state, bar(20000, 20500, 18900, 20000))).toBe(false);
    expect(barIsAmbiguous(state, bar(20000, 21500, 18500, 20000))).toBe(true);
  });

  it('round-trips through storage, dates included', () => {
    const state = ok(
      placeOrder(initialReplayState('100000'), market('20000'), { side: 'BUY', type: 'MARKET', quantity: '1' }),
    );
    const stored = JSON.parse(JSON.stringify(serializeReplayState(state)));
    const back = parseReplayState(stored, '100000');
    expect(back).toEqual(state);
    expect(back.positions[0]?.openedAt).toBeInstanceOf(Date);
    expect(parseReplayState(null, '5000').cash).toBe('5000');
  });
});

describe('replay engine: Vietnamese stocks', () => {
  const vn = (date: string, time = '10:00') => Date.parse(`${date}T${time}:00+07:00`);
  // Mon 28 Sep 2026 to Fri 2 Oct, all trading days.
  const calendar = tradingCalendar(['2026-09-28', '2026-09-29', '2026-09-30', '2026-10-01', '2026-10-02']);
  const fpt = (price: string, time: number): ReplayMarket => ({
    sessionId: 's1',
    symbolId: 'HOSE:FPT',
    label: 'FPT',
    price,
    time,
    currency: 'VND',
    calendar,
    reference: '60000',
    formatTime: (at) => new Date(at).toISOString(),
  });

  it('keeps to the exchange: no shorting, whole lots, prices on steps and in the band', () => {
    const start = initialReplayState('1000000000');
    const at = vn('2026-09-28');
    expect(placeOrder(start, fpt('60000', at), { side: 'SELL', type: 'MARKET', quantity: '100' })).toMatchObject({
      ok: false,
      notice: { key: 'noShortSelling' },
    });
    // Off the rules: moved onto them, and said so, rather than refused.
    expect(placeOrder(start, fpt('60000', at), { side: 'BUY', type: 'MARKET', quantity: '150' })).toMatchObject({
      ok: true,
      adjustments: [{ field: 'quantity', from: '150', to: '100' }],
    });
    expect(placeOrder(start, fpt('60000', at), { side: 'BUY', type: 'MARKET', quantity: '50' })).toMatchObject({
      ok: false,
      notice: { key: 'wholeLots' },
    });
    // Below the floor (55,800 on a 60,000 reference): the floor. Off the step: the nearest step.
    expect(
      placeOrder(start, fpt('60000', at), {
        side: 'BUY',
        type: 'LIMIT',
        quantity: '100',
        limitPrice: '55000',
        stopLoss: '54123',
      }),
    ).toMatchObject({
      ok: true,
      adjustments: [
        { field: 'limitPrice', from: '55000', to: '55800' },
        { field: 'stopLoss', from: '54123', to: '54100' },
      ],
    });
    const filled = placeOrder(start, fpt('60000', at), { side: 'BUY', type: 'MARKET', quantity: '100' });
    expect(filled).toMatchObject({ ok: true, notice: { values: { price: '60,000 ₫' } } });
  });

  it('holds Monday’s shares until 12:30 on Wednesday', () => {
    const bought = ok(
      placeOrder(initialReplayState('1000000000'), fpt('60000', vn('2026-09-28')), {
        side: 'BUY',
        type: 'MARKET',
        quantity: '1000',
        stopLoss: '58000',
      }),
    );
    const position = bought.positions[0]!;
    expect(closePosition(bought, fpt('61000', vn('2026-09-29', '14:00')), position.id)).toMatchObject({
      ok: false,
      notice: { key: 'notSettled', values: { eta: new Date(vn('2026-09-30', '12:30')).toISOString() } },
    });
    expect(closeAllPositions(bought, fpt('61000', vn('2026-09-30', '11:00')))).toMatchObject({
      ok: false,
      notice: { key: 'notSettled' },
    });
    expect(closePosition(bought, fpt('61000', vn('2026-09-30', '13:00')), position.id, '150')).toMatchObject({
      ok: false,
      notice: { key: 'wholeLots' },
    });
    expect(closePosition(bought, fpt('61000', vn('2026-09-30', '13:00')), position.id).ok).toBe(true);
  });

  it('waits for settlement before a stop loss can fire', () => {
    const bought = ok(
      placeOrder(initialReplayState('1000000000'), fpt('60000', vn('2026-09-28')), {
        side: 'BUY',
        type: 'MARKET',
        quantity: '100',
        stopLoss: '58000',
      }),
    );
    const vnCtx = { sessionId: 's1', label: 'FPT', currency: 'VND' as const, calendar };
    const tuesday = advanceBar(bought, bar(59000, 59000, 57000, 57500, vn('2026-09-29')), vnCtx);
    expect(tuesday.state.positions).toHaveLength(1);
    const wednesday = advanceBar(tuesday.state, bar(57500, 57800, 57000, 57200, vn('2026-09-30', '13:00')), vnCtx);
    expect(wednesday.state.positions).toHaveLength(0);
    expect(wednesday.events[0]).toMatchObject({ kind: 'close', notice: { values: { price: '57,500 ₫' } } });
  });
});

describe('replay engine: a locked stop loss', () => {
  const place = (type: 'MARKET' | 'LIMIT', extra: Record<string, string> = {}) =>
    ok(
      placeOrder(initialReplayState('100000'), market('20000'), {
        side: 'BUY',
        type,
        quantity: '1',
        stopLoss: '19000',
        takeProfit: '23000',
        lockStop: true,
        ...extra,
      }),
    );

  it('remembers the stop it was placed with, by order id, and keeps it through storage', () => {
    const open = place('MARKET');
    const orderId = open.positions[0]!.orderId!;
    expect(open.stopFloors).toEqual({ [orderId]: '19000' });
    expect(parseReplayState(serializeReplayState(open), '100000').stopFloors).toEqual(open.stopFloors);
    // An order placed without the lock has none, and is as free as ever.
    const free = ok(placeOrder(initialReplayState('100000'), market('20000'), { side: 'BUY', type: 'MARKET', quantity: '1', stopLoss: '19000' }));
    expect(free.stopFloors).toEqual({});
  });

  it('lets a position’s stop be raised, and put back to where it was, but not lowered or removed', () => {
    const open = place('MARKET');
    const id = open.positions[0]!.id;
    const raised = ok(updateProtection(open, market('20500'), id, { stopLoss: '19500', takeProfit: '23000' }));
    expect(raised.positions[0]!.stopLoss).toBe('19500');
    expect(ok(updateProtection(raised, market('20500'), id, { stopLoss: '19000', takeProfit: '23000' })).positions[0]!.stopLoss).toBe('19000');
    const lowered = updateProtection(open, market('20500'), id, { stopLoss: '18900', takeProfit: '23000' });
    expect(lowered.ok).toBe(false);
    if (!lowered.ok) expect(lowered.notice.key).toBe('stopBelowOriginal');
    const removed = updateProtection(open, market('20500'), id, { stopLoss: '', takeProfit: '23000' });
    expect(removed.ok).toBe(false);
    if (!removed.ok) expect(removed.notice.key).toBe('stopLossLocked');
  });

  it('lets the take profit go, with the stop kept', () => {
    const open = place('MARKET');
    const result = ok(updateProtection(open, market('20500'), open.positions[0]!.id, { stopLoss: '19000', takeProfit: '' }));
    expect(result.positions[0]!.takeProfit).toBeNull();
  });

  it('applies the same to a pending order, and its position keeps the floor when it fills', () => {
    const pending = place('LIMIT', { limitPrice: '19500', stopLoss: '18500', takeProfit: '22000' });
    const orderId = pending.orders[0]!.id;
    expect(modifyOrder(pending, market('20000'), orderId, { stopLoss: '18400' }).ok).toBe(false);
    expect(modifyOrder(pending, market('20000'), orderId, { stopLoss: '' }).ok).toBe(false);
    const raised = modifyOrder(pending, market('20000'), orderId, { stopLoss: '18800', takeProfit: '' });
    expect(raised.ok).toBe(true);
    const { state, events } = advanceBar(ok(raised), bar(19800, 19900, 19400, 19600), ctx);
    expect(events.map((event) => event.kind)).toEqual(['fill']);
    expect(events[0]).toMatchObject({ orderId, positionId: state.positions[0]!.id });
    // The floor is still the one it was placed with: 18500, though the stop is now 18800.
    const id = state.positions[0]!.id;
    expect(updateProtection(state, market('19600'), id, { stopLoss: '18600', takeProfit: '' }).ok).toBe(true);
    expect(updateProtection(state, market('19600'), id, { stopLoss: '18400', takeProfit: '' }).ok).toBe(false);
  });

  it('names the order and the reason when a position leaves', () => {
    const open = place('MARKET');
    const { events } = advanceBar(open, bar(20000, 20100, 18900, 19000), ctx);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ kind: 'close', reason: 'STOP_LOSS', orderId: open.positions[0]!.orderId });
  });
});

describe('replay engine: a market order at the next open', () => {
  it('waits for the next bar and fills at its open, not at the price now', () => {
    const placed = placeOrder(initialReplayState('100000'), { ...market('20000'), marketAtNextOpen: true }, { side: 'BUY', type: 'MARKET', quantity: '1' });
    if (!placed.ok) throw new Error(placed.notice.key);
    expect(placed.notice.key).toBe('marketNextOpen');
    expect(placed.state.positions).toHaveLength(0);
    expect(placed.state.orders).toHaveLength(1);
    const played = advanceBar(placed.state, bar(20500, 21000, 20400, 20800), ctx);
    expect(played.state.orders).toHaveLength(0);
    expect(played.state.positions[0]).toMatchObject({ entryPrice: '20500', orderType: 'MARKET' });
  });
});


describe('a market order on bars finer than a day', () => {
  const DAY = 86_400_000;
  const dayKey = (time: number) => Math.floor(time / DAY);
  const bar = (time: number, open: number) => ({ time, open, high: open + 1, low: open - 1, close: open });
  const ctx = { sessionId: 's', label: 'X', dayKey };

  it('waits for the first bar of the next day, not the next hour', () => {
    const at = 10 * DAY + 10 * 3_600_000; // 10:00 on a day: the bars up to 09:00 have been seen
    const placed = placeOrder(initialReplayState('100000'), { ...market('100'), time: at, marketAtNextOpen: true }, { side: 'BUY', type: 'MARKET', quantity: '1' });
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    const hour = advanceBar(placed.state, bar(at, 101), ctx);
    expect(hour.state.positions).toHaveLength(0);
    expect(hour.state.orders).toHaveLength(1);
    const late = advanceBar(hour.state, bar(at + 5 * 3_600_000, 103), ctx);
    expect(late.state.orders).toHaveLength(1);
    const next = advanceBar(late.state, bar(11 * DAY + 2 * 3_600_000, 110), ctx);
    expect(next.state.orders).toHaveLength(0);
    expect(Number(next.state.positions[0]!.entryPrice)).toBe(110);
  });
  it('knows a whole bar that starts on the order\'s day has the next day inside it', () => {
    const at = 10 * DAY + 10 * 3_600_000;
    const placed = placeOrder(initialReplayState('100000'), { ...market('100'), time: at, marketAtNextOpen: true }, { side: 'BUY', type: 'MARKET', quantity: '1' });
    if (!placed.ok) throw new Error('not placed');
    expect(marketOrderWaitsInside(placed.state, bar(at, 100), dayKey)).toBe(true);
    expect(marketOrderWaitsInside(placed.state, bar(11 * DAY, 100), dayKey)).toBe(false);
    expect(marketOrderWaitsInside(placed.state, bar(at, 100), undefined)).toBe(false);
  });
});
