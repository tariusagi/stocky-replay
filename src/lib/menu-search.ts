import { searchable } from './holding-search';

/**
 * Whether a menu's name matches what is typed in its search box: every word typed must be in the name, in any order, without case or
 * accents. Only names are matched: a menu's descriptions are not searched, so a word that is only in a description finds nothing.
 * An empty search matches everything.
 */
export function matchesName(query: string, name: string): boolean {
  const terms = searchable(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = searchable(name);
  return terms.every((term) => haystack.includes(term));
}

/**
 * Whether a listing matches the search when any of its names does: an indicator is found by its full name ("Relative Strength Index")
 * or by its short one ("RSI"). Each name is matched on its own, so the words of one search need not be in the same name.
 */
export function matchesAnyName(query: string, names: readonly string[]): boolean {
  return names.some((name) => matchesName(query, name));
}
