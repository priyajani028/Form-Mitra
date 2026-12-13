/**
 * Which things a sentence names by their words: a form's papers (papersHeard), or any list with `aliases`, such as the kinds
 * of paper in skills/papers.json (namesHeard). Used to find the paper a question is about (lib/kb.ts), the papers a person
 * says they have or lack (lib/intents/papers-said.ts), and the kinds of paper named (lib/papers.ts).
 *
 * Every form lists the words people use for each paper (`aliases` in skills/*.json). A Latin word matches a whole word, or
 * the start of one for words over three letters; Gujarati and Devanagari words, and phrases, match anywhere in the sentence.
 */
import type { Skill, SkillDoc } from './types';
import { paperKind } from './skills';

/** A sentence or a word as the matchers compare it: lower case, NFC. */
export const norm = (text: string) => text.toLowerCase().normalize('NFC');
/** One word in plain Latin letters (it matches whole words; anything else matches anywhere). */
export const isLatinWord = (a: string) => /^[a-z]+$/.test(a);

/** Each word of the sentence with where it starts. */
export function tokensAt(low: string): { tk: string; at: number }[] {
  const out: { tk: string; at: number }[] = [];
  for (const m of Array.from(low.matchAll(/[\p{L}\p{N}\p{M}']+/gu))) out.push({ tk: m[0], at: m.index ?? 0 });
  return out;
}

/** Where the word is last heard in the sentence, or -1. */
function aliasAt(low: string, toks: { tk: string; at: number }[], alias: string): number {
  const a = norm(alias);
  if (!isLatinWord(a)) return low.lastIndexOf(a);
  let at = -1;
  for (const { tk, at: i } of toks) if (tk === a || (a.length > 3 && tk.startsWith(a))) at = i;
  return at;
}

/** True when `short` is heard inside `long`: as a whole word for a Latin word ("aadhaar" in "my aadhaar"), anywhere otherwise. */
function within(long: string, short: string): boolean {
  if (long.length <= short.length) return false;
  return isLatinWord(short) ? long.split(/[^a-z]+/).includes(short) : long.includes(short);
}

/** Words that also mean "documents" in general: a paper named only by one of them is not asked about by name. */
const GENERIC = new Set(['दस्तावेज', 'દસ્તાવેજ', 'dastavej', 'document', 'documents', 'paper', 'papers']);

/** The kinds of paper listed in place of a paper (skills/papers.json), with their words. */
export const kindsOf = (d: SkillDoc) => (d.alternatives ?? []).map((id) => paperKind(id)).filter((k): k is NonNullable<typeof k> => !!k);

export interface PaperHeard {
  doc: SkillDoc;
  /** The longest of the paper's words heard. */
  alias: string;
  /** Where the paper is last mentioned in the sentence. */
  at: number;
  /** A word of its own was heard, not only one that means "documents" in general. */
  specific: boolean;
}

/**
 * The papers a sentence names, in the form's order. A paper heard only inside another paper's longer words is left out:
 * "my Aadhaar" (મારું આધાર, मेरा आधार) names the parent's photo ID, not the child's Aadhaar, when the form lists that phrase
 * for the parent's ID. So is a paper heard only inside the name of a paper listed in its place: "water bill" is the water
 * bill brought instead of the address proof, not the electricity bill ("bill"); "post office passbook" is not the bank
 * passbook; "voter ID" is not "your ID" (tests/content/papers-data.test.ts).
 */
export function papersHeard(skill: Skill, text: string): PaperHeard[] {
  return namesHeard(skill.documents, text)
    .filter(({ item, alias }) => {
      const alts = kindsOf(item);
      return !alts.length || !namesHeard(alts, text).some((k) => k.alias === alias || within(k.alias, alias));
    })
    .map(({ item, ...rest }) => ({ doc: item, ...rest }));
}

/**
 * The things a sentence names by their words (`aliases`): a form's papers, or the kinds of paper in skills/papers.json. In
 * the given order; one heard only inside another's longer words is left out ("passbook" in "post office passbook").
 */
export function namesHeard<T extends { aliases: string[] }>(items: T[], text: string): { item: T; alias: string; at: number; specific: boolean }[] {
  const low = norm(text);
  const toks = tokensAt(low);
  const heard: { item: T; alias: string; at: number; specific: boolean }[] = [];
  for (const item of items) {
    let alias = '';
    let at = -1;
    let specific = false;
    for (const a of item.aliases) {
      const i = aliasAt(low, toks, a);
      if (i < 0) continue;
      at = Math.max(at, i);
      if (norm(a).length > alias.length) alias = norm(a);
      if (!GENERIC.has(norm(a))) specific = true;
    }
    if (alias) heard.push({ item, alias, at, specific });
  }
  return heard.filter((x) => !heard.some((y) => y !== x && within(y.alias, x.alias)));
}

/** The sentence with the paper's own words taken out, so "old" in "old copy" is not read as a question about its age. */
export function withoutAliases(low: string, aliases: string[]): string {
  const words = aliases.map(norm);
  const latin = words.filter(isLatinWord);
  let out = low.replace(/[\p{L}\p{N}\p{M}']+/gu, (tk) => (latin.some((a) => tk === a || (a.length > 3 && tk.startsWith(a))) ? ' ' : tk));
  for (const a of words.filter((w) => !isLatinWord(w)).sort((x, y) => y.length - x.length)) out = out.split(a).join(' ');
  return out;
}
