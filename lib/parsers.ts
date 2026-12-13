/**
 * Reading a value out of what was said or typed, one parser per kind of field: a registration number (parseRegNo), a
 * number read digit by digit (parseDigits), a date (parseDate), an amount in rupees (parseAmount), a name (parseName)
 * and a short free text (parseText). parseByType picks the parser for a field's type; the engine and the fast path
 * (lib/turn/route.ts) call it, and validate every value a model copied out the same way. Numbers said in words come from
 * lib/numwords.ts, the two spellings of a name from lib/speller.ts. Each parser returns null when the text does not
 * fit, so the person is asked again rather than a value guessed. Plain code, no model, no network.
 */
import type { FieldType, Lang } from './types';
import { monthNames } from './i18n';
import { toGujarati, toLatin } from './speller';
import { amountNumber, isAmbiguousNumber, wordsToDigits } from './numwords';

/** The earliest year a registration number can carry. */
const REGNO_MIN_YEAR = 1950;
/** A registration number holds this many digits: the year (4) and the entry (5). */
const REGNO_DIGITS = 9;
/** A number read digit by digit (a tenement or connection number) has 4 to 16 digits. */
const DIGITS_MIN = 4;
const DIGITS_MAX = 16;
/** A name is 2 to 60 characters, in at most 5 words. */
const NAME_MIN_CHARS = 2;
const NAME_MAX_CHARS = 60;
const NAME_MAX_WORDS = 5;
/** The largest amount read, in rupees (100 crore). */
const AMOUNT_MAX = 1_000_000_000;
/** A free-text answer is 2 to 80 characters. */
const TEXT_MIN_CHARS = 2;
const TEXT_MAX_CHARS = 80;

const GU_DIGITS = '૦૧૨૩૪૫૬૭૮૯';
const HI_DIGITS = '०१२३४५६७८९';

/** Converts Gujarati and Devanagari digits to ASCII digits. */
export function normalizeDigits(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFC')) {
    const g = GU_DIGITS.indexOf(ch);
    const h = HI_DIGITS.indexOf(ch);
    out += g >= 0 ? String(g) : h >= 0 ? String(h) : ch;
  }
  return out;
}

/**
 * Digit words 0 to 9 in the three languages, for numbers read digit by digit. Sibling number tables: MULTIPLIERS below,
 * lib/numwords.ts (whole numbers), COUNTS in lib/corrections.ts, COUNT_TOKENS and PAPER_COUNT_TOKENS in
 * lib/intents/papers-said.ts.
 */
export const WORD_DIGITS: Record<string, string> = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9',
  'શૂન્ય': '0', 'એક': '1', 'બે': '2', 'ત્રણ': '3', 'ચાર': '4', 'પાંચ': '5', 'છ': '6', 'સાત': '7', 'આઠ': '8', 'નવ': '9',
  'शून्य': '0', 'एक': '1', 'दो': '2', 'तीन': '3', 'चार': '4', 'पांच': '5', 'पाँच': '5', 'छह': '6', 'छः': '6', 'सात': '7', 'आठ': '8', 'नौ': '9',
};

const B_WORDS = ['bi', 'bee', 'બી', 'बी'];

function tokens(text: string): string[] {
  return normalizeDigits(text).split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
}

/** "B/2019/04821", from typed text, digits, or spoken digit words. Returns null if it does not fit. */
export function parseRegNo(text: string): string | null {
  const toks = tokens(text.replace(/([A-Za-z])(?=\d|[०-९૦-૯])/g, '$1 ').replace(/(\d|[०-९૦-૯])(?=[A-Za-z])/g, '$1 '));
  let letter = '';
  let digits = '';
  for (const tk of toks) {
    const low = tk.toLowerCase();
    if (/^\d+$/.test(tk)) {
      digits += tk;
    } else if (WORD_DIGITS[low] !== undefined || WORD_DIGITS[tk] !== undefined) {
      digits += WORD_DIGITS[low] ?? WORD_DIGITS[tk];
    } else if (/^[A-Za-z]$/.test(tk) && !letter) {
      letter = tk.toUpperCase();
    } else if (B_WORDS.includes(low) || B_WORDS.includes(tk)) {
      if (!letter) letter = 'B';
    }
  }
  if (digits.length !== REGNO_DIGITS) return null;
  const year = Number(digits.slice(0, 4));
  if (year < REGNO_MIN_YEAR || year > new Date().getFullYear()) return null;
  return `${letter || 'B'}/${digits.slice(0, 4)}/${digits.slice(4)}`;
}

