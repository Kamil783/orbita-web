/**
 * The topbar search: every page keeps its own term and decides what it means.
 * These two helpers are the shared part — one way of normalising the term and
 * one way of matching it, so "вкусвилл" finds «ВкусВилл» on every page.
 */

/** A term ready for matching: trimmed and lowercased; '' means "no search". */
export function normalizeSearch(term: string): string {
  return term.trim().toLowerCase();
}

/**
 * True when any field contains the term. Pass the term already normalised —
 * computing it once per list, not once per row, is the whole point.
 */
export function matchesSearch(term: string, ...fields: (string | null | undefined)[]): boolean {
  if (!term) return true;
  return fields.some(field => !!field && field.toLowerCase().includes(term));
}
