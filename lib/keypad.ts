import type { FieldType, Lang, SkillField } from './types';
import { t } from './i18n';
import { normalizeDigits } from './parsers';

/**
 * The on-screen keypad (components/Keypad.tsx), shown for a registration number or a private number: which keys it has,
 * and how a key, a physical keystroke or a paste changes what is typed. Everything comes from the field (its type, its
 * pattern, its example), never from code for one form.
 */

/** The example shown on the keypad for a field: the text its pack names in `exampleKey`, or '' when it names none. */
export function keypadExample(lang: Lang, field: SkillField | null | undefined): string {
  return field?.exampleKey ? t(lang, field.exampleKey) : '';
}

/** What the keypad offers for a field. */
export interface KeypadSpec {
  /** The field's values may hold letters: the keypad then has a letters view (A to Z) beside the numbers. */
  letters: boolean;
  /** The separators its values use, of '/' and '-'. */
  symbols: string[];
}

export type KeypadView = 'letters' | 'numbers';

/** Keys that do something other than type their label. */
export const KEY_DELETE = '⌫';
export const KEY_TO_LETTERS = 'ABC';
export const KEY_TO_NUMBERS = '123';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SYMBOLS = ['/', '-'];

/** With no pattern, what a field of each type may hold. Digits and amounts are numbers only: a letter there is a mistake. */
const BY_TYPE: Record<FieldType, KeypadSpec> = {
  regno: { letters: true, symbols: SYMBOLS },
  text: { letters: true, symbols: SYMBOLS },
  person_name: { letters: true, symbols: [] },
  date: { letters: false, symbols: SYMBOLS },
  digits: { letters: false, symbols: [] },
  amount: { letters: false, symbols: [] },
};

/**
 * The single characters each part of a regular expression can match: an escape (\d, \w, \/), a class ([A-Z], [\d-]), a
 * dot, or a literal. Groups, alternation, anchors and counts are skipped. A pattern that cannot be read gives an empty list.
 */
function patternAtoms(pattern: string): RegExp[] {
  const atoms: RegExp[] = [];
  const add = (src: string) => {
    try {
      atoms.push(new RegExp(`^(?:${src})$`, /\\[pP]\{/.test(src) ? 'u' : ''));
    } catch {
      /* not a single character: skipped */
    }
  };
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') {
      const n = pattern[i + 1] ?? '';
      if ((n === 'p' || n === 'P') && pattern[i + 2] === '{') {
        const end = pattern.indexOf('}', i);
        add(pattern.slice(i, end + 1));
        i = end;
      } else if (n === 'u' || n === 'x') {
        const len = n === 'u' ? 4 : 2;
        add(pattern.slice(i, i + 2 + len));
        i += 1 + len;
      } else {
        if (n !== 'b' && n !== 'B') add(`\\${n}`);
        i += 1;
      }
    } else if (c === '[') {
      let j = i + 1;
      if (pattern[j] === '^') j++;
      if (pattern[j] === ']') j++;
      while (j < pattern.length && pattern[j] !== ']') j += pattern[j] === '\\' ? 2 : 1;
      add(pattern.slice(i, j + 1));
      i = j;
    } else if (c === '{') {
      const end = pattern.indexOf('}', i);
      if (end > 0 && /^\{\d*,?\d*\}$/.test(pattern.slice(i, end + 1))) i = end;
      else add('\\{');
    } else if (c === '(') {
      // (?: (?= (?! (?<= (?<! (?<name>
      const m = /^\(\?(?::|=|!|<=|<!|<[A-Za-z_]\w*>)?/.exec(pattern.slice(i));
      if (m) i += m[0].length - 1;
    } else if (!')|^$?*+'.includes(c)) {
      add(c === '.' ? '.' : c.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&'));
    }
  }
  return atoms;
}

/**
 * The keypad for a field: letters when its values can hold one (a registration number, or any pattern that allows a letter),
 * and the separators its pattern uses. Aadhaar, mobile and other digit fields get the number pad alone.
 */
export function keypadSpec(field: SkillField | null | undefined): KeypadSpec {
  if (field?.pattern) {
    const atoms = patternAtoms(field.pattern);
    const can = (ch: string) => atoms.some((a) => a.test(ch));
    return { letters: [...LETTERS, ...LETTERS.toLowerCase()].some(can), symbols: SYMBOLS.filter(can) };
  }
  return field ? BY_TYPE[field.type] ?? BY_TYPE.digits : BY_TYPE.digits;
}

/**
 * The keys, row by row. Numbers: the phone pad, with the letters key bottom-left when the field takes letters. Letters: A to
 * Z seven to a row, the numbers key bottom-left. ⌫ is bottom-right in both, and the field's separators make a last row in
 * both, so the keypad keeps its height when the view changes. '' is an empty cell.
 */
export function keypadRows(spec: KeypadSpec, view: KeypadView): string[][] {
  const sym = spec.symbols.length ? [spec.symbols] : [];
  if (view === 'letters' && spec.letters) {
    return [[...'ABCDEFG'], [...'HIJKLMN'], [...'OPQRSTU'], [KEY_TO_NUMBERS, ...'VWXYZ', KEY_DELETE], ...sym];
  }
  return [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], [spec.letters ? KEY_TO_LETTERS : '', '0', KEY_DELETE], ...sym];
}

