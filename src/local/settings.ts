/** What the account kept on the server (chart look, toolbars, order-ticket defaults) is kept in this browser's localStorage. */

const PREFIX = 'stocky-replay:';

export function readSetting<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

export function writeSetting(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the setting is simply not kept.
  }
}
