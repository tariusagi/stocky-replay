import type { ActionResult } from '@/lib/action-helpers';
import { sanitizeTradeSettings } from '@/lib/trade-settings';
import { writeSetting } from '@/local/settings';

/** Keeps the order-ticket defaults in this browser. */
export async function saveTradeSettings(input: unknown): Promise<ActionResult> {
  writeSetting('tradeSettings', { ...sanitizeTradeSettings(input) });
  return { ok: true };
}
