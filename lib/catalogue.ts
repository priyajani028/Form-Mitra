/**
 * The catalogue: every civic-centre service the welcome screen lists (skills/index.json), whether or not a pack fills it yet.
 *
 * - The data: offices, category headings and services ('ready' means its pack in skills/ fills it).
 * - Routing: which form a spoken or typed request is about (routeRequest), and the answer to "which one?" (pickFromChoices).
 *   Plain code, no model, so it works with no key.
 * - The welcome screen: a typed search, entries grouped under their headings, and the open category kept in the browser
 *   history so the Back button closes it.
 */
import index from '../skills/index.json';
import type { FormStatus, Lang } from './types';
import { t } from './i18n';
import { SKILLS, getSkill } from './skills';

/* ---------- the catalogue data ---------- */

export type Office = 'civic_centre' | 'ward_office' | 'jan_seva_kendra' | 'seva_setu';

export interface CatalogueEntry {
  id: string;
  status: FormStatus;
  category: string;
  office: Office;
  titleKey: string;
  descriptionKey: string;
  /** Words people use for this service, per language. They route a request to it and add weight to its pack's own words. */
  triggers: Record<Lang, string[]>;
  /** Words that mean the request is something else: any of them rules this entry out ("transfer certificate" is a school paper). */
  exclude?: Record<Lang, string[]>;
  /** Words of which at least one must be heard before the triggers count ("pay" counts for property tax only next to "tax"). */
  needs?: Record<Lang, string[]>;
}

/** A heading of the welcome screen: its card shows the icon (a name from components/Catalogue.tsx), title and one line. */
export interface Category {
  id: string;
  titleKey: string;
  descriptionKey: string;
  icon: string;
}

interface CatalogueFile {
  offices: Office[];
  categories: Category[];
  services: CatalogueEntry[];
}

const CATALOGUE_FILE = index as unknown as CatalogueFile;
export const OFFICES: Office[] = CATALOGUE_FILE.offices;
export const CATEGORIES = CATALOGUE_FILE.categories;
export const CATALOGUE: CatalogueEntry[] = CATALOGUE_FILE.services;

export function catalogueEntry(id: string | null | undefined): CatalogueEntry | null {
  if (!id) return null;
  return CATALOGUE.find((e) => e.id === id) ?? null;
}

export const officeKey = (office: Office): string => `office.${office}`;

/* ---------- routing a request to a form ---------- */

