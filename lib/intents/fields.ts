import type { FieldType, Lang, Skill } from '../types';
import { t } from '../i18n';
import { CHANGE_HELPER_TOKENS, CHANGE_VERB_TOKENS, mentionsNamePart } from '../corrections';
import { lower, tokenize, has, startsAWord } from './text';
import { YES_TOKENS, SOFT_YES_TOKENS, NEGATION_TOKENS, NO_TOKENS, TURNED_BY_NO_TOKENS, TURNER_TOKENS, YES_NO_FILLER_TOKENS, WRONG_TOKENS, VALUE_WRONG_TOKENS, plainYesNo } from './yesno';

/*
 * The details of a form, as a sentence names them, and asking to change one: matchField finds the field from the words
 * for its kind ("name", "date") and the words of its label and aliases in the pack; changeCue and asksChange hear a
 * change asked for; keepsAsIs hears one called off; stripChangeWords leaves the new value.
 *
 * Field words are compared as whole words after stemWord (lower case, no "'s", no Gujarati ending). The change verbs
 * "badal", "badli", "sudhar" and their helpers come from lib/corrections.ts, which uses the same two lists.
 */

/** Asking to change something: Gujarati and Hindi stems match inside a word ("બદલો", "बदलना"), Latin words whole. */
export const CHANGE_PHRASES = ['बदल', 'सुधार', 'બદલ', 'સુધાર'];
export const CHANGE_TOKENS = ['change', 'edit', 'fix', 'correct', 'update', 'modify', 'badlo', 'badliye', 'badalna', 'badalni', 'badlna', 'sudharo', 'sudharna', 'badlavu', 'badalvu', 'sudharvu'];
/** Words after which "correct" is a verb ("correct the name", "correct it"); "the correct name is X" is a value, not a change. */
const CORRECT_OBJECT_TOKENS = new Set(['the', 'my', 'it', 'this', 'that', 'his', 'her', 'its', 'their', 'our', 'a']);

/** "Make it", "write": a change only together with words that name a detail ("उपनाम शाह करो", "અટક શાહ કરો", "make the surname Shah"). */
const SET_TOKENS = ['make', 'put', 'write', 'karo', 'kardo', 'kijiye', 'likho', 'lakho'];
const SET_PHRASES = ['kar do', 'करो', 'कर दो', 'कीजिए', 'करें', 'लिखो', 'लिखिए', 'કરો', 'કરી દો', 'કરજો', 'લખો'];

/** An explicit request to change: "change", "edit", "correct the ...", "બદલો", "सुधारना है". Not "the correct name is ...". */
export function asksChange(low: string, toks: string[]): boolean {
  if (has(low, CHANGE_PHRASES)) return true;
  return toks.some((tk, k) => (CHANGE_TOKENS.includes(tk) && (tk !== 'correct' || CORRECT_OBJECT_TOKENS.has(toks[k + 1] ?? ''))) || (CHANGE_VERB_TOKENS.has(tk) && CHANGE_HELPER_TOKENS.has(toks[k + 1] ?? '')));
}

/**
 * True when the sentence asks to change something or says a value is wrong: "change ...", "બદલો", "बदलना है", "correct the
 * name", "... is wrong", "galat hai", "ખોટું છે", "सही नहीं है". With `named`, also "make it ..." / "... करो" / "... કરો",
 * which ask for a change only when they come with words that name a detail.
 */
export function changeCue(text: string, named = false): boolean {
  const low = lower(text);
  const toks = tokenize(text);
  if (asksChange(low, toks) || toks.some((tk) => VALUE_WRONG_TOKENS.has(tk))) return true;
  // "सही नहीं है", "સાચું નથી", "not correct": a yes word turned by a no word.
  if (toks.some((tk) => TURNED_BY_NO_TOKENS.has(tk)) && toks.some((tk) => TURNER_TOKENS.has(tk))) return true;
  return named && (has(low, SET_PHRASES) || toks.some((tk) => SET_TOKENS.includes(tk)));
}

