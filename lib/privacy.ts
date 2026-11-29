import { normalizeDigits, WORD_DIGITS } from './parsers';
import type { Session, SkillField } from './types';

/**
 * Privacy guards (design D2 and D9). Pure functions, used by the browser and the server alike.
 * Aadhaar, mobile and account numbers are typed on the keypad only. A number of that shape said aloud, or typed into
 * the text box, is hidden before it is shown, sent to a model or kept anywhere.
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

/** A word, or a group of digits in any script. */
const TOKEN = /[\p{L}\p{M}]+|\p{Nd}+/gu;

/** True when only spaces, dashes, slashes, brackets, plus signs, commas, or a dot inside a number sit between two groups. */
function joins(gap: string): boolean {
  for (let n = 0; n < gap.length; n++) {
    const c = gap[n];
    if (c === '.') {
      if (/\s/.test(gap[n + 1] ?? '')) return false; // the end of a sentence, not a separator
      continue;
    }
    if (!/[\s\p{Pd}/()+,]/u.test(c)) return false;
  }
  return true;
}

interface Tok {
  start: number;
  end: number;
  /** How many digits the token stands for: the group's length, 1 for a digit word, 0 otherwise. */
  digits: number;
  /** 2 for "double", 3 for "triple", else 0. */
  repeat: number;
}

export interface Masked {
  text: string;
  /** True when a number was hidden here, or had already been hidden (for example by the server's speech route). */
  masked: boolean;
}

/**
 * Hides every number of 10 or more digits: Gujarati, Devanagari and ASCII digits, spoken digit words in all three
 * languages ("nine eight seven..."), and groups split by spaces, dashes or commas all count towards one number.
 */
export function maskPrivateNumbers(input: string): Masked {
  const text = input.normalize('NFC');
  const norm = normalizeDigits(text); // same length as text: each Indian digit becomes one ASCII digit
  const toks: Tok[] = [];
  for (const m of norm.matchAll(TOKEN)) {
    const w = m[0];
    const low = w.toLowerCase();
    const start = m.index ?? 0;
    const digits = /^\p{Nd}+$/u.test(w) ? w.length : WORD_DIGITS[low] !== undefined || WORD_DIGITS[w] !== undefined ? 1 : 0;
    toks.push({ start, end: start + w.length, digits, repeat: REPEAT[low] ?? REPEAT[w] ?? 0 });
  }
  const linked = (a: number, b: number) => joins(norm.slice(toks[a].end, toks[b].start));
  const numeric = (k: number): boolean =>
    k < toks.length && (toks[k].digits > 0 || (toks[k].repeat > 0 && k + 1 < toks.length && toks[k + 1].digits > 0 && linked(k, k + 1)));

  const spans: [number, number][] = [];
  for (let k = 0; k < toks.length; k++) {
    if (!numeric(k)) continue;
    const first = k;
    let count = 0;
    for (;;) {
      count += toks[k].digits > 0 ? toks[k].digits : toks[k].repeat - 1;
      if (numeric(k + 1) && linked(k, k + 1)) k++;
      else break;
    }
    if (count >= PRIVATE_MIN_DIGITS) spans.push([toks[first].start, toks[k].end]);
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
