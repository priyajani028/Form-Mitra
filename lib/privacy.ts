import { monthFromToken, normalizeDigits, WORD_DIGITS } from './parsers';
import { getSkill } from './skills';
import type { Session, SkillField } from './types';

/**
 * Privacy guards. Pure functions, used by the browser and the server alike.
 * Aadhaar, mobile and account numbers are typed on the keypad only. A number of that shape said aloud, or typed into
 * the text box, is hidden before it is shown, sent to a model or kept anywhere (maskPrivateNumbers).
 * Also: keypadOnly (a field never listened for), hasPersonalData (what a wipe must clear) and createIdleWatch.
 */

/** Shown in place of a hidden number. It holds no digit and no letter, so no parser can read a value out of it. */
export const MASK = '••••';

/**
 * A number with at least this many digits is treated as private: a mobile has 10, an Aadhaar 12, a mobile with +91 12,
 * an account number more. A registration number such as B/2019/04821 has 9, a date 8, and an income far fewer.
 */
export const PRIVATE_MIN_DIGITS = 10;

/** "double five" is how many people say 55. */
const REPEAT: Record<string, number> = { double: 2, triple: 3, 'ડબલ': 2, 'ટ્રિપલ': 3, 'डबल': 2, 'ट्रिपल': 3 };

/** A word, or a group of digits in any script: the pieces a sentence is read in. */
const PIECES = /[\p{L}\p{M}]+|\p{Nd}+/gu;

/** Ordinal endings ("15th August"), which may sit between a day and its month. */
const ORDINAL = new Set(['st', 'nd', 'rd', 'th']);

/**
 * True when only spaces, dashes, brackets, plus signs, commas, or a dot inside a number sit between two digit groups.
 * A slash is not one: slashes separate the parts of dates and registration numbers.
 */
function joins(gap: string): boolean {
  for (let n = 0; n < gap.length; n++) {
    const c = gap[n];
    if (c === '.') {
      if (/\s/.test(gap[n + 1] ?? '')) return false; // the end of a sentence, not a separator
      continue;
    }
    if (!/[\s\p{Pd}()+,]/u.test(c)) return false;
  }
  return true;
}

const validDay = (d: string) => Number(d) >= 1 && Number(d) <= 31;
const validMonth = (m: string) => Number(m) >= 1 && Number(m) <= 12;

/**
 * Dates and financial years: shapes that hold many digits but are not private, found on ASCII digits. The digit
 * lookarounds mean a longer run of digits never matches, so a plain 10 or 12 digit number is still hidden.
 */
const KEEP: { re: RegExp; ok?: (m: RegExpExecArray) => boolean }[] = [
  // Date, day first, with the same separator twice: 15/08/2019, 15-8-19, 15.08.2019.
  { re: /(?<!\d)(\d{1,2})([/\-.])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/g, ok: (m) => validDay(m[1]) && validMonth(m[3]) },
  // Date with spaces needs a full year: 15 08 2019.
  { re: /(?<!\d)(\d{1,2})\s+(\d{1,2})\s+((?:19|20)\d\d)(?!\d)/g, ok: (m) => validDay(m[1]) && validMonth(m[2]) },
  // Date, year first: 2019-08-15, 2019/8/15.
  { re: /(?<!\d)((?:19|20)\d\d)([/\-.])(\d{1,2})\2(\d{1,2})(?!\d)/g, ok: (m) => validMonth(m[3]) && validDay(m[4]) },
  // Financial year: 2024-25, 2024/2025.
  { re: /(?<!\d)(?:19|20)\d\d\s*[-–/]\s*(?:(?:19|20)\d\d|\d\d)(?!\d)/g },
];

/** Registration number: a year, an optional separator, five digits (B/2019/04821, B 2019 04821, B201904821). */
const REGNO = /(?<!\d)(?:19|20)\d\d[\s/\-.]*\d{5}(?!\d)/g;