/** Words for a number, in every language: the regno and digits fields share them. */
const NUMBER_TOKENS = ['number', 'numbar', 'nambar', 'नंबर', 'संख्या', 'क्रमांक', 'નંબર', 'સંખ્યા', 'ક્રમાંક'];
/**
 * Words for a kind of field, in every language: "change the name", "the date is wrong", "the number". Matched as whole words
 * (Gujarati endings such as "નામમાં" dropped), so "surname" is not "name" and "No." is not a number.
 */
const TYPE_TOKENS: Record<FieldType, string[]> = {
  person_name: ['name', 'naam', 'spelling', 'नाम', 'स्पेलिंग', 'નામ', 'સ્પેલિંગ'],
  date: ['date', 'dob', 'tarikh', 'tareekh', 'taarikh', 'तारीख', 'तिथि', 'તારીખ'],
  regno: NUMBER_TOKENS,
  digits: NUMBER_TOKENS,
  amount: ['income', 'amount', 'salary', 'aavak', 'kamai', 'aamdani', 'आय', 'रकम', 'पगार', 'कमाई', 'आमदनी', 'આવક', 'રકમ', 'પગાર'],
  text: ['purpose', 'reason', 'उद्देश्य', 'कारण', 'હેતુ', 'કારણ'],
};

/** Label words that never tell one field from another: little words, and adjectives a value can have ("new", "correct"). */
const LABEL_STOP_TOKENS = new Set([
  'of', 'the', 'on', 'or', 'now', 'a', 'an', 'and', 'to', 'in', 'for', 'my', 'is', 'at', 'by', 'no', 'new', 'correct', 'right', 'current',
  'का', 'की', 'के', 'पर', 'या', 'अभी', 'और', 'में', 'से', 'नए', 'नया', 'नई', 'सही', 'कर',
  'ની', 'નું', 'ના', 'નો', 'ને', 'પર', 'અથવા', 'હાલ', 'અને', 'નવા', 'નવો', 'નવી', 'સાચું', 'સાચુ', 'સાચી',
]);
/**
 * Gujarati endings glued to a word ("નામમાં" = in the name). The first that fits is cut, so a longer ending comes before
 * the shorter one it holds ("માંથી" before "માં"). GU_ENDINGS in lib/corrections.ts is a sibling without "નાં".
 */
const GU_ENDS = ['માંથી', 'માં', 'નું', 'નાં', 'ના', 'ની', 'નો', 'ને', 'થી'];

/** A word as compared with field words: lower case, no "'s", and no Gujarati ending glued on ("માલિકનું" = "માલિક"). */
function stemWord(tok: string): string {
  let w = lower(tok).replace(/(?:'s|s')$/u, '');
  if (/\p{Script=Gujarati}/u.test(w)) {
    const end = GU_ENDS.find((e) => w.endsWith(e) && w.length > e.length + 1);
    if (end) w = w.slice(0, -end.length);
  }
  return w;
}
/** The same word said a little differently: "owners" = "owner", "बैनामे" = "बैनामा", "बच्चे" = "बच्चा". */
function core(w: string): string {
  return /^[a-z]+$/.test(w) ? w.replace(/s$/, '') : w.replace(/\p{M}+$/u, '');
}
const sameWord = (a: string, b: string): boolean => a === b || (core(a).length >= 3 && core(a) === core(b));

interface FieldWords {
  /** Distinct words of the field's label in the three languages, without type words and little words. */
  label: string[];
  /** The pack's own words for the field ("buyer", "ખરીદનાર"), each as a run of words. */
  aliases: string[][];
}
/** fieldWordsOf's result for each form, by its id: each field's words, and in how many fields each word is found. */
const WORDS_CACHE = new Map<string, { byField: Map<string, FieldWords>; df: Map<string, number> }>();
/** TYPE_TOKENS as stemWord leaves them, to drop from the label words. */
const STEMMED_TYPE_TOKENS = new Set(Object.values(TYPE_TOKENS).flat().map(stemWord));

