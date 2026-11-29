import type { AckId, Lang } from '../types';
import { isAckId } from '../llm';
import { normalizeDigits, WORD_DIGITS } from '../parsers';

/**
 * Guards for the two kinds of free text a model may write (design D7, §6). Anything that fails is dropped, and the app
 * says its prepared text instead: the model's words are a nicety, never needed for the conversation to work.
 *
 * - An answer to a question may only reword prepared texts. It must cite them by key, every key must have been supplied in
 *   that request, and it must be short, in the session's script, with no web address, no number (in digits or words) the
 *   cited texts lack, no money, time, date or verdict word the cited texts lack (matched by stem, loanwords included), and
 *   mostly the cited texts' own words, with at most two content words they lack.
 * - An acknowledgement is an id from a fixed list (contract C3), said from the language files: no model text at all.
 */

export const ANSWER_MAX_WORDS = 45;
export const ANSWER_MAX_CHARS = 360;
export const ANSWER_MAX_SOURCES = 6;
/** At most this many content words of an answer may be missing from the cited texts. */
export const ANSWER_MAX_NOVEL = 2;

const SCRIPT: Record<Lang, RegExp> = {
  gu: /\p{Script=Gujarati}/u,
  hi: /\p{Script=Devanagari}/u,
  en: /\p{Script=Latin}/u,
};

/** True when most letters are in the session language's script. Digits and punctuation do not count. */
export function inScript(text: string, lang: Lang): boolean {
  let ours = 0;
  let all = 0;
  for (const ch of text) {
    if (!/\p{L}/u.test(ch)) continue;
    all++;
    if (SCRIPT[lang].test(ch)) ours++;
  }
  return all > 0 && ours * 2 > all;
}

/** A web address or a bare domain. */
const URL_LIKE = /https?:|www\.|\b[a-z0-9-]+\.(?:com|in|org|net|gov|nic|co|io|info)\b/i;
/** Markup and code characters: a spoken line never needs them. */
const MARKUP = /[<>{}[\]*#`|\\~^_=]/;
/** Control characters other than spacing. */
const hasControl = (s: string) => Array.from(s).some((ch) => {
  const c = ch.charCodeAt(0);
  return (c < 32 && ch !== '\n' && ch !== '\r' && ch !== '\t') || c === 127;
});

const words = (s: string) => s.split(/\s+/).filter(Boolean);
/** Lower-case words in any script (letters and their vowel signs), digits made ASCII. */
const tokensOf = (s: string) => normalizeDigits(s).normalize('NFC').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

/**
 * Number words, counted like digits. "one", "एक" and "એક" are left out: in Hindi and Gujarati they are also the word "a",
 * and a fee, time or count they could carry is caught by the block list below.
 */
const NUMBER_WORDS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(WORD_DIGITS).filter(([w]) => !['one', 'oh', 'एक', 'એક'].includes(w))),
  ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14', fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19',
  twenty: '20', thirty: '30', forty: '40', fifty: '50', sixty: '60', seventy: '70', eighty: '80', ninety: '90', hundred: '100', thousand: '1000', lakh: '100000', crore: '10000000',
  'दस': '10', 'ग्यारह': '11', 'बारह': '12', 'पंद्रह': '15', 'बीस': '20', 'तीस': '30', 'चालीस': '40', 'पचास': '50', 'सौ': '100', 'हजार': '1000', 'हज़ार': '1000', 'लाख': '100000', 'करोड़': '10000000',
  'દસ': '10', 'અગિયાર': '11', 'બાર': '12', 'પંદર': '15', 'વીસ': '20', 'ત્રીસ': '30', 'ચાલીસ': '40', 'પચાસ': '50', 'સો': '100', 'હજાર': '1000', 'લાખ': '100000', 'કરોડ': '10000000',
};
/** The numbers a text holds: digit groups in any script, and number words. */
const numbersIn = (s: string) => [...(normalizeDigits(s).match(/\d+/g) ?? []), ...tokensOf(s).flatMap((t) => (NUMBER_WORDS[t] ? [NUMBER_WORDS[t]] : []))];

/**
 * Stems of words about money, time taken, dates and verdicts, in the three languages, with the loanwords people use
 * ("फ्री", "ફ્રી", "money"). A model must never state a fee, a delay, a day or an eligibility verdict, so an answer may use
 * such a word only if a cited text has a word of the same stem (for example "day, month and year" in the date help).
 * A word matches a stem when it is the stem; or starts with a long stem (four letters in Latin script, three in Gujarati or
 * Devanagari; vowel signs do not count); or is a short stem plus a common ending ("fees", "ફીમાં", "पैसे", "આજે"). A stem
 * ending in "$" matches only itself ("कल", where "कला" is another word).
 */