function spansOf(re: RegExp, norm: string, ok?: (m: RegExpExecArray) => boolean): [number, number][] {
  const spans: [number, number][] = [];
  re.lastIndex = 0;
  for (let m = re.exec(norm); m; m = re.exec(norm)) if (!ok || ok(m)) spans.push([m.index, m.index + m[0].length]);
  return spans;
}

/** Verhoeff's multiplication table (the dihedral group D5) and its permutation table. */
const VERHOEFF_MULTIPLY = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1], [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_PERMUTE = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1], [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];

/** The Verhoeff check that every Aadhaar number passes. */
export function verhoeffValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let c = 0;
  const rev = digits.split('').reverse().map(Number);
  for (let i = 0; i < rev.length; i++) c = VERHOEFF_MULTIPLY[c][VERHOEFF_PERMUTE[i % 8][rev[i]]];
  return c === 0;
}

/** An Aadhaar (12 digits, first 2 to 9, passes Verhoeff) or a mobile (10 digits, first 6 to 9, maybe after 0 or 91). */
export function looksPrivate(digits: string): boolean {
  if (/^(?:0|91)?[6-9]\d{9}$/.test(digits)) return true;
  return /^[2-9]\d{11}$/.test(digits) && verhoeffValid(digits);
}

/**
 * True when the field asked right now takes long numbers (a 12-digit property number, say), so only Aadhaar- and
 * mobile-shaped numbers are hidden. The answer comes from the skill pack, never from a flag the browser sends.
 */
export function longNumbersAllowed(skillId: string | null | undefined, fieldId: string | null | undefined): boolean {
  return !!getSkill(skillId ?? null)?.fields.find((f) => f.id === fieldId)?.allowLongNumbers;
}

/** One piece of the sentence (PIECES), with what it says about digits. */
interface Piece {
  start: number;
  end: number;
  /** How many digits the piece stands for: the group's length, 1 for a digit word, 0 otherwise. */
  digits: number;
  /** 2 for "double", 3 for "triple", else 0. */
  repeat: number;
  /** A word that names a month. */
  month: boolean;
  /** The ASCII digits the piece stands for, if it is a number. */
  value: string;
}

export interface Masked {
  text: string;
  /** True when a number was hidden here, or had already been hidden (for example by the server's speech route). */
  masked: boolean;
}

/**
 * Hides every number of 10 or more digits: Gujarati, Devanagari and ASCII digits, spoken digit words in all three
 * languages ("nine eight seven..."), and groups split by spaces, dashes or commas all count towards one number.
 * Dates (15/08/2019, a number next to a month name), registration numbers (B/2019/04821) and financial years
 * (2024-25) are recognised first and never counted, so "B 2019 04821 15 August 2019" stays as it is.
 */