/** Each field's words, from its label in Gujarati, Hindi and English and its aliases in the pack. Built once per form. */
function fieldWordsOf(skill: Skill): { byField: Map<string, FieldWords>; df: Map<string, number> } {
  const hit = WORDS_CACHE.get(skill.id);
  if (hit) return hit;
  const byField = new Map<string, FieldWords>();
  const df = new Map<string, number>();
  for (const f of skill.fields) {
    const label = new Set<string>();
    for (const l of ['gu', 'hi', 'en'] as Lang[]) for (const tk of tokenize(t(l, f.labelKey))) {
      const w = stemWord(tk);
      if (w.length > 1 && !LABEL_STOP_TOKENS.has(w) && !STEMMED_TYPE_TOKENS.has(w)) label.add(w);
    }
    for (const w of Array.from(label)) df.set(w, (df.get(w) ?? 0) + 1);
    const aliases = (f.aliases ?? []).map((a) => tokenize(a).map(stemWord)).filter((a) => a.length);
    byField.set(f.id, { label: Array.from(label), aliases });
  }
  const out = { byField, df };
  WORDS_CACHE.set(skill.id, out);
  return out;
}

/** Which field a sentence names, and how. */
export interface FieldMatch {
  /** The one field the words point at, when one stands out. */
  id?: string;
  /** The fields that fit equally well ("the surname" with a seller and a buyer), or the one that fits. */
  candidates: string[];
  /** The words of the sentence that named the field (its label or the pack's words for it), to drop before reading a new value. */
  used: string[];
  /** Only the kind of field was named ("the name", "the date"), not its label. */
  byType: boolean;
}

/**
 * The field a sentence names: "change the buyer's name", "the registration number is wrong", "પિતાનું નામ", "बैनामे की
 * तारीख". The words for a kind of field ("name", "date", "number", or a part of a name such as "surname") narrow it to those
 * fields; then the words of each field's label, in all three languages, and the pack's own words for it ("aliases") pick one.
 * A label word only one field has counts more than a shared one. No form-specific code: everything comes from the pack.
 */
export function matchField(skill: Skill | null | undefined, text: string): FieldMatch {
  const none: FieldMatch = { candidates: [], used: [], byType: false };
  if (!skill || !text.trim()) return none;
  const raw = tokenize(text);
  const stems = raw.map(stemWord);
  const types = new Set<string>();
  for (const [type, words] of Object.entries(TYPE_TOKENS)) if (stems.some((x) => words.some((w) => sameWord(x, stemWord(w))))) types.add(type);
  if (mentionsNamePart(text)) types.add('person_name');
  const typed = skill.fields.filter((f) => types.has(f.type));
  const pool = typed.length ? typed : skill.fields;
  const { byField, df } = fieldWordsOf(skill);
  let best = 0;
  let top: { id: string; used: Set<number> }[] = [];
  for (const f of pool) {
    const words = byField.get(f.id);
    if (!words) continue;
    let score = 0;
    const used = new Set<number>();
    stems.forEach((x, k) => {
      const w = words.label.find((l) => sameWord(x, l));
      if (!w) return;
      score += (df.get(w) ?? 1) === 1 ? 3 : 1;
      used.add(k);
    });
    for (const a of words.aliases) {
      for (let k = 0; k + a.length <= stems.length; k++) {
        if (!a.every((w, j) => sameWord(stems[k + j], w))) continue;
        score += 2 + 2 * a.length;
        for (let j = 0; j < a.length; j++) used.add(k + j);
        break;
      }
    }
    if (score > best) {
      best = score;
      top = [{ id: f.id, used }];
    } else if (score > 0 && score === best) top.push({ id: f.id, used });
  }
  if (best > 0) {
    const used = Array.from(new Set(top.flatMap((x) => Array.from(x.used)))).sort((a, b) => a - b).map((k) => raw[k]);
    return { ...(top.length === 1 ? { id: top[0].id } : {}), candidates: top.map((x) => x.id), used, byType: false };
  }
  if (!typed.length) return none;
  return { ...(typed.length === 1 ? { id: typed[0].id } : {}), candidates: typed.map((f) => f.id), used: [], byType: true };
}