/**
 * A number read out digit by digit, such as a tenement or connection number: 4 to 16 digits, typed, spoken as digit words,
 * or in Gujarati or Devanagari digits. Digits count together only when joined by spaces, dashes or commas (speech recognition
 * often writes "0614, 0712, 3456"), and the longest such run wins, so "my tenement is 0614 0712 3456 since 2015" gives
 * 061407123456. Returns the digits, or null.
 */
export function parseDigits(text: string): string | null {
  const spaced = normalizeDigits(text)
    .replace(/([\p{L}\p{M}])(?=\d)/gu, '$1 ')
    .replace(/(\d)(?=\p{L})/gu, '$1 ')
    .replace(/[-\u2010-\u2014]/g, ' ');
  let best = '';
  let run = '';
  const end = () => {
    if (run.length > best.length) best = run;
    run = '';
  };
  for (const word of spaced.split(/\s+/).filter(Boolean)) {
    // A number or a word, perhaps with punctuation after it ("3456," or "four."). A comma joins digit groups; other
    // punctuation ends the run, and so does any word that is not a digit.
    const m = word.match(/^(\d+|[\p{L}\p{M}]+)(\p{P}*)$/u);
    const digit = m && (/^\d+$/.test(m[1]) ? m[1] : WORD_DIGITS[m[1].toLowerCase()] ?? WORD_DIGITS[m[1]]);
    if (!m || digit === undefined) {
      end();
      continue;
    }
    run += digit;
    if (m[2] && !/^[,\uFF0C\u060C]+$/.test(m[2])) end();
  }
  end();
  return best.length >= DIGITS_MIN && best.length <= DIGITS_MAX ? best : null;
}

const EXTRA_MONTHS: string[][] = [
  ['jan', 'january'], ['feb', 'february', 'फरवरी', 'ફેબ્રુઆરી'], ['mar', 'march'], ['apr', 'april', 'अप्रैल', 'अप्रेल'],
  ['may', 'मई', 'મે'], ['jun', 'june'], ['jul', 'july'], ['aug', 'august', 'ઑગસ્ટ'], ['sep', 'sept', 'september', 'सितम्बर', 'સપ્ટેમ્બર'],
  ['oct', 'october', 'अक्तूबर'], ['nov', 'november'], ['dec', 'december'],
];

export function monthFromToken(tk: string): number {
  const low = tk.toLowerCase();
  for (let m = 0; m < 12; m++) {
    const names = [
      ...EXTRA_MONTHS[m],
      ...(['gu', 'hi', 'en'] as Lang[]).map((l) => monthNames(l)[m]?.toLowerCase()),
    ].filter(Boolean);
    if (names.includes(low)) return m + 1;
  }
  return 0;
}

/**
 * Returns an ISO date (YYYY-MM-DD) or null. Handles "15 August 2019", "15/08/2019", ISO, and dates said in words in any of
 * the three languages ("Pandar August, two thousand nineteen", "પંદર ઓગસ્ટ બે હજાર ઓગણીસ"; lib/numwords.ts).
 * The date must be real and not in the future.
 */
