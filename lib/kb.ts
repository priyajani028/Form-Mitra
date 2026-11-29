import type { Skill, SkillDoc } from './types';

/**
 * Papers: which of a form's papers a sentence names.
 *
 * Every form lists the words people use for each paper (`aliases` in skills/*.json). A Latin word matches a whole word, or
 * the start of one for words over three letters; Gujarati and Devanagari words, and phrases, match anywhere in the sentence.
 */

const norm = (text: string) => text.toLowerCase().normalize('NFC');
const isLatinWord = (a: string) => /^[a-z]+$/.test(a);

/** Each word of the sentence with where it starts. */
function tokensAt(low: string): { tk: string; at: number }[] {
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

export interface PaperHeard {
  doc: SkillDoc;
  /** The longest of the paper's words heard. */
  alias: string;
  /** Where the paper is last mentioned in the sentence. */
  at: number;
}

/**
 * The papers a sentence names, in the form's order. A paper heard only inside another paper's longer words is left out:
 * "my Aadhaar" (મારું આધાર, मेरा आधार) names the parent's photo ID, not the child's Aadhaar, when the form lists that phrase
 * for the parent's ID.
 */
export function papersHeard(skill: Skill, text: string): PaperHeard[] {
  const low = norm(text);
  const toks = tokensAt(low);
  const heard: PaperHeard[] = [];
  for (const doc of skill.documents) {
    let alias = '';
    let at = -1;
    for (const a of doc.aliases) {
      const i = aliasAt(low, toks, a);
      if (i < 0) continue;
      at = Math.max(at, i);
      if (norm(a).length > alias.length) alias = norm(a);
    }
    if (alias) heard.push({ doc, alias, at });
  }
  return heard.filter((x) => !heard.some((y) => y !== x && within(y.alias, x.alias)));
}
