import { describe, expect, it } from 'vitest';
import { cleanIdea, closePosition, placeOrder } from '../src/replay/engine';
import { exitKind } from '../src/replay/exit-kind';
import { initialReplayState, parseReplayState, serializeReplayState } from '../src/replay/state';

const market = { sessionId: 's1', symbolId: 'CRYPTO:BTCUSDT', label: 'BTC', price: '100', time: Date.UTC(2023, 2, 12) };

describe('trade ideas', () => {
  it('cleans an idea', () => {
    expect(cleanIdea('  breakout \n above  the base ')).toBe('breakout above the base');
    expect(cleanIdea('   ')).toBeNull();
    expect(cleanIdea(undefined)).toBeNull();
    expect(cleanIdea('x'.repeat(600))).toHaveLength(500);
  });

  it('follows the order into the position, the closed trade and the saved state', () => {
    const placed = placeOrder(initialReplayState('10000'), market, { side: 'BUY', type: 'MARKET', quantity: '1', idea: 'Retest of support' });
    if (!placed.ok) throw new Error(placed.notice.key);
    expect(placed.state.positions[0]!.idea).toBe('Retest of support');
    const closed = closePosition(placed.state, market, placed.state.positions[0]!.id);
    if (!closed.ok) throw new Error(closed.notice.key);
    expect(closed.state.closed[0]!.idea).toBe('Retest of support');
    const back = parseReplayState(JSON.parse(JSON.stringify(serializeReplayState(closed.state))), '10000');
    expect(back.closed[0]!.idea).toBe('Retest of support');
  });

  it('keeps a pending order’s idea', () => {
    const placed = placeOrder(initialReplayState('10000'), market, { side: 'BUY', type: 'LIMIT', quantity: '1', limitPrice: '90', idea: 'Dip buy' });
    if (!placed.ok) throw new Error(placed.notice.key);
    expect(placed.state.orders[0]!.idea).toBe('Dip buy');
  });
});

describe('exit kind', () => {
  const base = { side: 'LONG' as const, entryPrice: '100' };
  it('tells a stop that locked a profit from a loss', () => {
    expect(exitKind({ ...base, closeReason: 'STOP_LOSS', exitPrice: '110' })).toBe('TRAIL_PROFIT');
    expect(exitKind({ ...base, closeReason: 'STOP_LOSS', exitPrice: '95' })).toBe('STOP_LOSS');
    expect(exitKind({ ...base, closeReason: 'STOP_LOSS', exitPrice: '100' })).toBe('STOP_LOSS');
    expect(exitKind({ ...base, closeReason: 'TAKE_PROFIT', exitPrice: '120' })).toBe('TAKE_PROFIT');
    expect(exitKind({ ...base, closeReason: null, exitPrice: null })).toBeNull();
    expect(exitKind({ side: 'SHORT', entryPrice: '100', closeReason: 'STOP_LOSS', exitPrice: '90' })).toBe('TRAIL_PROFIT');
  });
});

import { setPositionIdea } from '../src/replay/engine';
describe('rewording an idea', () => {
  it('replaces, clears and refuses', () => {
    const placed = placeOrder(initialReplayState('10000'), market, { side: 'BUY', type: 'MARKET', quantity: '1', idea: 'first' });
    if (!placed.ok) throw new Error(placed.notice.key);
    const id = placed.state.positions[0]!.id;
    expect(setPositionIdea(placed.state, id, '  second  ')!.positions[0]!.idea).toBe('second');
    expect(setPositionIdea(placed.state, id, '')!.positions[0]!.idea).toBeNull();
    expect(setPositionIdea(placed.state, 'nope', 'x')).toBeNull();
  });
});

import { addAlert, advanceBar, moveAlert, removeAlert } from '../src/replay/engine';
describe('price alerts', () => {
  const ctx = { sessionId: 's1', label: 'BTC' };
  const bar = (low: number, high: number) => ({ time: market.time + 3_600_000, open: low, high, low, close: high });
  it('are set, moved and removed', () => {
    const added = addAlert(initialReplayState('1000'), 105)!;
    expect(added.state.alerts).toEqual([{ id: added.id, price: '105' }]);
    expect(moveAlert(added.state, added.id, 110)!.alerts[0]!.price).toBe('110');
    expect(moveAlert(added.state, 'nope', 110)).toBeNull();
    expect(addAlert(initialReplayState('1000'), 0)).toBeNull();
    expect(removeAlert(added.state, added.id).alerts).toEqual([]);
  });
  it('fire when a bar touches them, once', () => {
    const added = addAlert(initialReplayState('1000'), 105)!;
    const miss = advanceBar(added.state, bar(100, 104), ctx);
    expect(miss.events).toEqual([]);
    expect(miss.state.alerts).toHaveLength(1);
    const hit = advanceBar(added.state, bar(100, 106), ctx);
    expect(hit.events).toHaveLength(1);
    expect(hit.events[0]).toMatchObject({ kind: 'alert', alertId: added.id, price: 105 });
    expect(hit.state.alerts).toEqual([]);
  });
  it('are kept in the saved state', () => {
    const added = addAlert(initialReplayState('1000'), 105)!;
    const back = parseReplayState(JSON.parse(JSON.stringify(serializeReplayState(added.state))), '1000');
    expect(back.alerts).toEqual(added.state.alerts);
  });
});

import { setOrderIdea } from '../src/replay/engine';
describe('setOrderIdea', () => {
  it('rewords a pending order idea, and says so when the order is gone', () => {
    const state = { orders: [{ id: 'o1', idea: 'first' }, { id: 'o2', idea: null }] } as never;
    const next = setOrderIdea(state, 'o1', '  second  ') as unknown as { orders: { idea: string | null }[] };
    expect(next.orders[0]!.idea).toBe('second');
    expect(next.orders[1]!.idea).toBeNull();
    expect((setOrderIdea(state, 'o1', '') as unknown as { orders: { idea: string | null }[] }).orders[0]!.idea).toBeNull();
    expect(setOrderIdea(state, 'nope', 'x')).toBeNull();
  });
});