export function parseDate(text: string): string | null {
  const toks = tokens(wordsToDigits(normalizeDigits(text), (tk) => monthFromToken(tk) > 0));
  let day = 0, month = 0, year = 0;
  let monthAt = -1;
  const ints: { n: number; at: number; len: number }[] = [];
  toks.forEach((tk, at) => {
    if (/^\d+$/.test(tk)) {
      const n = Number(tk);
      if (tk.length === 4 && n >= 1900) year = n;
      else ints.push({ n, at, len: tk.length });
    } else if (!month) {
      month = monthFromToken(tk);
      if (month) monthAt = at;
    }
  });
  if (/^\d{4}-\d{2}-\d{2}$/.test(text.trim())) {
    const [y, m, d] = text.trim().split('-').map(Number);
    year = y; month = m; day = d;
  } else if (month) {
    // The number next to the month name is the day ("15 August", "August 15"), even when another number came first.
    const days = ints.filter((x) => x.n >= 1 && x.n <= 31).sort((a, b) => Math.abs(a.at - monthAt) - Math.abs(b.at - monthAt) || a.at - b.at);
    day = days[0]?.n ?? 0;
  } else if (ints.length >= 2) {
    day = ints[0].n;
    month = ints[1].n;
  }
  // A year said in two digits ("15-8-19", "15 Aug 19"): the last number, after the day and the month, and only that one.
  // 19 is 2019, unless that is still to come; then 1919.
  if (!year && day && month) {
    const rest = month && monthAt >= 0 ? ints.filter((x) => x.n !== day || x.at !== ints.find((y) => y.n === day)?.at) : ints.slice(2);
    const yy = rest.length === 1 && rest[0].len === 2 && rest[0].at === toks.length - 1 ? rest[0].n : null;
    if (yy !== null) {
      year = 2000 + yy;
      if (Date.UTC(year, month - 1, day) > Date.now()) year -= 100;
    }
  }
  if (!day || !month || !year) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
  if (dt.getTime() > Date.now()) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function formatDate(iso: string, lang: Lang): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const name = monthNames(lang)[Number(m[2]) - 1] ?? m[2];
  return `${Number(m[3])} ${name} ${m[1]}`;
}

const NAME_FILLERS = new Set([
  // English
  'the', 'a', 'name', 'names', 'is', 'its', "it's", 'my', 'his', 'her', 'their', 'our', 'childs', "child's", 'child', 'son', "son's", 'sons',
  'daughter', "daughter's", 'daughters', 'baby', "baby's", 'applicant', "applicant's", 'called', 'please', 'it', 'this', 'that', 'of', 'spelled', 'spelling', 'correct', 'right',
  'no', 'not', 'sorry', 'actually', 'i', 'said', 'say', 'write', 'put', 'like', 'as',
  // Hinglish and Gujlish
  'naam', 'naam', 'hai', 'hain', 'ka', 'ki', 'ke', 'mera', 'meri', 'mere', 'beta', 'beti', 'bacche', 'bachche', 'bachcha', 'nu', 'nu', 'chhe', 'che', 'chhe', 'maru', 'mari', 'dikra', 'dikri', 'balak', 'balakna',
  // Gujarati
  'નામ', 'છે', 'નું', 'નુ', 'મારું', 'મારુ', 'મારા', 'મારી', 'બાળકનું', 'બાળકના', 'બાળક', 'દીકરાનું', 'દીકરીનું', 'દીકરો', 'દીકરી', 'તેનું', 'એનું', 'છે', 'હતું', 'લખો', 'લખ', 'સાચું', 'ના', 'નહીં', 'નહિ', 'ખોટું', 'માફ', 'કરજો', 'એટલે', 'કે',
  // Hindi
  'नाम', 'है', 'हैं', 'का', 'की', 'के', 'मेरा', 'मेरी', 'मेरे', 'बच्चे', 'बच्चा', 'बच्ची', 'बेटे', 'बेटी', 'बेटा', 'उसका', 'इसका', 'आवेदक', 'लिखो', 'लिखें', 'नहीं', 'ना', 'गलत', 'सही', 'माफ़', 'माफ', 'करना', 'यानी',
  // thanks said with the name: "Rudra Patel, thank you" (lib/checkin.ts). Sibling thank-you lists: THANKS_TAIL below,
  // THANKS in lib/checkin.ts, DONE_TAIL_PATTERN in lib/intents/papers-said.ts, YES_NO_FILLER_TOKENS in lib/intents/yesno.ts.
  'thank', 'thanks', 'you', 'dhanyavad', 'dhanyavaad', 'dhanyawad', 'shukriya', 'aabhar', 'धन्यवाद', 'शुक्रिया', 'आभार', 'આભાર', 'ધન્યવાદ',
]);

const DATE_BOUNDARY = new Set(['born', 'birth', 'dob', 'on', 'janam', 'janmyo', 'જન્મ', 'જન્મ્યો', 'जन्म', 'तारीख', 'તારીખ', 'date']);

function isMonthWord(tk: string): boolean {
  return monthFromToken(tk) > 0;
}

