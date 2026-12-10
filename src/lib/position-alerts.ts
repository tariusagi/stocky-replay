/**
 * The price alerts a long or short position keeps at its three levels (stop loss, entry, target): set when the position is drawn, moved
 * when it is, and removed when it is deleted or its "Set alerts" setting is unchecked. Where the alerts live (the account, or a replay
 * session) is the host's: it gives the chart a {@link PositionAlertApi}.
 */

import type { Drawing } from './drawings';
import { positionLevels } from './position-drawing';

export const POSITION_ALERT_KEYS = ['sl', 'entry', 'tp'] as const;
export type PositionAlertKey = (typeof POSITION_ALERT_KEYS)[number];

/** What a host does with alerts. `create` gives the new alert's id, or null when none was made (refused, a limit reached). */
export interface PositionAlertApi {
  create(price: number): Promise<string | null> | string | null;
  move(id: string, price: number): void;
  remove(id: string): void;
}

export function isPosition(drawing: Pick<Drawing, 'kind'>): boolean {
  return drawing.kind === 'long' || drawing.kind === 'short';
}

/** Whether a position keeps alerts: unless its "Set alerts" setting is unchecked. */
export function wantsAlerts(drawing: Pick<Drawing, 'style'>): boolean {
  return drawing.style?.setAlerts !== false;
}

/**
 * The drawings after a change, with the alerts of their positions brought in line. `before` is what the chart showed, whose alert ids are
 * the live ones: a position new to the chart gets three alerts (each id arrives through `onCreated` when the host has made it), one that
 * moved a level moves that alert, one switched off or gone loses its alerts. `pending` holds the alerts being made, so none is made twice.
 */
export function reconcilePositionAlerts(
  before: readonly Drawing[],
  after: readonly Drawing[],
  api: PositionAlertApi,
  pending: Set<string>,
  onCreated: (drawingId: string, key: PositionAlertKey, id: string, madeAt: number) => void,
): Drawing[] {
  const prior = new Map(before.map((drawing) => [drawing.id, drawing]));
  const kept = new Set(after.map((drawing) => drawing.id));
  const result = after.map((drawing): Drawing => {
    if (!isPosition(drawing)) return drawing;
    const old = prior.get(drawing.id);
    const live = old?.alerts ?? {};
    if (!wantsAlerts(drawing)) {
      for (const id of Object.values(live)) api.remove(id);
      const { alerts: _gone, ...rest } = drawing;
      return rest;
    }
    const levels = positionLevels(drawing);
    const was = old ? positionLevels(old) : null;
    const alerts: NonNullable<Drawing['alerts']> = {};
    for (const key of POSITION_ALERT_KEYS) {
      const id = live[key];
      if (id) {
        alerts[key] = id;
        if (was && was[key] !== levels[key]) api.move(id, levels[key]);
        continue;
      }
      const token = `${drawing.id}:${key}`;
      if (pending.has(token)) continue;
      pending.add(token);
      const madeAt = levels[key];
      void Promise.resolve(api.create(madeAt))
        .then((made) => {
          if (made) onCreated(drawing.id, key, made, madeAt);
        })
        .catch(() => undefined)
        .finally(() => pending.delete(token));
    }
    const { alerts: _old, ...rest } = drawing;
    return Object.keys(alerts).length > 0 ? { ...rest, alerts } : rest;
  });
  // A position that has left the chart takes its alerts with it.
  for (const old of before) {
    if (!isPosition(old) || kept.has(old.id)) continue;
    for (const id of Object.values(old.alerts ?? {})) api.remove(id);
  }
  return result;
}