/**
 * "Leave it", "never mind", "no change", "રહેવા દો", "जैसा था वैसा रखो": a change asked for is called off, with nothing changed.
 * Matched by keepsAsIs, not saysAny: Latin ones as whole words or phrases, Gujarati and Devanagari ones at a word's start.
 */
const CANCEL_TERMS = [
  'leave it', 'leave that', 'let it be', 'never mind', 'nevermind', 'cancel', 'no change', "don't change", 'dont change', 'do not change', 'as it was',
  'as before', 'keep the old', 'keep it as it is', 'keep it as it was', 'keep it same', 'keep the same', 'nothing to change', 'nothing',
  'rehne do', 'rahne do', 'rehene do', 'jaisa tha', 'pehle jaisa', 'pahle jaisa', 'mat badlo', 'mat badliye', 'nahi badalna', 'nahin badalna', 'kuch nahi',
  'rehva do', 'rahva do', 'reva do', 'jem hatu', 'pehla jevu', 'pahela jevu', 'nathi badalvu', 'kai nahi', 'kain nahi', 'kashu nahi',
  'रहने दो', 'रहने दीजिए', 'रहने दें', 'जैसा था', 'पहले जैसा', 'मत बदलो', 'मत बदलिए', 'नहीं बदलना', 'बदलना नहीं', 'कुछ नहीं', 'रद्द',
  'રહેવા દો', 'રેવા દો', 'જેમ હતું', 'જેમ હતુ', 'પહેલાં જેવું', 'પહેલા જેવું', 'નથી બદલવું', 'ન બદલો', 'બદલવું નથી', 'બદલવાનું નથી', 'કંઈ નહીં', 'કશું નહીં', 'કંઈ નથી', 'રદ',
];
/** "Keep it", "it's fine", "same", "ચાલશે", "ठीक है": in answer to the question of a detail being changed, it stays as it was. */
const KEEP_TOKENS = new Set(['keep', 'same', 'fine', 'ok', 'okay', 'theek', 'thik', 'sahi', 'barabar', 'barobar', 'chalega', 'chalse', 'wahi', 'vahi', 'सही', 'ठीक', 'चलेगा', 'वही', 'ચાલશે', 'બરાબર', 'બરોબર', 'ઠીક', 'એજ']);
/** Words that may stand with a keep word: "keep it", "the old one is fine", "એ જ રાખો", "वही रखो". */
const KEEP_FILLER_TOKENS = new Set(['it', 'that', 'one', 'old', 'the', 'as', 'is', 'was', 'just', 'please', 'only', 'rakho', 'rakh', 'हो', 'है', 'ही', 'रखो', 'એ', 'જ', 'છે', 'રાખો']);

/**
 * True when the person calls off a change: "leave it", "never mind", "no change", "રહેવા દો", "रहने दो". At the question of the
 * detail being changed (`atQuestion`), also "keep it", "it's fine", "same", or a plain yes: none of these is a new value.
 */