/** Drops anything that belongs to a date, so "Aarav Patel born 15 August 2019" gives "Aarav Patel". */
function stripDateWords(words: string[]): string[] {
  const hasDate = words.some((w) => /^\d+$/.test(normalizeDigits(w)) || isMonthWord(w));
  if (!hasDate) return words;
  const out: string[] = [];
  for (const w of words) {
    if (DATE_BOUNDARY.has(w.toLowerCase())) break;
    if (/\d/.test(normalizeDigits(w)) || isMonthWord(w)) continue;
    out.push(w);
  }
  return out;
}

/** Sounds of a pause: "uh", "umm", "hmm", "er", "ah", "अं", "हम्म", "ઉમ્મ". */
const HESITATION = /^(?:u+h+|u+m+|h+m+|hu+m+|e+r+m*|a+h+|m{2,}|अं+|हम्म+|उम्म+|हूँ|અં+|હમ્મ+|ઉમ્મ+)$/iu;

/**
 * A word spelled out letter by letter in a name ("R-U-D-R-A Patel", "R U D R A Patel"): three or more Latin letters, one at
 * a time with dashes or spaces between them, make one word. Two stay as they are, as initials do ("R K Patel").
 */
function joinSpelled(words: string[]): string[] {
  const out: string[] = [];
  let run: string[] = [];
  const end = () => {
    if (run.length >= 3) out.push(run.join('').toUpperCase());
    else out.push(...run);
    run = [];
  };
  for (const w of words) {
    if (/^[A-Za-z](?:-[A-Za-z]){2,}-?$/.test(w)) {
      end();
      out.push(w.replace(/-/g, '').toUpperCase());
    } else if (/^[A-Za-z]$/.test(w)) run.push(w);
    else {
      end();
      out.push(w);
    }
  }
  end();
  return out;
}

