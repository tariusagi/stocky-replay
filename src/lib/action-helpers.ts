import { type Money, money } from '@stocky/db/pure';
import { getTranslations } from './local-i18n';
import type messages from '../../messages/en.json';

/** What every server action returns to the client. */
export type ActionResult =
  | { ok: true; id?: string; /** Several things made at once (runs of several strategies), in order. */ ids?: string[]; message?: string }
  | { ok: false; error: string };

/** A form field an amount can come from; each has a translated name under Fields. */
export type AmountField = keyof typeof messages.Fields;

/**
 * Runs an action and turns an unexpected failure into a message for the form, in the user's language, so no action ever throws at the
 * client. There is one user here (the browser's owner), so nobody signs in.
 */
export async function withUser(run: (userId: string) => Promise<ActionResult>): Promise<ActionResult> {
  const t = await getTranslations('Errors');
  try {
    return await run('local');
  } catch (error) {
    console.error('[action]', error);
    return { ok: false, error: t('generic' as never) };
  }
}

/** Parses a user-entered decimal, rejecting anything not a positive number. */
export async function parseAmount(raw: string, field: AmountField): Promise<Money | { error: string }> {
  const t = await getTranslations('Errors');
  const name = (await getTranslations('Fields'))(field as never);
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { error: t('required' as never, { field: name }) };
  if (!/^\d*\.?\d+$/.test(trimmed)) return { error: t('notNumber' as never, { field: name }) };
  const value = money(trimmed);
  if (Number(value) <= 0) return { error: t('notPositive' as never, { field: name }) };
  return value;
}

/** Like {@link parseAmount}, but a blank field means "not set". */
export async function parseOptionalAmount(
  raw: string | null | undefined,
  field: AmountField,
): Promise<Money | null | { error: string }> {
  if (raw == null || raw.trim().length === 0) return null;
  return parseAmount(raw, field);
}