/** The view the keypad opens on: letters when the field's example starts with one (B/2019/04821), else numbers. */
export function keypadFirstView(spec: KeypadSpec, example: string): KeypadView {
  return keypadViewAt(spec, example, 0) ?? 'numbers';
}

/**
 * The view the next key is on, going by the field's example: after a key tapped on the screen, letters when the example has a
 * letter at the caret, numbers when it has anything else (B/2019/04821: after "B" the numbers, as the slash is in both
 * views). Null when the example says nothing there (none, or the caret is past its end): the view stays as it is.
 */
export function keypadViewAt(spec: KeypadSpec, example: string, caret: number): KeypadView | null {
  if (!spec.letters) return 'numbers';
  const ch = caret >= 0 ? example[caret] : undefined;
  if (!ch) return null;
  return /[A-Za-z]/.test(ch) ? 'letters' : 'numbers';
}

/**
 * Text as the keypad takes it: Gujarati and Devanagari digits as 0 to 9, letters in capitals, any dash as '-', and only
 * what the field allows (a pasted "1234 5678 9012" gives 123456789012; "b/2019/04821" gives B/2019/04821).
 */
export function keypadClean(spec: KeypadSpec, text: string): string {
  let out = '';
  for (const raw of normalizeDigits(text).toUpperCase()) {
    const ch = /\p{Pd}/u.test(raw) ? '-' : raw;
    if (/[0-9]/.test(ch) || (spec.letters && LETTERS.includes(ch)) || spec.symbols.includes(ch)) out += ch;
  }
  return out;
}

/** What is typed after a key, a keystroke or a paste: `sel` is the selection [start, end), replaced by the input. */
export function keypadEdit(spec: KeypadSpec, value: string, sel: [number, number], input: string): { value: string; caret: number } {
  const start = Math.max(0, Math.min(sel[0], sel[1], value.length));
  const end = Math.min(value.length, Math.max(sel[0], sel[1]));
  if (input === KEY_DELETE) {
    if (end > start) return { value: value.slice(0, start) + value.slice(end), caret: start };
    if (start === 0) return { value, caret: 0 };
    return { value: value.slice(0, start - 1) + value.slice(start), caret: start - 1 };
  }
  const add = keypadClean(spec, input);
  if (!add) return { value, caret: end };
  return { value: value.slice(0, start) + add + value.slice(end), caret: start + add.length };
}

/** A physical keystroke on the keypad: type a character, delete, send, or refuse one the field does not take. */
export type KeypadStroke = { kind: 'insert'; text: string } | { kind: 'delete' } | { kind: 'send' } | { kind: 'refuse' };

/**
 * What a keystroke does on the keypad, or null when the browser keeps it: shortcuts (copy, paste, select all), IME input,
 * and keys that do not type (Tab, the arrows, Escape, which closes the keypad).
 */
export function keypadStroke(
  spec: KeypadSpec,
  e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; isComposing?: boolean },
): KeypadStroke | null {
  if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return null;
  if (e.key === 'Enter') return { kind: 'send' };
  if (e.key === 'Backspace') return { kind: 'delete' };
  if ([...e.key].length !== 1) return null;
  const text = keypadClean(spec, e.key);
  return text ? { kind: 'insert', text } : { kind: 'refuse' };
}