/** Cleans a spoken or typed name. Returns null if it does not look like a name. */
export function parseName(text: string): string | null {
  const said = text.normalize('NFC').split(/\s+/).filter(Boolean);
  let words = stripDateWords(said).join(' ').replace(/[^\p{L}\p{M}\s.'-]/gu, ' ').split(/\s+/).filter(Boolean);
  // Only single letters, two or more: one word as typed ("A A R A V" -> "AARAV"); joinSpelled needs three in a run.
  if (words.length >= 2 && words.every((w) => /^[A-Za-z]$/.test(w))) words = [words.join('')];
  words = joinSpelled(words);
  // "uh", "hmm", "अं": a pause, not a name. Nothing else left is no name at all.
  const kept = words.filter((w) => !NAME_FILLERS.has(w.toLowerCase()) && !HESITATION.test(w));
  const name = kept.join(' ').trim();
  if (name.length < NAME_MIN_CHARS || name.length > NAME_MAX_CHARS || kept.length > NAME_MAX_WORDS || !/\p{L}/u.test(name)) return null;
  return name;
}

/**
 * Multipliers of an amount, hundred to crore. MULTIPLIER in lib/numwords.ts is a sibling for dates: only hundred and
 * thousand, without the plurals ("hundreds", "thousands") and "hazzar".
 */
const MULTIPLIERS: Record<string, number> = {
  crore: 10000000, crores: 10000000, karod: 10000000, karor: 10000000, 'કરોડ': 10000000, 'करोड़': 10000000, 'करोड': 10000000,
  lakh: 100000, lakhs: 100000, lac: 100000, lacs: 100000, laakh: 100000, lakha: 100000, 'લાખ': 100000, 'लाख': 100000,
  thousand: 1000, thousands: 1000, hazar: 1000, hazaar: 1000, hajar: 1000, hajaar: 1000, hazzar: 1000, 'હજાર': 1000, 'हज़ार': 1000, 'हजार': 1000,
  hundred: 100, hundreds: 100, sau: 100, so: 100, 'सौ': 100, 'સો': 100,
};
/** "साढ़े तीन" (3½), "सवा दो" (2¼), "पौने दो" (1¾): added to the number after them; before a multiplier alone, to one ("सवा लाख"). */
const FRACTION_BEFORE: Record<string, number> = {
  saadhe: 0.5, sadhe: 0.5, saade: 0.5, sade: 0.5, saadhey: 0.5, sadhey: 0.5, saada: 0.5, sada: 0.5, saadaa: 0.5, 'साढ़े': 0.5, 'साढे': 0.5, 'सढ़े': 0.5, 'સાડા': 0.5,
  sava: 0.25, sawa: 0.25, savaa: 0.25, sawaa: 0.25, 'सवा': 0.25, 'સવા': 0.25,
  paune: -0.25, pone: -0.25, pauney: -0.25, pona: -0.25, ponaa: -0.25, 'पौने': -0.25, 'પોણા': -0.25,
};
/** Numbers said as fractions: "डेढ़" 1½, "ढाई" 2½, "આધા"/"half" ½, "पौना" ¾. */
const FRACTION_WORDS: Record<string, number> = {
  dedh: 1.5, dedhh: 1.5, derh: 1.5, dodh: 1.5, 'डेढ़': 1.5, 'डेढ': 1.5, 'દોઢ': 1.5,
  dhai: 2.5, dhaai: 2.5, adhi: 2.5, adhee: 2.5, 'ढाई': 2.5, 'અઢી': 2.5,
  pauna: 0.75, pono: 0.75, 'पौना': 0.75, 'પોણો': 0.75,
};
/** "One" in Hindi and Gujarati script, which is also the article "a": an amount only beside another part of it. */
const ARTICLE_ONE = new Set(['एक', 'એક']);
/** "Half": ½ by itself ("half a lakh", "आधा लाख"), or a half more ("two and a half lakh", "one lakh and a half"). */
const HALF = new Set(['half', 'aadha', 'adha', 'aadhaa', 'aadhi', 'आधा', 'आधी', 'आधे', 'અડધો', 'અડધા', 'અડધું', 'adadho', 'adadha', 'addho']);
/** Words that may stand inside an amount: "and", "a", rupees. */
const AMOUNT_JOINERS = new Set([
  'and', 'a', 'an', 'aur', 'और', 'ane', 'અને', 'rs', 'rupees', 'rupee', 'rupaye', 'rupiya', 'rupiye', 'rupaiya', 'inr', 'only',
  'रुपये', 'रुपए', 'रुपया', 'रूपये', 'रु', 'રૂપિયા', 'રૂ', 'ji', 'जी', 'જી',
]);

type AmountTok = { kind: 'num'; n: number; en: boolean; digits?: boolean } | { kind: 'before'; n: number } | { kind: 'half' } | { kind: 'mult'; n: number } | { kind: 'join' } | { kind: 'other' } | { kind: 'clash' };

function amountTok(tk: string, prev?: string): AmountTok {
  if (/^\d+(\.\d+)?$/.test(tk)) return { kind: 'num', n: Number(tk), en: false, digits: true };
  if (tk === 'k' && prev && /^\d+(\.\d+)?$/.test(prev)) return { kind: 'mult', n: 1000 };
  if (MULTIPLIERS[tk] !== undefined) return { kind: 'mult', n: MULTIPLIERS[tk] };
  if (FRACTION_BEFORE[tk] !== undefined) return { kind: 'before', n: FRACTION_BEFORE[tk] };
  if (FRACTION_WORDS[tk] !== undefined) return { kind: 'num', n: FRACTION_WORDS[tk], en: false };
  if (HALF.has(tk)) return { kind: 'half' };
  if (AMOUNT_JOINERS.has(tk)) return { kind: 'join' };
  const n = amountNumber(tk);
  if (n === 'clash') return { kind: 'clash' };
  if (n !== null) return { kind: 'num', n, en: /^[a-z]+$/.test(tk) };
  return { kind: 'other' };
}

/**
 * An amount in rupees, as digits: "1,20,000", "1.2 lakh", "50 hazaar", "બે લાખ", "ek lakh bees hazaar", "साढ़े तीन लाख"
 * (3½ lakh), "સવા લાખ" (1¼), "पौने दो लाख" (1¾), "ડોઢ લાખ", "ढाई लाख", "two and a half lakh". Every number word 1 to 99 in
 * English, Hindi and Gujarati, in their scripts and in Latin letters (lib/numwords.ts). Null when there is no number, or when
 * it cannot be read for sure: a word that is not part of an amount between its parts ("ek lakh blah hazaar", "2 children,
 * 50000"), two numbers side by side, multipliers out of order, a word that is two numbers ("sattar": 70 in Hindi, 17 in
 * Gujarati), "1 lakh 20" (1,20,000 or 1,00,020?), or a part of a rupee.
 */
export function parseAmount(text: string): string | null {
  const { toks, kinds } = amountTokens(text);
  return sumAmount(toks, kinds);
}

/**
 * The words of an amount and what each is to it. "do", "be", "one", "sat" and the article-like "एक" count as numbers only
 * beside another part of the amount ("do lakh"; not "I do not know").
 */
function amountTokens(text: string): { toks: string[]; kinds: AmountTok[] } {
  const toks = normalizeDigits(text)
    .toLowerCase()
    .replace(/(\d),(?=\d)/g, '$1')
    // "1 20 000": digits in Indian groups with spaces between them are one number.
    .replace(/(?<![\d.])\d{1,3}(?: \d{2})* \d{3}(?![\d.])/g, (m) => m.replace(/ /g, ''))
    .replace(/(\d)(?=\p{L})/gu, '$1 ')
    .replace(/(\p{L}|\p{M})(?=\d)/gu, '$1 ')
    .split(/[^\p{L}\p{N}\p{M}.]+/u)
    .map((tk) => tk.replace(/^\.+|\.+$/g, ''))
    .filter(Boolean);
  const kinds = toks.map((tk, i) => amountTok(tk, toks[i - 1]));
  // "do", "be", "one", "sat": a number only beside another part of the amount, "and" or "a" aside ("do lakh", "two and a
  // half lakh"; not "I do not know").
  const part = (i: number, step: number): boolean => {
    let j = i + step;
    while (kinds[j]?.kind === 'join') j += step;
    const k = kinds[j];
    return !!k && (k.kind === 'num' || k.kind === 'mult' || k.kind === 'before' || k.kind === 'half');
  };
  toks.forEach((tk, i) => {
    // "एक", "એક" are also "a": "एक चुटकुला सुनाओ" is not ₹1 (only "एक लाख", "એક હજાર").
    const alone = isAmbiguousNumber(tk) || ARTICLE_ONE.has(tk);
    if (kinds[i].kind === 'num' && !(kinds[i] as { digits?: boolean }).digits && alone && !part(i, -1) && !part(i, 1)) kinds[i] = { kind: 'other' };
    if (kinds[i].kind === 'mult' && isAmbiguousNumber(tk) && !part(i, -1)) kinds[i] = { kind: 'other' };
  });
  return { toks, kinds };
}

/** The amount the words add up to, as digits, or null when they cannot be read for sure (see parseAmount). */
function sumAmount(toks: string[], kinds: AmountTok[]): string | null {
  let total = 0;
  let cur = 0;
  let curSet = false;
  let before: number | null = null;
  let prev: AmountTok | null = null;
  let lastMult = 0;
  let smallest = Infinity;
  let started = false;
  let gap = false;
  let hundreds = false;
  for (let i = 0; i < kinds.length; i++) {
    const k = kinds[i];
    if (k.kind === 'other') {
      if (started) gap = true;
      prev = null;
      continue;
    }
    if (k.kind === 'join') {
      prev = null;
      continue;
    }
    if (gap || k.kind === 'clash') return null;
    started = true;
    if (k.kind === 'num') {
      let n = k.n;
      if (before !== null) {
        n += before;
        before = null;
      }
      if (prev?.kind === 'num') {
        // "twenty five". Any other two numbers side by side are not one amount.
        if (prev.en && k.en && prev.n >= 20 && prev.n <= 90 && prev.n % 10 === 0 && n >= 1 && n <= 9) {
          cur += n;
          prev = { kind: 'num', n: prev.n + n, en: true };
        } else return null;
      } else {
        cur = curSet ? cur + n : n;
        curSet = true;
        prev = k;
      }
      lastMult = 0;
    } else if (k.kind === 'before') {
      if (before !== null || prev?.kind === 'num') return null;
      before = k.n;
      prev = k;
    } else if (k.kind === 'half') {
      if (curSet) cur += 0.5;
      else if (lastMult) total += 0.5 * lastMult;
      else {
        cur = 0.5;
        curSet = true;
      }
      prev = k;
    } else if (k.kind === 'mult') {
      if (before !== null) {
        // "सवा लाख" is 1¼ lakh and "पौने लाख" ¾ of one; "साढ़े" needs its number.
        if (before === 0.5) return null;
        cur = 1 + before;
        curSet = true;
        before = null;
      } else if (!curSet) {
        // "a lakh": the article counts as one, right before the multiplier.
        if (toks[i - 1] !== 'a' && toks[i - 1] !== 'an') return null;
        cur = 1;
        curSet = true;
      }
      if (k.n === 100) {
        if (hundreds) return null;
        cur *= 100;
        hundreds = true;
      } else {
        if (k.n >= smallest) return null;
        smallest = k.n;
        total += cur * k.n;
        cur = 0;
        curSet = false;
        hundreds = false;
        lastMult = k.n;
      }
      prev = k;
    }
  }
  if (!started || before !== null) return null;
  // "1 lakh 20": 1,20,000 or 1,00,020? Asked again rather than guessed.
  if (curSet && !hundreds && smallest !== Infinity && smallest >= 100000 && cur > 0 && cur < 1000) return null;
  const n = total + cur;
  const rounded = Math.round(n);
  if (!Number.isFinite(n) || n < 0 || n > AMOUNT_MAX || Math.abs(n - rounded) > 0.01) return null;
  return String(rounded);
}

/** Indian digit grouping: 120000 -> "1,20,000". */
export function groupIndian(digits: string): string {
  const n = digits.replace(/\D/g, '');
  if (n.length <= 3) return n;
  const last3 = n.slice(-3);
  const rest = n.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${last3}`;
}

const TEXT_FILLERS = new Set(['for', 'is', 'the', 'its', "it's", 'it', 'purpose', 'reason', 'a', 'an', 'to', 'માટે', 'છે', 'હેતુ', 'के', 'लिए', 'है', 'उद्देश्य', 'mate', 'liye']);

/** Thanks at the end of an answer ("school admission, thank you", "..., ધન્યવાદ"): not part of it. Sibling lists: NAME_FILLERS. */
const THANKS_TAIL = /[\s,.!]*(?:(?:thank\s*you|thanks|thank\s*u|dhanyavaa?d|dhanyawaa?d|shukriya|aabhar|धन्यवाद|शुक्रिया|आभार|આભાર|ધન્યવાદ)(?:\s+(?:so\s+much|a\s+lot|very\s+much|ji|जी|જી))?[\s,.!]*)+$/iu;

/** A short free-text answer such as the purpose of a certificate. */
export function parseText(text: string): string | null {
  const words = text
    .replace(THANKS_TAIL, '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}\s.,'-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const kept = words.filter((w, i) => !(i === 0 && TEXT_FILLERS.has(w.toLowerCase())));
  const out = kept.join(' ').trim();
  return out.length >= TEXT_MIN_CHARS && out.length <= TEXT_MAX_CHARS ? out : null;
}

export interface Parsed {
  value: string;
  /** Names only: English spelling, upper case. */
  latin?: string;
  /** Names only: Gujarati spelling. */
  local?: string;
}

/** Both spellings of a name, whichever script it was said or typed in. */
export function nameForms(text: string): { latin: string; local: string } {
  return { latin: toLatin(text), local: toGujarati(text) };
}

/** A parser that gives a plain value, with no spellings. */
const plain = (parse: (text: string) => string | null) => (text: string): Parsed | null => {
  const v = parse(text);
  return v ? { value: v } : null;
};

/** A name, with both its spellings. */
function parseNameValue(text: string): Parsed | null {
  const v = parseName(text);
  return v ? { value: v, ...nameForms(v) } : null;
}

const PARSERS: Record<FieldType, (text: string) => Parsed | null> = {
  regno: plain(parseRegNo),
  date: plain(parseDate),
  amount: plain(parseAmount),
  text: plain(parseText),
  digits: plain(parseDigits),
  person_name: parseNameValue,
};

/** The value of a field of this type in the text, or null. A type it does not know is read as a name. */
export function parseByType(type: FieldType, text: string): Parsed | null {
  return (PARSERS[type] ?? parseNameValue)(text);
}
