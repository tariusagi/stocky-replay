import type { Notice } from '@stocky/db/pure';
import type messages from '../../messages/en.json';

type Fields = keyof typeof messages.Fields;

/** Every trading message: the engines' notices, plus those only the app words. */
export type TradingKey = keyof typeof messages.Trading;

/** A translator for one namespace, as useTranslations and getTranslations return. */
interface Translate<Key extends string> {
  (key: Key, values?: Record<string, string | number>): string;
}

/**
 * Words a notice from the trading rules or the replay engine in the user's
 * language: `t` over Trading, `fields` over Fields for a `field` value.
 */
export function formatNotice(
  t: Translate<TradingKey>,
  fields: Translate<Fields>,
  notice: Notice | { key: TradingKey; values?: Notice['values'] },
): string {
  const values = { ...notice.values };
  if (typeof values.field === 'string') values.field = fields(values.field as Fields);
  return t(notice.key, values);
}