const BLOCKED_STEMS = [
  // English: money, time and dates, verdicts and promises.
  'fee', 'free', 'charge', 'cost', 'price', 'pay', 'paid', 'money', 'cash', 'rupee', 'rs$', 'inr$', 'refund', 'discount',
  'day', 'daily', 'week', 'month', 'hour', 'minute', 'deadline', 'today', 'tomorrow', 'tonight', 'yesterday', 'soon', 'immediate', 'instant',
  'eligib', 'ineligib', 'qualif', 'approv', 'reject', 'guarante', 'entitle', 'promise',
  // Hindi.
  'फीस', 'फ़ीस', 'फ्री', 'फ़्री', 'शुल्क', 'निःशुल्क', 'निशुल्क', 'मुफ्त', 'मुफ़्त', 'रुपय', 'रुपए', 'पैस', 'दाम$', 'कीमत', 'लागत', 'खर्च', 'चार्ज', 'भुगतान',
  'दिन', 'हफ्त', 'हफ़्त', 'सप्ताह', 'महीन', 'घंट', 'मिनट', 'आज$', 'कल$', 'परसों', 'तुरंत', 'जल्द',
  'पात्र', 'योग्य', 'अयोग्य', 'लायक', 'मंजूर', 'मंज़ूर', 'स्वीकृत', 'अस्वीकार', 'खारिज', 'गारंटी', 'वादा',
  // Gujarati.
  'ફી', 'ફ્રી', 'શુલ્ક', 'નિઃશુલ્ક', 'મફત', 'રૂપિય', 'પૈસ', 'કિંમત', 'ખર્ચ', 'ચાર્જ', 'ચુકવણી',
  'દિવસ', 'અઠવાડિય', 'મહિન', 'કલાક', 'મિનિટ', 'આજ', 'કાલ', 'તરત', 'જલ્દી',
  'પાત્ર', 'લાયક', 'યોગ્ય', 'અયોગ્ય', 'મંજૂર', 'નામંજૂર', 'ગેરંટી', 'વચન',
].map((w) => (w.endsWith('$') ? { stem: w.slice(0, -1), exact: true } : { stem: w, exact: false }));
/** Endings a short stem may take: English, then Devanagari vowel signs, then Gujarati vowel signs and postpositions. */
const ENDINGS = new Set([
  's', 'es', 'ed', 'ing', 'ment', 'ments', 'able',
  'ा', 'े', 'ी', 'ो', 'ों', 'ें',
  'ા', 'ે', 'ી', 'ો', 'ું', 'ના', 'ની', 'નો', 'નું', 'નાં', 'માં', 'થી', 'ને', 'ઓ', 'ઓમાં',
]);
const letterCount = (w: string) => (w.match(/\p{L}/gu) ?? []).length;
const isLong = (stem: string) => letterCount(stem) >= (/\p{Script=Latin}/u.test(stem) ? 4 : 3);

/** The blocked stem a word belongs to, or null. */
export function blockedStem(word: string): string | null {
  for (const { stem, exact } of BLOCKED_STEMS) {
    if (word === stem) return stem;
    if (!exact && word.startsWith(stem) && (isLong(stem) || ENDINGS.has(word.slice(stem.length)))) return stem;
  }
  return null;
}

/** Common words that carry no fact; the overlap check below looks at the rest. */
const STOP = new Set([
  'the', 'and', 'for', 'you', 'your', 'yours', 'this', 'that', 'these', 'those', 'are', 'was', 'were', 'can', 'will', 'with', 'from', 'have', 'has', 'had',
  'not', 'only', 'but', 'its', "it's", 'our', 'they', 'them', 'their', 'there', 'here', 'what', 'which', 'who', 'any', 'all', 'also', 'just', 'then', 'than',
  'into', 'about', 'please', 'must', 'may', 'need', 'needs', 'should', 'would', 'could', 'yes', 'okay', 'one', 'when', 'where', 'why', 'how', 'it', 'is',
  'आप', 'आपका', 'आपकी', 'आपके', 'आपको', 'यह', 'इसे', 'इसका', 'इसकी', 'इसके', 'और', 'लेकिन', 'भी', 'सिर्फ', 'केवल', 'हैं', 'होगा', 'होगी', 'होता', 'करें', 'कृपया',
  'चाहिए', 'होना', 'होनी', 'होने', 'सकते', 'सकती',
  'તમે', 'તમારું', 'તમારા', 'તમારી', 'તમને', 'અને', 'પણ', 'ફક્ત', 'માત્ર', 'કૃપા', 'કરીને', 'હોય', 'શકો', 'કરો', 'જોઈએ', 'હોવું', 'હોવી', 'હોવા',
]);
const letters = (w: string) => (w.match(/\p{L}/gu) ?? []).length;
/** The same word, or the same stem with a different ending ("child"/"children", "દાખલો"/"દાખલામાં"). */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const short = Math.min(a.length, b.length);
  let n = 0;
  while (n < short && a[n] === b[n]) n++;
  return n >= 4 && n >= 0.75 * short;
}
/** At least this share of the answer's content words must be words of the cited texts. */
export const ANSWER_MIN_OVERLAP = 0.7;
const clean = (v: unknown): string => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : '');

