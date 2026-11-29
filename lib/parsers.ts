import type { FieldType, Lang } from './types';
import { monthNames } from './i18n';
import { toGujarati, toLatin } from './speller';
import { wordsToDigits } from './numwords';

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
  if (digits.length !== 9) return null;
  const year = Number(digits.slice(0, 4));
  if (year < 1950 || year > new Date().getFullYear()) return null;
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
  return best.length >= 4 && best.length <= 16 ? best : null;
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
  const ints: { n: number; at: number }[] = [];
  toks.forEach((tk, at) => {
    if (/^\d+$/.test(tk)) {
      const n = Number(tk);
      if (tk.length === 4 && n >= 1900) year = n;
      else ints.push({ n, at });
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

/** Cleans a spoken or typed name. Returns null if it does not look like a name. */
export function parseName(text: string): string | null {
  const cleaned = text.normalize('NFC').replace(/[^\p{L}\p{M}\s.'-]/gu, ' ');
  let words = cleaned.split(/\s+/).filter(Boolean);
  words = stripDateWords(text.normalize('NFC').split(/\s+/).filter(Boolean)).join(' ').replace(/[^\p{L}\p{M}\s.'-]/gu, ' ').split(/\s+/).filter(Boolean);
  // Names spelled out letter by letter: "A A R A V" -> "AARAV"
  if (words.length >= 2 && words.every((w) => /^[A-Za-z]$/.test(w))) words = [words.join('')];
  const kept = words.filter((w) => !NAME_FILLERS.has(w.toLowerCase()));
  const name = kept.join(' ').trim();
  if (name.length < 2 || name.length > 60 || kept.length > 5) return null;
  return name;
}

const NUM_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  'એક': 1, 'બે': 2, 'ત્રણ': 3, 'ચાર': 4, 'પાંચ': 5, 'છ': 6, 'સાત': 7, 'આઠ': 8, 'નવ': 9, 'દસ': 10, 'વીસ': 20, 'ત્રીસ': 30, 'ચાલીસ': 40, 'પચાસ': 50, 'સાઠ': 60, 'સિત્તેર': 70, 'એંસી': 80, 'નેવું': 90,
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'बीस': 20, 'तीस': 30, 'चालीस': 40, 'पचास': 50, 'साठ': 60, 'सत्तर': 70, 'अस्सी': 80, 'नब्बे': 90,
};
const MULTIPLIERS: Record<string, number> = {
  lakh: 100000, lac: 100000, lakhs: 100000, 'લાખ': 100000, 'लाख': 100000,
  thousand: 1000, hazar: 1000, hazaar: 1000, 'હજાર': 1000, 'हज़ार': 1000, 'हजार': 1000,
  crore: 10000000, 'કરોડ': 10000000, 'करोड़': 10000000,
};

/** An amount in rupees, as digits: "1,20,000", "1.2 lakh", "50 hazaar", "બે લાખ". Returns null if there is no number. */
export function parseAmount(text: string): string | null {
  const toks = normalizeDigits(text).toLowerCase().replace(/,/g, '').split(/[^\p{L}\p{N}\p{M}.]+/u).filter(Boolean);
  let total = 0;
  let current = 0;
  let seen = false;
  for (const raw of toks) {
    const tk = raw.replace(/\.$/, '');
    if (/^\d+(\.\d+)?$/.test(tk)) {
      current += Number(tk);
      seen = true;
    } else if (NUM_WORDS[tk] !== undefined) {
      current += NUM_WORDS[tk];
      seen = true;
    } else if (MULTIPLIERS[tk] !== undefined && (seen || current > 0)) {
      total += (current || 1) * MULTIPLIERS[tk];
      current = 0;
    }
  }
  const n = Math.round(total + current);
  if (!seen || !Number.isFinite(n) || n < 0 || n > 1_000_000_000) return null;
  return String(n);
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

/** A short free-text answer such as the purpose of a certificate. */
export function parseText(text: string): string | null {
  const words = text
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}\s.,'-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const kept = words.filter((w, i) => !(i === 0 && TEXT_FILLERS.has(w.toLowerCase())));
  const out = kept.join(' ').trim();
  return out.length >= 2 && out.length <= 80 ? out : null;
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

export function parseByType(type: FieldType, text: string): Parsed | null {
  if (type === 'regno') {
    const v = parseRegNo(text);
    return v ? { value: v } : null;
  }
  if (type === 'date') {
    const v = parseDate(text);
    return v ? { value: v } : null;
  }
  if (type === 'amount') {
    const v = parseAmount(text);
    return v ? { value: v } : null;
  }
  if (type === 'text') {
    const v = parseText(text);
    return v ? { value: v } : null;
  }
  if (type === 'digits') {
    const v = parseDigits(text);
    return v ? { value: v } : null;
  }
  const v = parseName(text);
  return v ? { value: v, ...nameForms(v) } : null;
}
