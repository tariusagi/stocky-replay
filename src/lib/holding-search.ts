import { displayTicker } from './format';

/** Lower-case and without accents or marks, so "hoa" finds "Hòa Phát" and "dat" finds "Đạt". */
export function searchable(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd').trim();
}

/**
 * Whether a position is one the reader is searching for: every word typed must be in its ticker or its company name. An empty search
 * shows every position.
 */
export function matchesHolding(query: string, symbolId: string, name: string | undefined): boolean {
  const terms = searchable(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = searchable(`${displayTicker(symbolId)} ${name ?? ''}`);
  return terms.every((term) => haystack.includes(term));
}
