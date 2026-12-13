import birth from '../skills/birth-cert-name-correction.json';
import income from '../skills/income-certificate.json';
import birthCopy from '../skills/birth-certificate-copy.json';
import addName from '../skills/birth-cert-add-name.json';
import propertyTransfer from '../skills/property-name-transfer.json';
import marriage from '../skills/marriage-registration.json';
import deathCopy from '../skills/death-certificate-copy.json';
import nonAvailability from '../skills/non-availability-certificate.json';
import taxPayment from '../skills/property-tax-payment.json';
import waterConnection from '../skills/water-drainage-connection.json';
import shopRegistration from '../skills/shop-establishment-registration.json';
import oldAgePension from '../skills/welfare-schemes.json';
import index from '../skills/index.json';
import papers from '../skills/papers.json';
import type { Lang, PaperKind, Skill } from './types';

export const SKILLS: Skill[] = [
  birth as unknown as Skill,
  income as unknown as Skill,
  birthCopy as unknown as Skill,
  addName as unknown as Skill,
  propertyTransfer as unknown as Skill,
  marriage as unknown as Skill,
  deathCopy as unknown as Skill,
  nonAvailability as unknown as Skill,
  taxPayment as unknown as Skill,
  waterConnection as unknown as Skill,
  shopRegistration as unknown as Skill,
  oldAgePension as unknown as Skill,
];
export const READY_SKILLS: Skill[] = SKILLS.filter((s) => s.status === 'ready');

export function getSkill(id: string | null): Skill | null {
  if (!id) return null;
  return SKILLS.find((s) => s.id === id) ?? null;
}

/** Every kind of paper a form may take in place of one of its own (skills/papers.json), shared by all forms. */
export const PAPER_KINDS: PaperKind[] = (papers as unknown as { kinds: PaperKind[] }).kinds;

export function paperKind(id: string | null | undefined): PaperKind | null {
  if (!id) return null;
  return PAPER_KINDS.find((k) => k.id === id) ?? null;
}

/* ---------- the catalogue: every civic-centre service on the welcome screen; 'ready' = its pack in skills/ fills it ---------- */

export type Office = 'civic_centre' | 'ward_office' | 'jan_seva_kendra' | 'seva_setu';

export interface CatalogueEntry {
  id: string;
  status: 'ready' | 'planned';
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

const CAT = index as unknown as CatalogueFile;
export const OFFICES: Office[] = CAT.offices;
export const CATEGORIES = CAT.categories;
export const CATALOGUE: CatalogueEntry[] = CAT.services;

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

const words = (w: Record<Lang, string[]> | undefined): string[] => (w ? [...w.gu, ...w.hi, ...w.en] : []);
const allTriggers = (e: CatalogueEntry | null): string[] => words(e?.triggers);

interface Scored {
  id: string;
  score: number;
  /** The words clearly say which form (a pack's own trigger pair, or the service's catalogue words). */
  strong: boolean;
}

function score(id: string, low: string, toks: string[]): Scored | null {
  const entry = catalogueEntry(id);
  if (words(entry?.exclude).some((w) => mentions(low, toks, w))) return null;
  if (entry?.needs && !words(entry.needs).some((w) => mentions(low, toks, w))) return null;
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
 * correction, a copy or adding a name) are returned as choices so Mitra can ask. Plain code, no model, so it works with no key.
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
  const wordsOf = (id: string) => {
    const sk = getSkill(id);
    return new Set([...(sk ? [...sk.triggers.any, ...sk.triggers.also] : []), ...allTriggers(catalogueEntry(id))].map(norm));
  };
  const sets = choices.map(wordsOf);
  const shared = new Set([...(sets[0] ?? [])].filter((w) => sets.every((st) => st.has(w))));
  const scores = sets.map((st) => [...st].filter((w) => !shared.has(w) && mentions(low, toks, w)).length);
  const best = Math.max(0, ...scores);
  if (best > 0 && scores.filter((x) => x === best).length === 1) return choices[scores.indexOf(best)];
  const digit = toks.find((tk) => /^[1-3]$/.test(tk));
  if (digit && choices[Number(digit) - 1]) return choices[Number(digit) - 1];
  for (let n = 0; n < Math.min(choices.length, ORDINALS.length); n++) if (ORDINALS[n].some((w) => mentions(low, toks, w))) return choices[n];
  return null;
}