export function keepsAsIs(text: string, atQuestion = false): boolean {
  const low = lower(text).replace(/[’‘]/g, "'");
  const toks = tokenize(low);
  if (!toks.length) return false;
  if (toks.length <= 6 && CANCEL_TERMS.some((p) => (/^[a-z' ]+$/.test(p) ? new RegExp(`(?:^|[^a-z'])${p}(?:$|[^a-z'])`).test(low) : startsAWord(low, p)))) return true;
  if (!atQuestion || toks.length > 5) return false;
  if (toks.some((tk) => KEEP_TOKENS.has(tk)) && toks.every((tk) => KEEP_TOKENS.has(tk) || KEEP_FILLER_TOKENS.has(tk) || YES_NO_FILLER_TOKENS.has(tk) || YES_TOKENS.has(tk) || SOFT_YES_TOKENS.has(tk))) return true;
  return plainYesNo(text) && !toks.some((tk) => NO_TOKENS.has(tk) || NEGATION_TOKENS.has(tk) || TURNER_TOKENS.has(tk) || WRONG_TOKENS.includes(tk));
}

/** The words of a change request that are never part of the new value: "change", "the", "to", "बदलो", "કરો", "is wrong". */
const EDIT_TOKENS = new Set([
  'change', 'changes', 'changed', 'edit', 'fix', 'correct', 'update', 'modify', 'make', 'replace', 'set', 'put', 'write', 'to', 'into', 'it', 'as', 'should', 'be',
  'is', 'the', 'a', 'an', 'please', 'wrong', 'incorrect', 'not', 'no', 'can', 'could', 'i', 'want', 'would', 'like', 'need', 'my', 'you', 'do', 'with',
  'instead', 'of', 'mistake', 'from', 'actually', 'now', 'new', 'that', 'this', 'one', 'part', 'spelling',
  'badlo', 'badalna', 'badalni', 'sudharo', 'karo', 'kar', 'kardo', 'dijiye', 'kijiye', 'hai', 'galat', 'galt', 'khotu', 'che', 'chhe', 'nathi', 'nahi',
  'ko', 'me', 'mein', 'mane', 'mare', 'mujhe', 'likho', 'lakho',
  'बदलो', 'बदल', 'बदलना', 'बदलनी', 'बदलें', 'बदलिए', 'सुधारो', 'सुधार', 'सुधारना', 'करो', 'कर', 'दो', 'दीजिए', 'करें', 'कीजिए', 'है', 'गलत', 'ग़लत', 'नहीं',
  'मुझे', 'मेरा', 'को', 'में', 'सही', 'होना', 'चाहिए', 'करना', 'लिखो', 'लिखिए', 'नया', 'नई',
  'બદલો', 'બદલ', 'બદલવું', 'બદલવી', 'બદલવો', 'બદલી', 'સુધારો', 'સુધાર', 'સુધારવું', 'કરો', 'કરી', 'દો', 'કરજો', 'છે', 'ખોટું', 'ખોટુ', 'ખોટી', 'ખોટો', 'નથી',
  'ના', 'નહીં', 'મારે', 'મારું', 'ને', 'માં', 'સાચું', 'હોવું', 'જોઈએ', 'કરવું', 'કરવી', 'કરવો', 'લખો', 'નવું', 'નવી', 'નવો',
]);

/**
 * A change request without the words that ask for the change or name the detail, leaving the new value: "change the
 * purpose to school admission" -> "school admission"; "change the buyer's name to Ramesh Shah" (with "buyer's" in `drop`) ->
 * "Ramesh Shah". Type words ("name", "date", "number") go too. Digits and slashes stay as they are.
 */
export function stripChangeWords(text: string, drop: string[] = []): string {
  const gone = new Set(drop.map((w) => lower(w)));
  const typeWords = new Set(Object.values(TYPE_TOKENS).flat());
  const words = text.split(/\s+/);
  const low = words.map((w) => lower(w).replace(/[’‘]/g, "'").replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}']+$/gu, ''));
  return words
    .filter((_w, k) => {
      const tk = low[k];
      if (!tk) return false;
      // "naam badal do": "badal" and its helper are the verb here, not a name.
      if (CHANGE_VERB_TOKENS.has(tk) && CHANGE_HELPER_TOKENS.has(low[k + 1] ?? '')) return false;
      if (CHANGE_HELPER_TOKENS.has(tk) && CHANGE_VERB_TOKENS.has(low[k - 1] ?? '')) return false;
      const bare = tk.replace(/'s$/, '');
      return !gone.has(tk) && !gone.has(bare) && !EDIT_TOKENS.has(tk) && !typeWords.has(tk) && !typeWords.has(stemWord(tk));
    })
    .join(' ')
    .replace(/[,;:]+$/, '')
    .trim();
}
