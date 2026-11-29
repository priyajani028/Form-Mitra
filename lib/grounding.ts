import type { FieldType } from './types';
import { monthFromToken, normalizeDigits, parseByType, WORD_DIGITS } from './parsers';
import { toLatin } from './speller';

/**
 * Is a value the model copied out really in what the person said? A model can invent a value ("I don't remember the
 * number" -> "B/2019/04821"), so a value it gives is used only when it is grounded in the sentence; otherwise the
 * engine parses the sentence itself, as with no model. Plain code, no model.
 */

/** Words and digit groups, with digits in any script made ASCII, and letters split from digits ("B2019" -> "b", "2019"). */
function tokensOf(text: string): string[] {
  return normalizeDigits(text)
    .normalize('NFC')
    .toLowerCase()
    .replace(/([\p{L}\p{M}])(?=\d)/gu, '$1 ')
    .replace(/(\d)(?=\p{L})/gu, '$1 ')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
}

/** The digits a text says, in order: written digits in any script and spoken digit words ("nine eight", "નવ આઠ"). */
export function digitsSaid(text: string): string {
  return tokensOf(text)
    .map((tk) => (/^\d+$/.test(tk) ? tk : WORD_DIGITS[tk] ?? ''))
    .join('');
}

/** A word's spelling in Latin letters, loosely: case, script (via the speller) and doubled letters do not matter ("આરવ" = "Arav" = "AARAV"). */
function looseKey(word: string): string {
  return toLatin(word).toLowerCase().replace(/[^a-z]/g, '').replace(/(.)\1+/g, '$1');
}

/** Every word of the value is in the sentence, in any script; a word may also be two said words run together ("Mahendra bhai"). */
function wordsGrounded(value: string, said: string): boolean {
  const saidWords = said.normalize('NFC').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  const keys = saidWords.map(looseKey);
  const joined = keys.join('');
  const words = value.normalize('NFC').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  return words.length > 0 && words.every((w) => {
    if (saidWords.includes(w)) return true;
    const k = looseKey(w);
    return k.length > 0 && (keys.includes(k) || (k.length >= 3 && joined.includes(k)));
  });
}

/** The value's day, month and year were all said (as numbers or a month name), or the sentence gives the same date. */
function dateGrounded(value: string, said: string): boolean {
  const iso = parseByType('date', value)?.value;
  if (!iso) return false;
  if (parseByType('date', said)?.value === iso) return true;
  const [y, m, d] = iso.split('-').map(Number);
  const toks = tokensOf(said);
  const nums = toks.filter((tk) => /^\d+$/.test(tk)).map(Number);
  const year = nums.includes(y) || toks.includes(String(y).slice(2));
  const month = nums.includes(m) || toks.some((tk) => monthFromToken(tk) === m);
  return year && month && nums.includes(d);
}

/** True when `value`, given by the model for a field of `type`, is grounded in the sentence `said`. */
export function groundedIn(type: FieldType, value: string, said: string): boolean {
  if (!value.trim()) return false;
  switch (type) {
    case 'regno':
    case 'digits': {
      const d = digitsSaid(value);
      return d.length > 0 && digitsSaid(said).includes(d);
    }
    case 'amount': {
      const d = digitsSaid(value);
      if (d && digitsSaid(said).includes(d)) return true;
      // "120000" for "1 lakh 20 thousand": the same amount when both are parsed.
      const a = parseByType('amount', value)?.value;
      return !!a && parseByType('amount', said)?.value === a;
    }
    case 'date':
      return dateGrounded(value, said);
    default:
      return wordsGrounded(value, said);
  }
}