/** Why an answer was dropped, for the doctor's report: a short code, never shown to people. */
export type AnswerProblem =
  | 'control' | 'empty' | 'too_long' | 'no_sources' | 'unknown_source' | 'url' | 'markup' | 'script' | 'number'
  | `blocked:${string}` | 'rupee' | 'no_content' | 'novel_words' | 'low_overlap';

/**
 * The first guard an answer fails, or null when it passes them all. `supplied` is every prepared text given to the model in
 * this request, by key (lib/adapters/sources.ts).
 */
export function answerProblem(answer: unknown, sources: unknown, supplied: Record<string, string>, lang: Lang): AnswerProblem | null {
  if (typeof answer === 'string' && hasControl(answer)) return 'control';
  const text = clean(answer);
  if (!text) return 'empty';
  if (text.length > ANSWER_MAX_CHARS || words(text).length > ANSWER_MAX_WORDS) return 'too_long';
  if (!Array.isArray(sources) || sources.length === 0 || sources.length > ANSWER_MAX_SOURCES) return 'no_sources';
  // Every cited key must be one this request supplied: a made-up or foreign key drops the whole answer.
  if (!sources.every((k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(supplied, k))) return 'unknown_source';
  const keys = Array.from(new Set(sources as string[]));
  if (URL_LIKE.test(text)) return 'url';
  if (MARKUP.test(text)) return 'markup';
  if (!inScript(text, lang)) return 'script';
  // A number, in digits or words, may appear only if a cited text has it: no invented fee, date, count or time.
  const known = new Set(keys.flatMap((k) => numbersIn(supplied[k])));
  if (numbersIn(text).some((n) => !known.has(n))) return 'number';
  const cited = keys.flatMap((k) => tokensOf(supplied[k]));
  const said = tokensOf(text);
  // No money, time, date or verdict word unless a cited text has a word of the same stem.
  const citedStems = new Set(cited.map(blockedStem).filter(Boolean));
  for (const w of said) {
    const st = blockedStem(w);
    if (st !== null && !citedStems.has(st)) return `blocked:${st}`;
  }
  if (text.includes('₹') && !keys.some((k) => supplied[k].includes('₹'))) return 'rupee';
  // Mostly the cited texts' own words: a rewording, not a new statement. At most ANSWER_MAX_NOVEL content words may be new.
  // Numbers were checked above, so digits and number words are left out here.
  const content = said.filter((w) => letters(w) >= 3 && !STOP.has(w) && !/^\d+$/.test(w) && !NUMBER_WORDS[w]);
  if (!content.length) return 'no_content';
  const novel = content.filter((w) => !cited.some((c) => sameWord(w, c))).length;
  if (novel > ANSWER_MAX_NOVEL) return 'novel_words';
  if (content.length - novel < ANSWER_MIN_OVERLAP * content.length) return 'low_overlap';
  return null;
}

/**
 * The answer and its sources, or null when any guard fails (answerProblem). `supplied` is every prepared text given to the
 * model in this request, by key (lib/adapters/sources.ts).
 */
export function guardAnswer(answer: unknown, sources: unknown, supplied: Record<string, string>, lang: Lang): { text: string; sources: string[] } | null {
  if (answerProblem(answer, sources, supplied, lang)) return null;
  return { text: clean(answer), sources: Array.from(new Set(sources as string[])) };
}

/** The acknowledgement id (contract C3), or '' for anything else: the model never writes the words. */
export function guardAck(ack: unknown): AckId | '' {
  return isAckId(ack) ? ack : '';
}
