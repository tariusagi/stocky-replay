import type messages from '../messages/en.json';
import type { Locale } from './i18n/locales';

// Types every translation key and locale against the English messages, so a
// missing or misspelt key is a compile error rather than a blank label.
declare module 'next-intl' {
  interface AppConfig {
    Locale: Locale;
    Messages: typeof messages;
  }
}
