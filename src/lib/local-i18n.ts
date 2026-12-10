import { createTranslator } from 'next-intl';
import en from '../../messages/en.json';

type Messages = typeof en;

let current: { locale: string; messages: Messages } = { locale: 'en', messages: en };

/** Told by the language provider which language is on screen, so the code that is not a component (the actions) speaks it too. */
export function setCurrentMessages(locale: string, messages: unknown): void {
  current = { locale, messages: messages as Messages };
}

/** A translator for one group of messages, in the language on screen. Async only because the server's version of it was. */
export async function getTranslations(namespace: string): Promise<(key: never, values?: Record<string, string | number>) => string> {
  const translator = createTranslator({ locale: current.locale as never, messages: current.messages, namespace: namespace as never }) as unknown as (
    key: string,
    values?: Record<string, string | number>,
  ) => string;
  return translator as unknown as (key: never, values?: Record<string, string | number>) => string;
}

/** A random whole number in [0, max). */
export function randomInt(max: number): number {
  const buffer = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / max) * max;
  do {
    crypto.getRandomValues(buffer);
  } while (buffer[0]! >= limit);
  return buffer[0]! % max;
}