export function maskPrivateNumbers(input: string, opts: { allowLong?: boolean } = {}): Masked {
  const text = input.normalize('NFC');
  const norm = normalizeDigits(text); // same length as text: each Indian digit becomes one ASCII digit
  const kept = KEEP.flatMap(({ re, ok }) => spansOf(re, norm, ok));
  const pieces: Piece[] = [];
  for (const m of norm.matchAll(PIECES)) {
    const w = m[0];
    const low = w.toLowerCase();
    const start = m.index ?? 0;
    const end = start + w.length;
    const inKept = kept.some(([a, b]) => start >= a && end <= b);
    const digits = inKept ? 0 : /^\p{Nd}+$/u.test(w) ? w.length : WORD_DIGITS[low] !== undefined || WORD_DIGITS[w] !== undefined ? 1 : 0;
    const value = /^\p{Nd}+$/u.test(w) ? w : WORD_DIGITS[low] ?? WORD_DIGITS[w] ?? '';
    pieces.push({ start, end, digits, repeat: REPEAT[low] ?? REPEAT[w] ?? 0, month: /\p{L}/u.test(w) && monthFromToken(w) > 0, value });
  }
  // A number written next to a month name is part of a date: "15 August", "August 2019", "15th August".
  const near = (k: number, dir: 1 | -1): Piece | undefined => {
    let j = k + dir;
    let edge = dir === 1 ? pieces[k].end : pieces[k].start;
    const o = pieces[j];
    if (dir === 1 && o && o.start === edge && ORDINAL.has(norm.slice(o.start, o.end).toLowerCase())) {
      edge = o.end;
      j += 1;
    }
    const t = pieces[j];
    if (!t) return undefined;
    return /^[\s,.]*$/.test(dir === 1 ? norm.slice(edge, t.start) : norm.slice(t.end, edge)) ? t : undefined;
  };
  for (let k = 0; k < pieces.length; k++) {
    if (/^\p{Nd}+$/u.test(norm.slice(pieces[k].start, pieces[k].end)) && (near(k, 1)?.month || near(k, -1)?.month)) pieces[k].digits = 0;
  }

  const linked = (a: number, b: number) => joins(norm.slice(pieces[a].end, pieces[b].start));
  // A registration number shape is kept only when it stands alone: "2019 98765 43210" is a year and a mobile number.
  // A neighbour that is a long number on its own ("B 2019 04821 9876543210") is hidden by itself, so it does not count.
  for (const [a, b] of spansOf(REGNO, norm)) {
    if (kept.some(([x, y]) => a < y && x < b)) continue; // shares digits with a date
    const inside = pieces.map((t, k) => (t.start >= a && t.end <= b ? k : -1)).filter((k) => k >= 0);
    const first = inside[0];
    const last = inside[inside.length - 1];
    const short = (k: number) => pieces[k] && pieces[k].digits > 0 && pieces[k].digits < PRIVATE_MIN_DIGITS;
    if ((first > 0 && short(first - 1) && linked(first - 1, first)) || (short(last + 1) && linked(last, last + 1))) continue;
    for (const k of inside) pieces[k].digits = 0;
  }
  const numeric = (k: number): boolean =>
    k < pieces.length && (pieces[k].digits > 0 || (pieces[k].repeat > 0 && k + 1 < pieces.length && pieces[k + 1].digits > 0 && linked(k, k + 1)));

  const spans: [number, number][] = [];
  for (let k = 0; k < pieces.length; k++) {
    if (!numeric(k)) continue;
    const first = k;
    let count = 0;
    let digits = '';
    for (;;) {
      const t = pieces[k];
      count += t.digits > 0 ? t.digits : t.repeat - 1;
      digits += t.digits > 0 ? t.value : (pieces[k + 1]?.value[0] ?? '').repeat(t.repeat - 1);
      if (numeric(k + 1) && linked(k, k + 1)) k++;
      else break;
    }
    // A field that takes long numbers keeps them, except ones shaped like an Aadhaar or a mobile number.
    if (count >= PRIVATE_MIN_DIGITS && (!opts.allowLong || looksPrivate(digits))) spans.push([pieces[first].start, pieces[k].end]);
  }
  let out = text;
  for (const [a, b] of spans.reverse()) out = out.slice(0, a) + MASK + out.slice(b);
  return { text: out, masked: spans.length > 0 || text.includes(MASK) };
}

/** True when the session holds something the person said about themselves: an answer, a value waiting for a yes, or one heard early. */
export function hasPersonalData(s: Session): boolean {
  return Object.keys(s.answers).length > 0 || !!s.pending || Object.keys(s.prefill ?? {}).length > 0;
}

/** A field whose value comes from the keypad only: never listened for, never sent to a model. */
export function keypadOnly(f: SkillField | null | undefined): boolean {
  return !!f && (f.sensitive === true || f.input === 'keypad');
}

/**
 * Watches for inactivity. `poke()` on every interaction; `check()` from a timer calls `onIdle` once when `ms` have passed.
 * Time comes from a clock, not from the timer, so a throttled background tab or a sleeping tablet still wipes on time.
 */
export function createIdleWatch(ms: number, onIdle: () => void, now: () => number = Date.now) {
  let last = now();
  let fired = false;
  return {
    poke(): void {
      last = now();
      fired = false;
    },
    check(): void {
      if (fired || now() - last < ms) return;
      fired = true;
      onIdle();
    },
  };
}
