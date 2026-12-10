import { type ImportResult, replayRepository } from './repository';
import { buildSessionFile, parseSessionFile } from './session-file';

/** Saves the sessions (all of them when none are named) as a file the browser downloads. Returns how many it holds. */
export async function downloadSessions(ids?: readonly string[]): Promise<number> {
  const rows = await replayRepository.rows(ids);
  if (rows.length === 0) return 0;
  const blob = new Blob([buildSessionFile(rows)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `stocky-replay-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return rows.length;
}

/** Adds the sessions of a file to this browser; null when the file is not a session file. */
export async function importSessionFile(file: File): Promise<ImportResult | null> {
  // A session file is a few hundred kilobytes at most: a file far larger is not one.
  if (file.size > 100_000_000) return null;
  const parsed = parseSessionFile(await file.text());
  if (!parsed.ok) return null;
  return replayRepository.importRows(parsed.sessions, parsed.skipped);
}
