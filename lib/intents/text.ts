/*
 * How the word lists of lib/intents/ are matched against a sentence. A list's name says which of these it goes with:
 * _TOKENS with whole words (tokenize), _PHRASES with `has`, _TERMS with saysAny or wordHit, _PATTERN(S) as regular
 * expressions. Two exceptions: REPEAT, SLOW and BACK_PHRASES are whole words in a row (holdsPhrase) when they are the
 * command, and CANCEL_TERMS has a matcher of its own (keepsAsIs). Every comparison is on lower-case NFC text, so a nukta
 * or a vowel sign typed either way is the same.
 */

/** Lower case, then NFC (so a nukta written either way is the same letter). */
export function lower(text: string): string {
  return text.toLowerCase().normalize('NFC');
}

/** The words of a sentence, lower case: letters, digits, vowel signs and apostrophes; everything else splits. */
export function tokenize(text: string): string[] {
  return lower(text).split(/[^\p{L}\p{N}\p{M}']+/u).filter(Boolean);
}

/** A set of whole words, each in NFC. */
export const nfcSet = (words: string[]) => new Set(words.map((w) => w.normalize('NFC')));

/** True when one of the phrases is found anywhere in the lower-case sentence, even inside a word. */
export const has = (low: string, words: string[]) => words.some((w) => low.includes(w));

/** Latin words as whole words, Gujarati and Devanagari ones anywhere in the sentence. */
export function wordHit(low: string, toks: string[], w: { latin: string[]; indic: string[] }): boolean {
  return w.latin.some((x) => toks.includes(x)) || w.indic.some((x) => low.includes(x));
}

/** Latin words match whole words, Latin phrases whole words in a row; Gujarati and Devanagari match anywhere. */
export function saysAny(low: string, toks: string[], words: string[]): boolean {
  return words.some((w) => (/^[a-z']+$/.test(w) ? toks.includes(w) : /^[a-z' ]+$/.test(w) ? new RegExp(`(^|[^a-z])${w}($|[^a-z])`).test(low) : low.includes(w)));
}

/** A Gujarati or Hindi phrase found at the start of a word, so "રદ" (cancel) is heard in "રદ કરો" but not inside "સરદાર". */
export const startsAWord = (low: string, p: string): boolean => {
  for (let i = low.indexOf(p); i >= 0; i = low.indexOf(p, i + 1)) if (i === 0 || !/[\p{L}\p{M}]/u.test(low[i - 1])) return true;
  return false;
};

/** Each phrase as its words, for holdsPhrase. */
export const phraseToks = (list: string[]): string[][] => list.map((p) => tokenize(p));

/** True when the words hold one of the phrases as whole, consecutive words. */
export function holdsPhrase(toks: string[], phrases: string[][]): boolean {
  return phrases.some((p) => {
    for (let i = 0; i + p.length <= toks.length; i++) if (p.every((w, j) => toks[i + j] === w)) return true;
    return false;
  });
}

/** The sentence without these words: Latin ones as whole words or phrases, Gujarati and Devanagari ones anywhere. */
export function withoutWords(text: string, words: string[]): string {
  let low = lower(text);
  for (const w of [...words].map((x) => lower(x)).sort((a, b) => b.length - a.length)) {
    low = /^[a-z' -]+$/.test(w) ? low.replace(new RegExp(`(^|[^a-z])${w.replace(/[-]/g, '\\-')}(?=$|[^a-z])`, 'g'), '$1 ') : low.split(w).join(' ');
  }
  return low;
}

/** The sentence with the given words taken out, so a kind's own words ("ration card") do not also name a form's paper. */
export const without = (text: string, words: string[]): string => words.reduce((t, w) => t.split(w).join(' '), lower(text));
