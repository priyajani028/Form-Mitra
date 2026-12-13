import type { Lang } from './types';
import { t } from './i18n';
import { CATALOGUE, CATEGORIES, catalogueEntry, officeKey, routeRequest, type CatalogueEntry, type Category } from './skills';

const LANGS: Lang[] = ['gu', 'hi', 'en'];
const norm = (s: string) => s.normalize('NFC').toLowerCase();
const wordsOf = (s: string) => norm(s).split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
/** A typed Latin word must start a word ("jan" finds "Jan Seva", not "yojana"); Gujarati and Devanagari match anywhere. */
const found = (hay: string, w: string) => (/^[a-z0-9]+$/.test(w) ? new RegExp(`(^|[^a-z0-9])${w}`).test(hay) : hay.includes(w));

/** What a typed search looks in for one entry: its title, description and office in all three languages, and its trigger words. */
const HAY = new Map(
  CATALOGUE.map((e) => [e.id, norm(LANGS.flatMap((l) => [t(l, e.titleKey), t(l, e.descriptionKey), t(l, officeKey(e.office)), ...e.triggers[l]]).join(' '))]),
);

/**
 * The entries a typed search finds, in catalogue order. Every typed word must appear, in any language; a whole sentence
 * ("I lost my birth certificate") falls back to the same routing as speech, then to entries sharing any longer word.
 */
export function searchCatalogue(query: string): CatalogueEntry[] {
  const words = wordsOf(query);
  if (!words.length) return CATALOGUE;
  const all = CATALOGUE.filter((e) => words.every((w) => found(HAY.get(e.id)!, w)));
  if (all.length) return all;
  const r = routeRequest(query);
  const routed = [r.pick, ...r.choices].map(catalogueEntry).filter((e): e is CatalogueEntry => !!e);
  if (routed.length) return routed;
  const long = words.filter((w) => w.length >= 3);
  return CATALOGUE.filter((e) => long.some((w) => found(HAY.get(e.id)!, w)));
}

export interface CatalogueGroup extends Category {
  entries: CatalogueEntry[];
}

/** Entries grouped under their category headings, in the catalogue's order. Empty categories are left out. */
export function groupCatalogue(entries: CatalogueEntry[]): CatalogueGroup[] {
  return CATEGORIES.map((c) => ({ ...c, entries: entries.filter((e) => e.category === c.id) })).filter((g) => g.entries.length > 0);
}

/** True when the search box holds a word to look for (spaces or punctuation alone are not a search). */
export const isSearch = (query: string): boolean => wordsOf(query).length > 0;

/**
 * What the welcome screen's catalogue shows. A typed search shows the forms it finds, across every category and whatever
 * view is open, so clearing it returns to that view. Otherwise the open category's forms, or else one card per category.
 */
export type CatalogueView =
  | { kind: 'search'; groups: CatalogueGroup[]; count: number }
  | { kind: 'category'; group: CatalogueGroup }
  | { kind: 'categories'; groups: CatalogueGroup[] };

export function catalogueView(query: string, open: string | null): CatalogueView {
  if (isSearch(query)) {
    const found = searchCatalogue(query);
    return { kind: 'search', groups: groupCatalogue(found), count: found.length };
  }
  const groups = groupCatalogue(CATALOGUE);
  const group = open ? groups.find((g) => g.id === open) : undefined;
  return group ? { kind: 'category', group } : { kind: 'categories', groups };
}

/* ---------- the open category in the browser history, so the Back button closes it instead of leaving the app ---------- */

/** The key the open category is kept under in a history entry's state (`history.state`). The address itself never changes. */
export const HISTORY_KEY = 'formMitraCategory';

/** The category a history entry's state says is open, if it names one that exists. */
export function categoryInHistory(state: unknown): string | null {
  const v = state && typeof state === 'object' ? (state as Record<string, unknown>)[HISTORY_KEY] : undefined;
  return typeof v === 'string' && CATEGORIES.some((c) => c.id === v) ? v : null;
}

/** A copy of a history entry's state with `id` as the open category (none for null). Everything else in it (the router's own keys) is kept. */
export function withCategory(state: unknown, id: string | null): Record<string, unknown> {
  const next: Record<string, unknown> = { ...(state && typeof state === 'object' ? (state as Record<string, unknown>) : {}) };
  if (id) next[HISTORY_KEY] = id;
  else delete next[HISTORY_KEY];
  return next;
}