const norm = (text: string) => text.normalize('NFC').toLowerCase();
const tokensOf = (low: string) => low.split(/[^\p{L}\p{N}\p{M}'-]+/u).filter(Boolean);

/** A Latin word matches a whole word (or the start of one, for words over three letters); Gujarati and Devanagari stems match anywhere. */
function mentions(low: string, toks: string[], word: string): boolean {
  const w = norm(word);
  if (/^[a-z]+$/.test(w)) return toks.some((tk) => tk === w || (w.length > 3 && tk.startsWith(w)));
  return low.includes(w);
}

/** Every word of a per-language list, Gujarati first, then Hindi, then English. */
const everyLang = (w: Record<Lang, string[]> | undefined): string[] => (w ? [...w.gu, ...w.hi, ...w.en] : []);
const allTriggers = (e: CatalogueEntry | null): string[] => everyLang(e?.triggers);

interface Scored {
  id: string;
  score: number;
  /** The words clearly say which form (a pack's own trigger pair, or the service's catalogue words). */
  strong: boolean;
}

function score(id: string, low: string, toks: string[]): Scored | null {
  const entry = catalogueEntry(id);
  if (everyLang(entry?.exclude).some((w) => mentions(low, toks, w))) return null;
  if (entry?.needs && !everyLang(entry.needs).some((w) => mentions(low, toks, w))) return null;
  const extra = allTriggers(entry).filter((w) => mentions(low, toks, w)).length;
  const sk = getSkill(id);
  if (sk && sk.status === 'ready') {
    // A ready form needs one of its own "any" words; "also" words and catalogue words make it surer.
    if (!sk.triggers.any.some((w) => mentions(low, toks, w))) return null;
    const also = sk.triggers.also.length === 0 || sk.triggers.also.some((w) => mentions(low, toks, w));
    return { id, score: 1 + (also ? 1 : 0) + extra, strong: also || extra > 0 };
  }
  if (entry && entry.status === 'planned' && extra > 0) return { id, score: 1 + extra, strong: true };
  return null;
}

/** The most forms offered at once when a request fits several equally ("which one: correction, copy or adding a name?"). */
export const MAX_FORM_CHOICES = 3;

export interface Route {
  /** The one form the request points to. */
  pick: string | null;
  /** When several forms fit equally: the two or three best, to ask which one. */
  choices: string[];
}

/**
 * Which form a request is about. One clear best match is picked. Several equal matches ("birth certificate", which could be a
 * correction, a copy or adding a name) are returned as choices so Mitra can ask.
 */
export function routeRequest(text: string): Route {
  const low = norm(text);
  const toks = tokensOf(low);
  const ids = CATALOGUE.map((e) => e.id);
  for (const s of SKILLS) if (!ids.includes(s.id)) ids.push(s.id);
  const scored = ids.map((id) => score(id, low, toks)).filter((x): x is Scored => !!x);
  const strong = scored.filter((x) => x.strong);
  if (strong.length) {
    const best = Math.max(...strong.map((x) => x.score));
    const top = strong.filter((x) => x.score === best);
    return top.length === 1 ? { pick: top[0].id, choices: [] } : { pick: null, choices: top.slice(0, MAX_FORM_CHOICES).map((x) => x.id) };
  }
  // Only a shared word such as "birth" was heard: worth asking only when it fits more than one form.
  return scored.length > 1 ? { pick: null, choices: scored.slice(0, MAX_FORM_CHOICES).map((x) => x.id) } : { pick: null, choices: [] };
}

/** Returns the id of the one ready skill the text clearly asks for, or null. */
export function matchSkill(text: string): string | null {
  const { pick } = routeRequest(text);
  return pick && getSkill(pick)?.status === 'ready' ? pick : null;
}

const ORDINALS: string[][] = [
  ['first', '1st', 'pehla', 'pahla', 'પહેલ', 'પ્રથમ', 'पहल', 'प्रथम'],
  ['second', '2nd', 'dusra', 'doosra', 'બીજ', 'दूसर'],
  ['third', '3rd', 'teesra', 'tisra', 'ત્રીજ', 'तीसर'],
];

/**
 * The answer to "which one?": a word that only one of the offered forms has ("copy", "add", "correct"), else "the second one".
 */
export function pickFromChoices(choices: string[], text: string): string | null {
  const low = norm(text);
  const toks = tokensOf(low);
  const formWords = (id: string) => {
    const sk = getSkill(id);
    return new Set([...(sk ? [...sk.triggers.any, ...sk.triggers.also] : []), ...allTriggers(catalogueEntry(id))].map(norm));
  };
  const sets = choices.map(formWords);
  const shared = new Set([...(sets[0] ?? [])].filter((w) => sets.every((st) => st.has(w))));
  const scores = sets.map((st) => [...st].filter((w) => !shared.has(w) && mentions(low, toks, w)).length);
  const best = Math.max(0, ...scores);
  if (best > 0 && scores.filter((x) => x === best).length === 1) return choices[scores.indexOf(best)];
  const digit = toks.find((tk) => /^[1-3]$/.test(tk));
  if (digit && choices[Number(digit) - 1]) return choices[Number(digit) - 1];
  for (let n = 0; n < Math.min(choices.length, ORDINALS.length); n++) if (ORDINALS[n].some((w) => mentions(low, toks, w))) return choices[n];
  return null;
}

/* ---------- searching the catalogue on the welcome screen ---------- */

const LANGS: Lang[] = ['gu', 'hi', 'en'];
const searchWords = (s: string) => norm(s).split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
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
  const words = searchWords(query);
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
export const isSearch = (query: string): boolean => searchWords(query).length > 0;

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
    const hits = searchCatalogue(query);
    return { kind: 'search', groups: groupCatalogue(hits), count: hits.length };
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
