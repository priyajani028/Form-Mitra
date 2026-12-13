/**
 * Spoken corrections at a read-back: "no, Rudra with two As", "the surname is Shah", "no, the 16th".
 * Pure functions with no state: the engine decides what to do with the result, and the person still says yes to it.
 * Works offline in Gujarati, Hindi, English and mixes; a model is never needed.
 */
import type { NameSpot } from './types';
import { detectScript, gujaratiToDevanagari, spellLetters, toGujarati, toLatin, type Script } from './speller';
import { monthFromToken, normalizeDigits, parseDate, parseName } from './parsers';
import { wordsToDigits } from './numwords';

/** A name, or one word of it, in the three forms the app keeps: as said (any script), English capitals, Gujarati. */
export interface NameValue {
  value: string;
  latin: string;
  local: string;
}

export type NameCorrection =
  /** The name changed. `changed` holds the new words, to spell back to the person. */
  | { kind: 'changed'; name: NameValue; changed: NameValue[] }
  /** The person pointed at one part ("the surname", "Patel", a tap) without saying the new spelling. */
  | { kind: 'point'; spot: NameSpot }
  /** `nothing`: the sentence says nothing about the name at all ("next", "go ahead"): no part, no letter, no word of it. */
  | { kind: 'unclear'; nothing?: boolean };

export interface CorrectOpts {
  /** The part the person was just asked to say again. */
  focus?: NameSpot;
  /** Only explicit fixes ("with two As", "surname is Shah"): used when the same sentence also said yes. */
  strict?: boolean;
  /** "Which part is wrong?" was just asked, so a bare "second" or "last" answers it. */
  choosing?: boolean;
}

/** "R-U-D-R-A": the letters of a Latin word, for speaking and showing. */
export function spellWord(latinWord: string): string {
  return spellLetters(latinWord).join('-');
}

const split = (s: string): string[] => s.trim().split(/\s+/).filter(Boolean);

