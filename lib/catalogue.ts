import type { Lang } from './types';
import { t } from './i18n';
import { CATALOGUE, CATEGORIES, catalogueEntry, officeKey, routeRequest, type CatalogueEntry } from './skills';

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

export interface CatalogueGroup {
  id: string;
  titleKey: string;
  entries: CatalogueEntry[];
}

/** Entries grouped under their category headings, in the catalogue's order. Empty categories are left out. */
export function groupCatalogue(entries: CatalogueEntry[]): CatalogueGroup[] {
  return CATEGORIES.map((c) => ({ ...c, entries: entries.filter((e) => e.category === c.id) })).filter((g) => g.entries.length > 0);
}