function caseLike(word: string, like: string | undefined): string {
  const w = word.toLowerCase();
  if (like && like === like.toLowerCase()) return w;
  if (like && like.length > 1 && like === like.toUpperCase()) return w.toUpperCase();
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/** A word in the value's own script, so the read-back stays in the language the name was said in. */
function inScript(latin: string, local: string, script: Script, like?: string): string {
  if (script === 'gu') return local;
  if (script === 'hi') return gujaratiToDevanagari(local);
  return caseLike(latin, like);
}

/** The words of a pending name, with the three spellings lined up word by word. */
export function nameWords(cur: NameValue): NameValue[] {
  const value = split(cur.value);
  const latin = split(cur.latin || toLatin(cur.value));
  const local = split(cur.local || toGujarati(cur.value));
  if (value.length === latin.length && latin.length === local.length) return value.map((v, i) => ({ value: v, latin: latin[i], local: local[i] }));
  // Typed by hand so the boxes do not line up word for word: follow the English spelling.
  const script = detectScript(cur.value);
  return latin.map((l) => {
    const lo = toGujarati(l);
    return { value: inScript(l, lo, script, value[0]), latin: l, local: lo };
  });
}

function join(words: NameValue[]): NameValue {
  return { value: words.map((w) => w.value).join(' '), latin: words.map((w) => w.latin).join(' '), local: words.map((w) => w.local).join(' ') };
}

/** A new word from what the person said, in the script of the name it goes into. */
function wordFromSaid(raw: string, script: Script, old?: NameValue): NameValue {
  const sc = detectScript(raw);
  let latin = toLatin(raw);
  const local = toGujarati(raw);
  if (sc === 'gu' || sc === 'hi') {
    // "રુદ્રા" for "રુદ્ર": the speller writes both as RUDRA, but the person clearly made the last vowel long (or short).
    if (old && latin === old.latin && local === `${old.local}ા` && old.latin.endsWith('A')) latin = `${old.latin}A`;
    else if (old && latin === old.latin && old.local === `${local}ા` && old.latin.endsWith('AA')) latin = old.latin.slice(0, -1);
  }
  const value = sc === script ? (sc === 'latin' ? caseLike(raw, old?.value) : raw) : inScript(latin, local, script, old?.value);
  return { value, latin, local };
}

function wordFromLatin(latin: string, script: Script, old?: NameValue): NameValue {
  const local = toGujarati(latin);
  return { value: inScript(latin, local, script, old?.value), latin, local };
}

/* ------------------------------ understanding the sentence ------------------------------ */

/**
 * Counts of a letter ("two As", "double T"). Sibling number tables: WORD_DIGITS and MULTIPLIERS in lib/parsers.ts,
 * lib/numwords.ts, COUNT_TOKENS and PAPER_COUNT_TOKENS in lib/intents/papers-said.ts.
 */
const COUNTS: Record<string, number> = {
  one: 1, single: 1, '1': 1, 'એક': 1, 'एक': 1,
  two: 2, double: 2, '2': 2, 'બે': 2, 'दो': 2, 'ડબલ': 2, 'डबल': 2, dabal: 2, dabbal: 2,
  three: 3, triple: 3, '3': 3, 'ત્રણ': 3, 'तीन': 3,
};
/** Hinglish and Gujlish counts that are also everyday English words ("do a", "be a"): only before a capital letter. */
const SOFT_COUNTS: Record<string, number> = { ek: 1, do: 2, be: 2, teen: 3, tran: 3 };
const MORE = new Set(['more', 'aur', 'vadhu', 'vadhare', 'વધુ', 'વધારે', 'और', 'ज्यादा', 'ज़्यादा']);
const EXTRA = new Set(['extra', 'another', 'add', 'એક્સ્ટ્રા', 'વધારાનો', 'एक्स्ट्रा', 'जोड़ो', 'जोड़', 'ઉમેરો']);
const REMOVE = new Set(['remove', 'without', 'drop', 'delete', 'hatao', 'hata', 'nikalo', 'nikal', 'kadho', 'kadhi', 'bina', 'vagar', 'हटाओ', 'हटा', 'निकालो', 'निकाल', 'बिना', 'કાઢો', 'કાઢી', 'વગર']);
const ARTICLES = new Set(['a', 'an', 'the', 'one', 'ek', 'એક', 'एक']);
/** "H के बिना", "H ની વગર": the little word between a letter and "without". Never read as a letter (के is also K). */
const LINKS = new Set(['के', 'की', 'का', 'ke', 'ki', 'ka', 'ની', 'ના', 'નું', 'ni', 'nu']);
const TWICE: string[][] = [['twice'], ['do', 'baar'], ['do', 'bar'], ['दो', 'बार'], ['બે', 'વાર'], ['be', 'var'], ['be', 'vaar']];
/** English negation points forward ("not two"); Gujarati and Hindi negation follows what it negates ("બે નહીં"). */
const NEG_EN = new Set(['no', 'not', 'never', "don't", 'dont']);
const NEG_IN = new Set(['nahi', 'nahin', 'nai', 'na', 'nathi', 'नहीं', 'नही', 'ना', 'ના', 'નહીં', 'નહિ', 'નથી']);

const LETTER_NAMES: Record<string, string> = {
  ay: 'A', bee: 'B', cee: 'C', see: 'C', dee: 'D', ee: 'E', ef: 'F', eff: 'F', gee: 'G', jee: 'G', aitch: 'H', ech: 'H', eye: 'I', jay: 'J', kay: 'K',
  el: 'L', ell: 'L', em: 'M', en: 'N', oh: 'O', pee: 'P', cue: 'Q', ar: 'R', ess: 'S', tee: 'T', vee: 'V', ex: 'X', wai: 'Y', zed: 'Z', zee: 'Z',
  'ए': 'A', 'बी': 'B', 'सी': 'C', 'डी': 'D', 'ई': 'E', 'एफ': 'F', 'जी': 'G', 'एच': 'H', 'आई': 'I', 'जे': 'J', 'के': 'K', 'एल': 'L', 'एम': 'M',
  'एन': 'N', 'ओ': 'O', 'पी': 'P', 'क्यू': 'Q', 'आर': 'R', 'एस': 'S', 'टी': 'T', 'यू': 'U', 'वी': 'V', 'डब्ल्यू': 'W', 'एक्स': 'X', 'वाई': 'Y', 'जेड': 'Z', 'ज़ेड': 'Z',
  'એ': 'A', 'બી': 'B', 'સી': 'C', 'ડી': 'D', 'ઈ': 'E', 'એફ': 'F', 'જી': 'G', 'એચ': 'H', 'આઈ': 'I', 'જે': 'J', 'કે': 'K', 'એલ': 'L', 'એમ': 'M',
  'એન': 'N', 'ઓ': 'O', 'પી': 'P', 'ક્યૂ': 'Q', 'ક્યુ': 'Q', 'આર': 'R', 'એસ': 'S', 'ટી': 'T', 'યુ': 'U', 'યૂ': 'U', 'વી': 'V', 'ડબલ્યુ': 'W', 'એક્સ': 'X', 'વાય': 'Y', 'ઝેડ': 'Z',
};

/** The letter a word stands for when it follows a count: "A", "As", "A's", "tee", "ए", "એ". */
function letterOf(tok: string): string | null {
  const low = tok.toLowerCase();
  if (/^[a-z]$/.test(low)) return low.toUpperCase();
  const plural = low.match(/^([a-z])'?s$/);
  if (plural) return plural[1].toUpperCase();
  if (LETTER_NAMES[low]) return LETTER_NAMES[low];
  const base = low.replace(/'?s$/, '');
  return base !== low && LETTER_NAMES[base] ? LETTER_NAMES[base] : null;
}

/** A letter written as a capital, "A", "As" or "A's": how speech recognition writes a spoken letter. */
const capitalLetter = (tok: string): boolean => /^[A-Z](?:'?s)?$/.test(tok);

type Phrase = { kind: 'first' | 'middle' | 'last' | 'second' | 'third' | 'final'; seq: string[] };
const PHRASES: Phrase[] = (
  [
    ['last', ['surname'], ['surnames'], ['sirname'], ['sur', 'name'], ['last', 'name'], ['family', 'name'], ['atak'], ['upnam'], ['sarnem'], ['અટક'], ['ઉપનામ'], ['છેલ્લું', 'નામ'], ['અંતિમ', 'નામ'], ['उपनाम'], ['सरनेम'], ['अंतिम', 'नाम'], ['आखिरी', 'नाम'], ['आख़िरी', 'नाम'], ['akhri', 'naam'], ['aakhri', 'naam'], ['chhellu', 'naam']],
    ['first', ['first', 'name'], ['given', 'name'], ['pehla', 'naam'], ['pahla', 'naam'], ['પહેલું', 'નામ'], ['पहला', 'नाम'], ['first'], ['pehla'], ['pahla'], ['પહેલું'], ['પહેલો'], ['પહેલી'], ['पहला'], ['पहली'], ['पहले']],
    ['middle', ["father's", 'name'], ['fathers', 'name'], ['father', 'name'], ['middle', 'name'], ['papa', 'ka', 'naam'], ['pita', 'ka', 'naam'], ['pitanu', 'naam'], ['pappanu', 'naam'], ['પિતાનું', 'નામ'], ['પપ્પાનું', 'નામ'], ['વચ્ચેનું', 'નામ'], ['पिता', 'का', 'नाम'], ['पापा', 'का', 'नाम'], ['बीच', 'का', 'नाम'], ['बीच', 'वाला'], ['बीच', 'वाली'], ['बीच', 'वाले'], ['बीच', 'का'], ['beech', 'wala'], ['bich', 'wala'], ['beech', 'ka'], ['વચ્ચે', 'વાળું'], ['vachhe', 'valu'], ['father'], ['middle'], ['વચ્ચેનું'], ['વચ્ચેનો'], ['વચ્ચેની'], ['vachchenu']],
    ['second', ['second'], ['dusra'], ['doosra'], ['biju'], ['bijo'], ['બીજું'], ['બીજો'], ['બીજી'], ['दूसरा'], ['दूसरी'], ['दूसरे']],
    ['third', ['third'], ['teesra'], ['tisra'], ['triju'], ['trijo'], ['ત્રીજું'], ['ત્રીજો'], ['ત્રીજી'], ['तीसरा'], ['तीसरी'], ['तीसरे']],
    ['final', ['last'], ['akhri'], ['aakhri'], ['chhellu'], ['છેલ્લું'], ['છેલ્લો'], ['છેલ્લી'], ['आखिरी'], ['आख़िरी'], ['अंतिम']],
  ] as [Phrase['kind'], ...string[][]][]
)
  .flatMap(([kind, ...seqs]) => seqs.map((seq) => ({ kind, seq })))
  .sort((a, b) => b.seq.length - a.seq.length);

/** Words that carry no name: on top of the name parser's own filler list. */
const FILLERS = new Set([
  'with', 'wrong', 'galat', 'should', 'be', 'will', 'to', 'in', 'at', 'and', 'but', 'only', 'just', 'instead', 'of', 'letter', 'letters', 'spelt',
  'end', 'start', 'beginning', 'there', 'here', 'was', 'are', 'am', 'have', 'has', 'had', 'want', 'need', 'one', 'two', 'three', 'more', 'extra',
  'another', 'add', 'double', 'single', 'yes', 'yeah', 'ok', 'okay', 'haan', 'han', 'ha', 'haa', 'fine', 'then', 'so', 'also', 'make', 'change',
  'fix', 'replace', 'written', 'writes', 'mein', 'me', 'ma', 'maa', 'ni', 'ne', 'se', 'jagah', 'jagya', 'jagyae', 'hona', 'chahiye', 'joie', 'joiye',
  'hovu', 'hoy', 'aur', 'pan', 'lekin', 'par', 'magar', 'parantu', 'however', 'though', 'પરંતુ', 'मगर', 'परंतु', 'bas', 'sirf', 'fakt', 'wala', 'wali', 'valu', 'nahi', 'nahin', 'nai', 'na', 'nathi', 'twice', 'baar', 'bar', 'var', 'vaar',
  'માં', 'ની', 'નું', 'ને', 'નો', 'થી', 'જગ્યાએ', 'જગ્યા', 'હોવું', 'જોઈએ', 'હોય', 'પણ', 'અને', 'ફક્ત', 'બસ', 'વાળું', 'વાળો', 'વાળી', 'અક્ષર', 'સ્પેલિંગ',
  'હા', 'હાં', 'બરાબર', 'વાર', 'નથી',
  'में', 'की', 'का', 'के', 'से', 'जगह', 'होना', 'चाहिए', 'हो', 'और', 'लेकिन', 'पर', 'सिर्फ', 'सिर्फ़', 'बस', 'वाला', 'वाली', 'अक्षर', 'स्पेलिंग', 'हाँ',
  'हां', 'ठीक', 'करो', 'करें', 'कर', 'बार',
  // "wrong", "missing"
  'missing', 'incorrect', 'mistake', 'galti', 'left', 'out', 'forgot', 'khotu', 'khoti', 'khoto', 'ખોટી', 'ખોટો', 'ખોટું', 'ભૂલ', 'ખૂટે', 'રહી', 'ગયું', 'ગઈ',
  'गलत', 'ग़लत', 'गलती', 'छूट', 'छूटा', 'गया', 'गई',
  // chatter: "arre", "umm", "woh ... likho"
  'arre', 'arey', 'umm', 'um', 'uh', 'hmm', 'achha', 'acha', 'accha', 'ji', 'woh', 'wo', 'yeh', 'ye', 'likho', 'likh', 'lakho', 'lakh', 'karo', 'kar', 'kardo',
  'theek', 'thik', 'sahi', 'mat', 'very', 'bit', 'part', 'thing', 'word', 'actually', 'basically', 'sir', 'madam', "that's", 'thats',
  // "change it", "badlo", "સુધારો", "बदलो"
  'edit', 'correction', 'badlo', 'sudharo', 'sudharvo', 'બદલો', 'બદલ', 'બદલી', 'સુધારો', 'સુધાર', 'સુધારી', 'बदलो', 'बदल', 'बदलें', 'बदलिए', 'सुधारो', 'सुधार', 'सुधारें', 'सुधारिए',
  // "पिता का नाम बदलना है", "અટક બદલવી છે", "surname update karna hai": asking for the change, never a new word
  'update', 'modify', 'badalna', 'badalni', 'badalvu', 'badalvi', 'karna', 'karni', 'karvu', 'karvi', 'बदलना', 'बदलनी', 'बदलवाना', 'बदलवानी', 'सुधारना', 'सुधारनी', 'करना', 'करनी',
  'બદલવું', 'બદલવુ', 'બદલવી', 'બદલવો', 'બદલવાનું', 'સુધારવું', 'સુધારવી', 'સુધારવો', 'કરવું', 'કરવી', 'કરવો', 'दीजिए', 'कीजिए',
  'અરે', 'હં', 'લખો', 'લખજો', 'કરો', 'अरे', 'हम्म', 'वो', 'यह', 'ये', 'लिखिए', 'लिखना',
  // everyday replies and instructions, never a name: "go ahead", "next", "one second", "chalo aage"
  'go', 'ahead', 'next', 'continue', 'proceed', 'done', 'wait', 'second', 'seconds', 'minute', 'moment', 'sorry', 'what', 'hello', 'hi', 'hey',
  'thanks', 'thank', 'you', 'stop', 'again', 'repeat', 'listen', 'sure', 'alright', 'all', 'good', 'great', 'nice', 'perfect', 'yup', 'yep',
  'nope', 'move', 'on', 'skip', 'later', 'now', 'cool', 'got', 'understood', 'hold', 'hang', 'can', 'could', 'would', 'did', 'does', 'do', 'how',
  'why', 'who', 'where', 'when', 'tell', 'speak', 'hear', 'heard', 'help', 'we', 'us', 'they', 'he', 'she', 'him', 'them', 'these', 'those',
  'were', 'been', 'or', 'if', 'than', 'for', 'from', 'by', 'about', 'up', 'down', 'off', 'over', 'too', 'really', 'maybe', 'perhaps', 'way',
  'first', 'last', 'third', 'father', 'middle', 'name', 'names',
  'chalo', 'chal', 'aage', 'badho', 'badhiye', 'ruko', 'rukiye', 'ruk', 'thoda', 'thodi', 'der', 'haanji', 'hanji', 'kya', 'kaun', 'kyun', 'kab',
  'kaise', 'bolo', 'boliye', 'suno', 'phir', 'fir', 'dobara', 'aagal', 'jao', 'raho', 'jovo', 'juo', 'shu', 'su', 'kem', 'hatu', 'barobar', 'barabar',
  'bilkul', 'sachu', 'saachu', 'chalega', 'chalse',
  'ચાલો', 'ચાલ', 'આગળ', 'રાહ', 'જુઓ', 'થોભો', 'મિનિટ', 'સેકન્ડ', 'બરોબર', 'હો', 'શું', 'કેમ', 'ફરી', 'બોલો', 'સાંભળો', 'ઠીક', 'સરસ', 'હાજી', 'જી',
  'પછી', 'હવે', 'ચાલશે',
  'चलो', 'चलिए', 'आगे', 'बढ़ो', 'बढ़िए', 'रुको', 'रुकिए', 'मिनट', 'सेकंड', 'ज़रा', 'जरा', 'थोड़ा', 'क्या', 'क्यों', 'बोलो', 'बोलिए', 'सुनो', 'फिर',
  'दोबारा', 'अच्छा', 'बढ़िया', 'हाँजी', 'जी', 'अब', 'बाद', 'चलेगा',
]);

/** "But" words end a clause: in "theek hai par surname galat hai" only "surname galat hai" is about the surname. */
const BUT = new Set(['but', 'however', 'though', 'par', 'lekin', 'magar', 'pan', 'parantu', 'પણ', 'પરંતુ', 'લેકિન', 'लेकिन', 'पर', 'मगर', 'परंतु']);
/** Words that say a part is right: "surname sahi hai", "અટક બરાબર છે". */
const RIGHT = new Set(['sahi', 'theek', 'thik', 'correct', 'right', 'fine', 'barabar', 'barobar', 'okay', 'ok', 'सही', 'ठीक', 'ઠીક', 'સાચું', 'સાચુ', 'સાચી', 'બરાબર', 'બરોબર']);

const isFiller = (tok: string): boolean => FILLERS.has(tok.toLowerCase()) || PART_NOUNS.has(tok.toLowerCase()) || parseName(tok) === null;

/**
 * Gujarati endings glued to a word ("રુદ્રમાં" = in Rudra), dropped when looking for the word meant. GU_ENDS in
 * lib/intents/fields.ts is a sibling that also drops "નાં".
 */
const GU_ENDINGS = ['માંથી', 'માં', 'નું', 'ના', 'ની', 'નો', 'ને', 'થી'];

type Role = 'word' | 'used';
/** A word of the correction: as said, lower case, and whether it still may be part of the name or is already used. */
interface Tok {
  raw: string;
  low: string;
  role: Role;
}

/** A word that may be part of the name, and where it stands among the tokens. */
interface Cand {
  raw: string;
  idx: number;
}

/** The words of a correction, with letters spelled out in one piece ("R-U-D-R-A") joined. */
function correctionTokens(text: string): Tok[] {
  return normalizeDigits(text.normalize('NFC').replace(/[’‘]/g, "'"))
    .split(/[\s,;:!?।|/()"“”]+/u)
    .map((p) => p.replace(/^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, ''))
    .filter(Boolean)
    .map((raw) => {
      // "R-U-D-R-A-A" or "R.U.D.R.A.A": letters spelled out in one piece.
      const spelled = /^[A-Za-z](?:[-.][A-Za-z])+$/.test(raw) ? raw.replace(/[-.]/g, '').toUpperCase() : raw;
      return { raw: spelled, low: spelled.toLowerCase(), role: 'word' as Role };
    });
}

/**
 * "Badal" and "Sudhar" are names too: they mean "change" only before a helper verb ("surname badal do Shah", "naam badal
 * do"). Whole words; lib/intents/fields.ts uses the same two lists.
 */
export const CHANGE_VERB_TOKENS = new Set(['badal', 'badli', 'sudhar']);
export const CHANGE_HELPER_TOKENS = new Set(['do', 'de', 'dena', 'dijiye', 'dijie', 'karo', 'kar', 'kardo', 'kariye', 'nakho', 'nakhjo', 'nakhvu', 'devu', 'dejo']);
function asVerbs(toks: Tok[]): Tok[] {
  toks.forEach((t, k) => {
    if (CHANGE_VERB_TOKENS.has(t.low) && CHANGE_HELPER_TOKENS.has(toks[k + 1]?.low ?? '')) t.role = 'used';
  });
  return toks;
}

/** Letters said one at a time ("R U D R A A", "આર યુ ડી આર એ એ") become one word. */
function joinSpelledLetters(toks: Tok[]): Tok[] {
  const out: Tok[] = [];
  for (let i = 0; i < toks.length; ) {
    const single = (t: Tok) => t.role === 'word' && /^[A-Za-z]$/.test(t.raw);
    const named = (t: Tok) => t.role === 'word' && !!LETTER_NAMES[t.low] && !/^[a-z]+$/.test(t.low);
    let j = i;
    while (j < toks.length && single(toks[j])) j++;
    if (j - i >= 2) {
      out.push({ raw: toks.slice(i, j).map((t) => t.raw.toUpperCase()).join(''), low: '', role: 'word' });
      i = j;
      continue;
    }
    j = i;
    while (j < toks.length && named(toks[j])) j++;
    if (j - i >= 3) {
      const w = toks.slice(i, j).map((t) => LETTER_NAMES[t.low]).join('');
      out.push({ raw: w, low: w.toLowerCase(), role: 'word' });
      i = j;
      continue;
    }
    out.push(toks[i]);
    i += 1;
  }
  return out;
}

interface LetterFix {
  letter: string;
  set?: number;
  delta?: number;
  /** Token positions, for negation checks. */
  from: number;
  to: number;
}

const countAt = (toks: Tok[], i: number, next?: Tok): number | null => {
  const t = toks[i];
  if (!t || t.role !== 'word') return null;
  if (COUNTS[t.low] !== undefined) return COUNTS[t.low];
  if (SOFT_COUNTS[t.low] !== undefined && next && capitalLetter(next.raw)) return SOFT_COUNTS[t.low];
  return null;
};

/** "with two As", "double A", "one T not two", "do A", "બે A", "दो ए", "extra A", "one more A", "remove the H". */
function findLetterFixes(toks: Tok[]): LetterFix[] {
  const fixes: LetterFix[] = [];
  const letterAt = (i: number): string | null => (toks[i] && toks[i].role === 'word' ? letterOf(toks[i].raw) : null);
  const used = new Set<number>();
  const take = (f: LetterFix) => {
    for (let k = f.from; k <= f.to; k++) used.add(k);
    fixes.push(f);
  };
  for (let i = 0; i < toks.length; i++) {
    if (used.has(i) || toks[i].role !== 'word') continue;
    const low = toks[i].low;
    // "one more A", "ek aur A", "એક વધુ A"
    if (COUNTS[low] === 1 || SOFT_COUNTS[low] === 1) {
      if (toks[i + 1] && MORE.has(toks[i + 1].low)) {
        const l = letterAt(i + 2);
        if (l) {
          take({ letter: l, delta: 1, from: i, to: i + 2 });
          continue;
        }
      }
    }
    // "extra A", "another T", "add an A"
    if (EXTRA.has(low)) {
      const skip = toks[i + 1] && ARTICLES.has(toks[i + 1].low) && letterAt(i + 2) ? 1 : 0;
      const l = letterAt(i + 1 + skip);
      if (l) {
        take({ letter: l, delta: 1, from: i, to: i + 1 + skip });
        continue;
      }
    }
    // "remove the H", "without H", "H hatao", "H વગર", "H के बिना"
    if (REMOVE.has(low)) {
      const skip = toks[i + 1] && ARTICLES.has(toks[i + 1].low) && letterAt(i + 2) ? 1 : 0;
      const after = letterAt(i + 1 + skip);
      if (after) {
        take({ letter: after, delta: -1, from: i, to: i + 1 + skip });
        continue;
      }
      const back = toks[i - 1] && LINKS.has(toks[i - 1].low) ? 2 : 1;
      const before = used.has(i - back) ? null : letterAt(i - back);
      if (before) take({ letter: before, delta: -1, from: i - back, to: i });
      continue;
    }
    // "A twice", "A do baar", "A બે વાર"
    const l0 = letterAt(i);
    if (l0 && (capitalLetter(toks[i].raw) || /^\P{Script=Latin}+$/u.test(toks[i].raw))) {
      const tw = TWICE.find((seq) => seq.every((w, k) => toks[i + 1 + k]?.low === w));
      if (tw) {
        take({ letter: l0, set: 2, from: i, to: i + tw.length });
        continue;
      }
    }
    // "two As", "double A", "do A", "બે A", "दो ए"
    const n = countAt(toks, i, toks[i + 1]);
    if (n !== null) {
      const l = letterAt(i + 1);
      if (l) take({ letter: l, set: n, from: i, to: i + 1 });
    }
  }
  if (fixes.length < 2) return fixes;
  // "one T, not two Ts" or "दो T नहीं, एक T": drop the one that was negated.
  const negated = (f: LetterFix) => NEG_EN.has(toks[f.from - 1]?.low ?? '') || NEG_IN.has(toks[f.to + 1]?.low ?? '');
  const kept = fixes.filter((f) => !negated(f));
  return kept.length ? kept : fixes.slice(-1);
}

/** Runs of one letter inside a word: RUDRA has one run of A, at 4. */
function runsOf(word: string, letter: string): { start: number; len: number }[] {
  const runs: { start: number; len: number }[] = [];
  for (let i = 0; i < word.length; ) {
    if (word[i] !== letter) {
      i++;
      continue;
    }
    let j = i;
    while (word[j] === letter) j++;
    runs.push({ start: i, len: j - i });
    i = j;
  }
  return runs;
}

/** Applies one letter fix to a Latin word, or null when it does not fit (the letter is not there, or nothing would change). */
function applyLetterFix(word: string, f: LetterFix): string | null {
  const runs = runsOf(word, f.letter);
  if (!runs.length) return null;
  const pickLonger = (c: typeof runs) => (c.length === 1 ? c[0] : c.find((r) => r.start === 0) ?? c[c.length - 1]);
  let run: { start: number; len: number } | undefined;
  let len = 0;
  if (f.set !== undefined) {
    const shorter = runs.filter((r) => r.len < f.set!);
    const longer = runs.filter((r) => r.len > f.set!);
    if (f.set > 1 && shorter.length && !runs.some((r) => r.len === f.set)) run = pickLonger(shorter);
    else if (longer.length) run = longer[0];
    len = f.set;
  } else if (f.delta === 1) {
    run = pickLonger(runs);
    len = run.len + 1;
  } else {
    run = runs.find((r) => r.len >= 2) ?? (runs.length === 1 ? runs[0] : undefined);
    len = run ? run.len - 1 : 0;
  }
  if (!run || len < 0 || len > 3) return null;
  const out = word.slice(0, run.start) + f.letter.repeat(len) + word.slice(run.start + run.len);
  return out && out !== word ? out : null;
}

/* ------------------------------ matching words ------------------------------ */

function levenshtein(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** How far a heard word is from a word of the name, or null when it is not the same word misspelled. */
function distance(a: string, b: string): number | null {
  if (!a || !b) return null;
  if (a === b) return 0;
  const d = levenshtein(a, b);
  const len = Math.max(a.length, b.length);
  if (a[0] === b[0] && d <= Math.max(1, Math.floor(len / 3))) return d;
  if (d <= 1 && len >= 4) return d;
  if (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a))) return d;
  return null;
}

interface Match {
  idx: number;
  d: number;
  exact: boolean;
}

/** Which word of the name a heard word means: the same word, or the same word spelled a little differently. */
function matchWord(raw: string, words: NameValue[], after = -1): Match | null {
  const sc = detectScript(raw);
  const indic = sc === 'gu' || sc === 'hi';
  const local0 = indic ? toGujarati(raw) : '';
  const forms = indic ? [local0, ...GU_ENDINGS.filter((e) => local0.endsWith(e) && local0.length > e.length + 1).map((e) => local0.slice(0, -e.length))] : [raw];
  let best: Match | null = null;
  let tie = false;
  for (let idx = after + 1; idx < words.length; idx++) {
    const w = words[idx];
    for (const f of forms) {
      const exact = indic ? f === w.local : toLatin(f) === w.latin;
      const d = exact ? 0 : distance(toLatin(f), w.latin);
      if (d === null) continue;
      const m = { idx, d: exact ? -1 : d, exact };
      if (!best || m.d < best.d) {
        best = m;
        tie = false;
      } else if (m.d === best.d && m.idx !== best.idx) tie = true;
    }
  }
  if (!best || (tie && !best.exact)) return null;
  return { ...best, d: Math.max(0, best.d) };
}

/** Words that make an ordinal point at a part: "second word", "the last one", "दूसरा वाला", "બીજો શબ્દ". */
const PART_NOUNS = new Set(['one', 'word', 'part', 'name', 'naam', 'wala', 'wali', 'valu', 'vaalu', 'વાળું', 'વાળો', 'વાળી', 'वाला', 'वाली', 'वाले', 'શબ્દ', 'शब्द', 'ભાગ', 'भाग', 'hissa', 'हिस्सा', 'નામ', 'नाम']);
/** "The one in the middle" in a single word: always a part, never just an ordinal. */
const MIDDLE_ONE = new Set(['વચ્ચેનું', 'વચ્ચેનો', 'વચ્ચેની', 'vachchenu']);
/** "One second", "just a second": time, not the second word. */
const TIME_BEFORE = new Set(['one', 'a', 'ek', 'just', 'wait', '1']);

/**
 * The part a sentence names. A part word ("surname", "first name") always counts; a bare ordinal ("second", "last") only with
 * "the" before it or a part noun after it, or as the answer to "which part is wrong?".
 */
function findPhrase(toks: Tok[], choosing = false): { kind: Phrase['kind']; from: number; to: number } | null {
  for (const p of PHRASES) {
    for (let i = 0; i + p.seq.length <= toks.length; i++) {
      if (!p.seq.every((w, k) => toks[i + k].role === 'word' && toks[i + k].low === w)) continue;
      const ordinal = p.seq.length === 1 && p.kind !== 'last' && !MIDDLE_ONE.has(p.seq[0]);
      const prev = toks[i - 1]?.low ?? '';
      const next = toks[i + 1]?.low ?? '';
      if (ordinal && p.seq[0] === 'second' && TIME_BEFORE.has(prev)) continue;
      if (ordinal && !choosing && prev !== 'the' && !PART_NOUNS.has(next)) continue;
      return { kind: p.kind, from: i, to: i + p.seq.length - 1 };
    }
  }
  return null;
}

function spotFor(kind: Phrase['kind'], n: number): NameSpot | null {
  if (kind === 'first') return { at: 0 };
  if (kind === 'second') return n > 1 ? { at: 1 } : null;
  if (kind === 'third') return n > 2 ? { at: 2 } : null;
  if (kind === 'final') return { at: n - 1 };
  if (kind === 'last') return n > 1 ? { at: n - 1 } : { at: 1, insert: true, part: 'last' };
  return n > 2 ? { at: 1 } : { at: 1, insert: true, part: 'middle' };
}

function same(a: NameValue[], b: NameValue[]): boolean {
  return a.length === b.length && a.every((w, i) => w.latin === b[i].latin && w.local === b[i].local);
}

/* ------------------------------ the correction ------------------------------ */

/**
 * Applies a spoken correction to a pending name. Returns the corrected name and the words that changed,
 * the part the person pointed at, or "unclear" when it cannot tell (the engine then asks which part is wrong).
 */
export function correctName(cur: NameValue, text: string, opts: CorrectOpts = {}): NameCorrection {
  const r = applyCorrection(cur, text, opts);
  return r.kind === 'unclear' && !aboutName(cur, text) ? { kind: 'unclear', nothing: true } : r;
}

/**
 * True when the sentence names a part of a name: "surname", "first name", "father's name", "અટક", "उपनाम", "सरनेम". A bare
 * ordinal counts only as it would in a correction ("the second one"). Used to tell that "change the surname" is about a name.
 */
export function mentionsNamePart(text: string): boolean {
  return findPhrase(joinSpelledLetters(correctionTokens(text))) !== null;
}

/** "The whole name", "both", "all of it", "આખું", "પૂરું નામ", "पूरा", "दोनों": every word is wrong, not one part. */
const WHOLE = new Set([
  'whole', 'entire', 'full', 'complete', 'both', 'all', 'everything', 'poora', 'pura', 'poore', 'pure', 'sara', 'saara', 'sab', 'dono', 'donon', 'aakhu', 'akhu', 'aakhun', 'banne', 'badhu',
  'આખું', 'આખુ', 'પૂરું', 'પૂરુ', 'પુરું', 'બંને', 'બન્ને', 'બધું', 'બધુ', 'સંપૂર્ણ',
  'पूरा', 'पूरे', 'पूरी', 'सारा', 'सारे', 'दोनों', 'दोनो', 'सब', 'संपूर्ण',
]);

/**
 * True when the answer to "which part is wrong?" is all of it ("the whole name", "both", "આખું નામ", "पूरा नाम गलत है"):
 * a whole-word and nothing that could be a new spelling. The engine then asks for the whole name again.
 */
export function meansWholeName(text: string): boolean {
  const toks = correctionTokens(text);
  return toks.some((t) => WHOLE.has(t.low)) && toks.every((t) => WHOLE.has(t.low) || isFiller(t.raw));
}

/** Whether a sentence says anything about the name: a part of it, a letter count, or a word close to one of its words. */
function aboutName(cur: NameValue, text: string): boolean {
  const words = nameWords(cur);
  const toks = joinSpelledLetters(correctionTokens(text));
  if (findPhrase(toks) || findLetterFixes(toks).length) return true;
  return toks.some((t) => !isFiller(t.raw) && matchWord(t.raw, words) !== null);
}

/** The pending name and what the correction is read against: its words, their script, and the part just asked for. */
interface Pending {
  words: NameValue[];
  script: Script;
  focus?: NameSpot;
}

/** The words of the name that may be a new spelling: not used up by a part, a letter fix or a verb, and not filler. */
const candidates = (toks: Tok[]): Cand[] => toks.flatMap((t, idx) => (t.role === 'word' && !isFiller(t.raw) ? [{ raw: t.raw, idx }] : []));

/** The corrected name, or unclear when nothing changed or it grew past six words. */
function changedTo(words: NameValue[], next: NameValue[]): NameCorrection {
  if (same(next, words) || next.length > 6) return { kind: 'unclear' };
  const changed = next.filter((w) => !words.some((o) => o.latin === w.latin && o.local === w.local));
  return { kind: 'changed', name: join(next), changed: changed.length ? changed : next };
}

/** The words with the one at `spot` replaced by `add`, or `add` put in there. */
const replaceAt = (words: NameValue[], spot: NameSpot, add: NameValue[]): NameValue[] =>
  spot.insert ? [...words.slice(0, spot.at), ...add, ...words.slice(spot.at)] : [...words.slice(0, spot.at), ...add, ...words.slice(spot.at + 1)];

const inClause = (c: Cand, clause: { from: number; to: number }): boolean => c.idx >= clause.from && c.idx <= clause.to;

/** The part a correction names, and the clause around it that speaks of it. */
interface PartNamed {
  phrase: { kind: Phrase['kind']; from: number; to: number } | null;
  /** The part of the name meant, or null when none (or it was said to be right). */
  spot: NameSpot | null;
  clause: { from: number; to: number };
}

/**
 * Step 1: which part the sentence names ("surname", "first name", "the second one"). Only its own clause, up to a "but",
 * speaks about it. A part said to be right ("Rudraa magar surname sahi hai") is not the one being corrected. Marks the
 * part's words (and a clause that says it is right) as used.
 */
function partNamed(toks: Tok[], words: NameValue[], choosing?: boolean): PartNamed {
  const phrase = findPhrase(toks, choosing);
  if (phrase) for (let k = phrase.from; k <= phrase.to; k++) toks[k].role = 'used';
  let spot = phrase ? spotFor(phrase.kind, words.length) : null;
  const clause = { from: phrase?.from ?? 0, to: phrase?.to ?? toks.length - 1 };
  while (phrase && clause.from > 0 && !BUT.has(toks[clause.from - 1].low)) clause.from--;
  while (phrase && clause.to < toks.length - 1 && !BUT.has(toks[clause.to + 1].low)) clause.to++;
  if (spot) {
    const old = spot.insert ? undefined : words[spot.at];
    const saysRight = toks.slice(clause.from, clause.to + 1).some((t) => RIGHT.has(t.low));
    const newValue = candidates(toks).some((c) => inClause(c, clause) && !(old && matchWord(c.raw, [old])?.exact));
    if (saysRight && !newValue) {
      for (let k = clause.from; k <= clause.to; k++) toks[k].role = 'used';
      spot = null;
    }
  }
  return { phrase, spot, clause };
}

/**
 * Step 2: letter fixes ("with two As", "one T not two"), applied to the word asked for, the part named, the word said, or
 * else the first name or the only word the fix fits. Null when the sentence holds none; unclear when one does not fit.
 */
function letterFixesApplied(toks: Tok[], pending: Pending, spot: NameSpot | null): NameCorrection | null {
  const { words, script, focus } = pending;
  const fixes = findLetterFixes(toks);
  if (!fixes.length) return null;
  for (const f of fixes) for (let k = f.from; k <= f.to; k++) if (toks[k]) toks[k].role = 'used';
  const named = candidates(toks)
    .map((c) => matchWord(c.raw, words))
    .find((m): m is Match => !!m);
  const next = words.map((w) => ({ ...w }));
  for (const f of fixes) {
    const target = focus && !focus.insert ? focus.at : spot && !spot.insert ? spot.at : named ? named.idx : -1;
    let idx = target;
    if (idx < 0) {
      // Not said which word: the first name (the one spelled aloud) if the fix fits it, else the only word it fits.
      const fits = next.map((w, i) => (applyLetterFix(w.latin, f) ? i : -1)).filter((i) => i >= 0);
      idx = fits.includes(0) ? 0 : fits.length === 1 ? fits[0] : -1;
    }
    const fixed = idx >= 0 ? applyLetterFix(next[idx].latin, f) : null;
    if (!fixed) return { kind: 'unclear' };
    next[idx] = wordFromLatin(fixed, script, next[idx]);
  }
  return changedTo(words, next);
}

/**
 * Step 3: a named part, with or without its new spelling: "surname is Shah", "Shah is the surname", "the surname is
 * wrong". The words right after the part (else right before it, in its clause) are the new spelling; none points at it.
 * Null when no part is named.
 */
function partRespelled(toks: Tok[], pending: Pending, part: PartNamed, strict?: boolean): NameCorrection | null {
  const { words, script } = pending;
  const { phrase, spot, clause } = part;
  if (!spot || !phrase) return null;
  const old = spot.insert ? undefined : words[spot.at];
  const all = candidates(toks).filter((c) => inClause(c, clause));
  const after = firstRun(all.filter((c) => c.idx > phrase.to));
  const said = after.length ? after : lastRun(all.filter((c) => c.idx < phrase.from));
  const values = said.filter((c) => !old || matchWord(c.raw, [old])?.exact !== true);
  if (!values.length) return said.length && strict ? { kind: 'unclear' } : { kind: 'point', spot };
  if (values.length > 3) return { kind: 'unclear' };
  return changedTo(words, replaceAt(words, spot, values.map((c, k) => wordFromSaid(c.raw, script, k === 0 ? old : undefined))));
}

/** The correction, read in steps from the most explicit sign (a part named, a letter fixed) to the least. */
function applyCorrection(cur: NameValue, text: string, opts: CorrectOpts): NameCorrection {
  const words = nameWords(cur);
  const n = words.length;
  if (!n) return { kind: 'unclear' };
  const script = detectScript(cur.value);
  const toks = asVerbs(joinSpelledLetters(correctionTokens(text)));
  const focus = opts.focus && (opts.focus.insert || words[opts.focus.at]) ? opts.focus : undefined;
  const pending: Pending = { words, script, focus };
  const done = (next: NameValue[]): NameCorrection => changedTo(words, next);
  const cands = (): Cand[] => candidates(toks);

  // 1. Which part the sentence names: "surname", "first name", "the second one".
  const part = partNamed(toks, words, opts.choosing);
  // 2. Letter fixes: "with two As", "one T not two".
  const fixed = letterFixesApplied(toks, pending, part.spot);
  if (fixed) return fixed;
  // 3. A named part, with or without the new spelling: "surname is Shah", "Shah is the surname", "the surname is wrong".
  const respelled = partRespelled(toks, pending, part, opts.strict);
  if (respelled) return respelled;

  // Only the words that are clearly a respelling of a word of the name ("arre woh Rudraa likho" changes Rudra).
  const respell = (said: Cand[]): NameCorrection => {
    const next = words.map((w) => ({ ...w }));
    for (const c of said) {
      const m = matchWord(c.raw, words);
      if (m && !m.exact) next[m.idx] = wordFromSaid(c.raw, script, words[m.idx]);
    }
    return done(next);
  };
  // With a yes in the same sentence, only a clear respelling counts: "yes, the correct spelling is Rudraa".
  if (opts.strict) return respell(cands());

  const said = cands();
  if (!said.length) return { kind: 'unclear' };

  // 4. The part just asked for: whatever is said replaces it.
  if (focus && said.length === 1) {
    const old = focus.insert ? undefined : words[focus.at];
    return done(replaceAt(words, focus, [wordFromSaid(said[0].raw, script, old)]));
  }

  // A whole new name, said in one breath ("no, it is Aarav Shah").
  const whole = (): NameCorrection => {
    if (firstRun(said).length !== said.length || !parseName(said.map((c) => c.raw).join(' '))) return { kind: 'unclear' };
    return done(said.map((c) => wordFromSaid(c.raw, script)));
  };

  // 5. A one-word name: anything said is the new name.
  if (n === 1) return whole();

  // 6. One word: the word of the name it is closest to ("Rudraa" fixes "Rudra"); the same word points at it.
  if (said.length === 1) {
    const m = matchWord(said[0].raw, words);
    if (!m) return { kind: 'unclear' };
    if (m.exact) return { kind: 'point', spot: { at: m.idx } };
    return done(replaceAt(words, { at: m.idx }, [wordFromSaid(said[0].raw, script, words[m.idx])]));
  }

  // 7. Several words, each a word of the name in order: change only those that differ.
  const next = words.map((w) => ({ ...w }));
  let last = -1;
  let inOrder = true;
  for (const c of said) {
    const m = matchWord(c.raw, words, last);
    if (!m) {
      inOrder = false;
      break;
    }
    if (!m.exact) next[m.idx] = wordFromSaid(c.raw, script, words[m.idx]);
    last = m.idx;
  }
  if (inOrder) return done(next);

  // 8. A whole new name, only when it clearly is one: about as many words as the name (or one more, put in among
  // words that stay), said together. "Rudra Shah" replaces "Rudra Mahendrabhai Patel"; "Rudra Mahendrabhai Patel" fills in "Rudra Patel".
  const maps = said.map((c) => matchWord(c.raw, words));
  const unmatched = maps.filter((m) => !m).length;
  if (said.length >= Math.max(2, n - 1) && (said.length <= n || (said.length === n + 1 && unmatched === 1))) return whole();

  // 9. Otherwise only the words that are clearly a respelling of a word of the name.
  return respell(said);
}

/** The first run of words said one after another, with nothing else between them. */
function firstRun(c: Cand[]): Cand[] {
  const out: Cand[] = [];
  for (const x of c) {
    if (out.length && x.idx !== out[out.length - 1].idx + 1) break;
    out.push(x);
  }
  return out;
}

function lastRun(c: Cand[]): Cand[] {
  return firstRun([...c].reverse().map((x) => ({ ...x, idx: -x.idx }))).map((x) => ({ ...x, idx: -x.idx })).reverse();
}

/* ------------------------------ dates ------------------------------ */

/**
 * "No, the 16th", "No, September" or "no, sixteenth": changes only the day, month or year of a pending ISO date, with numbers
 * in digits or in words in any of the three languages (lib/numwords.ts). Null if nothing fits.
 */
export function correctDate(iso: string, text: string): string | null {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  let [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  let changed = false;
  // Numbers said in words count too: "no, sixteenth", "ના, સોળ તારીખ", "नहीं, सोलह".
  const words = wordsToDigits(normalizeDigits(text), (tk) => monthFromToken(tk) > 0);
  const toks = words.normalize('NFC').split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
  for (const tk of toks) {
    const num = tk.toLowerCase().match(/^(\d{1,4})(?:st|nd|rd|th)?$/);
    if (num) {
      const v = Number(num[1]);
      if (num[1].length === 4 && v >= 1900) y = v;
      else if (num[1].length <= 2 && v >= 1 && v <= 31) d = v;
      else continue;
      changed = true;
      continue;
    }
    const month = monthFromToken(tk);
    if (month) {
      mo = month;
      changed = true;
    }
  }
  if (!changed) return null;
  const out = parseDate(`${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  return out && out !== iso ? out : null;
}
