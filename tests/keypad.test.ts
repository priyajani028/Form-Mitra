import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  KEY_DELETE, KEY_TO_LETTERS, KEY_TO_NUMBERS, keypadClean, keypadEdit, keypadExample, keypadFirstView, keypadRows, keypadSpec,
  keypadStroke, keypadViewAt, type KeypadSpec,
} from '../lib/keypad';
import { keypadOnly } from '../lib/privacy';
import { SKILLS } from '../lib/skills';
import type { Lang, SkillField } from '../lib/types';

const regno = SKILLS.flatMap((s) => s.fields).find((f) => f.id === 'reg_no')!;
const tenement = SKILLS.flatMap((s) => s.fields).find((f) => f.id === 'tenement_no')!;
// Aadhaar or mobile: a private number, digits only.
const aadhaar: SkillField = { ...tenement, id: 'aadhaar', sensitive: true, input: 'keypad' };
const field = (over: Partial<SkillField>): SkillField => ({ ...tenement, ...over });
const NUMBERS: KeypadSpec = { letters: false, symbols: [] };
const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

describe('keypadSpec: letters and separators come from the field', () => {
  it("gives a registration number all the letters and the slash its pattern uses", () => {
    expect(regno.pattern).toBe('^[A-Z]/\\d{4}/\\d{5}$');
    expect(keypadSpec(regno)).toEqual({ letters: true, symbols: ['/'] });
  });
  it('keeps the number pad alone for private numbers and digit fields', () => {
    expect(keypadSpec(aadhaar)).toEqual(NUMBERS);
    expect(keypadSpec(tenement)).toEqual(NUMBERS);
    expect(keypadSpec(field({ type: 'amount' }))).toEqual(NUMBERS);
    expect(keypadSpec(field({ pattern: '^\\d{12}$' }))).toEqual(NUMBERS);
    expect(keypadSpec(field({ pattern: '^[6-9]\\d{9}$' }))).toEqual(NUMBERS);
    expect(keypadSpec(null)).toEqual(NUMBERS);
  });
  it('reads letters and separators from any pattern', () => {
    expect(keypadSpec(field({ pattern: '^[A-Z]{2}-\\d{4}$' }))).toEqual({ letters: true, symbols: ['-'] });
    expect(keypadSpec(field({ pattern: '^[0-9-]+$' }))).toEqual({ letters: false, symbols: ['-'] });
    expect(keypadSpec(field({ pattern: '^\\d+[\\/\\-]\\d+$' }))).toEqual({ letters: false, symbols: ['/', '-'] });
    expect(keypadSpec(field({ pattern: '^(?:[a-z]+)\\/\\d{2}$' }))).toEqual({ letters: true, symbols: ['/'] });
    expect(keypadSpec(field({ pattern: '^\\w{6}$' }))).toEqual({ letters: true, symbols: [] });
    expect(keypadSpec(field({ pattern: '^GJ\\d{2}$' }))).toEqual({ letters: true, symbols: [] });
    expect(keypadSpec(field({ pattern: '^.+$' }))).toEqual({ letters: true, symbols: ['/', '-'] });
    expect(keypadSpec(field({ pattern: '^\\d{4}(?:\\s\\d{4}){2}$' }))).toEqual(NUMBERS);
  });
  it('falls back on the type when a field has no pattern, and never throws on a broken one', () => {
    expect(keypadSpec({ ...regno, pattern: undefined })).toEqual({ letters: true, symbols: ['/', '-'] });
    expect(keypadSpec(field({ type: 'text', input: 'keypad' }))).toEqual({ letters: true, symbols: ['/', '-'] });
    expect(keypadSpec(field({ type: 'date' }))).toEqual({ letters: false, symbols: ['/', '-'] });
    expect(() => keypadSpec(field({ pattern: '([' }))).not.toThrow();
  });
});

describe('keypadRows', () => {
  it('keeps the number pad for a digits-only field: 1 to 9, then 0 and delete', () => {
    expect(keypadRows(NUMBERS, 'numbers').flat()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', KEY_DELETE]);
    // There is no letters view to switch to.
    expect(keypadRows(NUMBERS, 'letters')).toEqual(keypadRows(NUMBERS, 'numbers'));
  });
  it('gives a field that takes letters every letter, A to Z, seven to a row', () => {
    const spec = keypadSpec(regno);
    const rows = keypadRows(spec, 'letters');
    expect(rows.slice(0, 4).map((r) => r.length)).toEqual([7, 7, 7, 7]);
    expect(rows.flat().filter((k) => /^[A-Z]$/.test(k))).toEqual(LETTERS);
    expect(rows[3][0]).toBe(KEY_TO_NUMBERS);
    expect(rows[3][6]).toBe(KEY_DELETE);
  });
  it('switches views from the bottom-left key, keeps delete bottom-right, and the separators in a last row of both', () => {
    const spec = keypadSpec(regno);
    const nums = keypadRows(spec, 'numbers');
    expect(nums.slice(0, 4).flat()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', KEY_TO_LETTERS, '0', KEY_DELETE]);
    expect(nums[4]).toEqual(['/']);
    expect(keypadRows(spec, 'letters')[4]).toEqual(['/']);
    // Both views have the same number of rows, so the keypad keeps its height.
    expect(nums.length).toBe(keypadRows(spec, 'letters').length);
  });
  it('opens on the letters when the example starts with one', () => {
    const spec = keypadSpec(regno);
    expect(keypadFirstView(spec, 'B/2019/04821')).toBe('letters');
    expect(keypadFirstView(spec, '2019/04821')).toBe('numbers');
    expect(keypadFirstView(spec, '')).toBe('numbers');
    expect(keypadFirstView(NUMBERS, 'B/2019/04821')).toBe('numbers');
  });
  it('follows the example after a key: the digits come up after the "B" of B/2019/04821', () => {
    const spec = keypadSpec(regno);
    const ex = 'B/2019/04821';
    expect(keypadViewAt(spec, ex, 0)).toBe('letters');
    // After "B" the example has "/": in both views, so the numbers come up for the digits after it.
    expect(keypadViewAt(spec, ex, 1)).toBe('numbers');
    expect(keypadViewAt(spec, ex, 2)).toBe('numbers');
    expect(keypadViewAt(spec, ex, 6)).toBe('numbers');
    // Past the example's end, or with no example, it says nothing: the view stays as it is.
    expect(keypadViewAt(spec, ex, 12)).toBeNull();
    expect(keypadViewAt(spec, '', 1)).toBeNull();
    expect(keypadViewAt(spec, ex, -1)).toBeNull();
  });
  it('goes back to the letters where the example has another letter, and never leaves the numbers of a digits-only field', () => {
    const spec = keypadSpec(field({ pattern: '^[A-Z]{2}-\\d{2}-[A-Z]$' }));
    const ex = 'GJ-01-A';
    expect([0, 1, 2, 3, 4, 5, 6].map((c) => keypadViewAt(spec, ex, c))).toEqual(['letters', 'letters', 'numbers', 'numbers', 'numbers', 'numbers', 'letters']);
    expect(keypadViewAt(spec, 'gj-01-a', 1)).toBe('letters');
    expect(keypadViewAt(NUMBERS, 'B/2019/04821', 0)).toBe('numbers');
    expect(keypadViewAt(NUMBERS, '', 3)).toBe('numbers');
  });
});

describe('typing on the keypad', () => {
  const reg = keypadSpec(regno);
  const num = keypadSpec(aadhaar);
  it('takes capitals, any script of digits, and only what the field allows', () => {
    expect(keypadClean(reg, 'b/2019/04821')).toBe('B/2019/04821');
    expect(keypadClean(reg, 'B 2019 04821')).toBe('B201904821');
    expect(keypadClean(reg, 'બ/૨૦૧૯/०४८२१')).toBe('/2019/04821');
    expect(keypadClean(num, '1234 5678 9012')).toBe('123456789012');
    expect(keypadClean(num, '+91 98765-43210')).toBe('919876543210');
    expect(keypadClean(num, 'B/2019')).toBe('2019');
    expect(keypadClean(keypadSpec(field({ pattern: '^[0-9-]+$' })), '12–34')).toBe('12-34');
  });
  it('puts a key at the caret, or over the selection', () => {
    expect(keypadEdit(reg, '', [0, 0], 'B')).toEqual({ value: 'B', caret: 1 });
    expect(keypadEdit(reg, 'B/2019', [6, 6], '/')).toEqual({ value: 'B/2019/', caret: 7 });
    expect(keypadEdit(reg, 'B/219', [3, 3], '0')).toEqual({ value: 'B/2019', caret: 4 });
    expect(keypadEdit(reg, 'X/2019', [0, 1], 'b')).toEqual({ value: 'B/2019', caret: 1 });
    expect(keypadEdit(reg, 'B/2019', [6, 2], '1999')).toEqual({ value: 'B/1999', caret: 6 });
    expect(keypadEdit(num, '98', [2, 2], 'x')).toEqual({ value: '98', caret: 2 });
    expect(keypadEdit(num, '98', [9, 9], '7')).toEqual({ value: '987', caret: 3 });
  });
  it('deletes before the caret, or the selection', () => {
    expect(keypadEdit(reg, 'B/2019', [6, 6], KEY_DELETE)).toEqual({ value: 'B/201', caret: 5 });
    expect(keypadEdit(reg, 'B/2019', [2, 2], KEY_DELETE)).toEqual({ value: 'B2019', caret: 1 });
    expect(keypadEdit(reg, 'B/2019', [0, 0], KEY_DELETE)).toEqual({ value: 'B/2019', caret: 0 });
    expect(keypadEdit(reg, 'B/2019', [1, 6], KEY_DELETE)).toEqual({ value: 'B', caret: 1 });
    expect(keypadEdit(reg, '', [0, 0], KEY_DELETE)).toEqual({ value: '', caret: 0 });
  });
});

describe("keypadStroke: a laptop's keys on the keypad", () => {
  const reg = keypadSpec(regno);
  const num = keypadSpec(aadhaar);
  it('types digits, letters where the field takes them, and its separators', () => {
    expect(keypadStroke(reg, { key: '4' })).toEqual({ kind: 'insert', text: '4' });
    expect(keypadStroke(reg, { key: 'b' })).toEqual({ kind: 'insert', text: 'B' });
    expect(keypadStroke(reg, { key: 'B' })).toEqual({ kind: 'insert', text: 'B' });
    expect(keypadStroke(reg, { key: '/' })).toEqual({ kind: 'insert', text: '/' });
    expect(keypadStroke(num, { key: '૫' })).toEqual({ kind: 'insert', text: '5' });
  });
  it('refuses what the field does not take: a letter in a private number, a space, a separator it does not use', () => {
    expect(keypadStroke(num, { key: 'b' })).toEqual({ kind: 'refuse' });
    expect(keypadStroke(num, { key: '/' })).toEqual({ kind: 'refuse' });
    expect(keypadStroke(reg, { key: ' ' })).toEqual({ kind: 'refuse' });
    expect(keypadStroke(reg, { key: '-' })).toEqual({ kind: 'refuse' });
  });
  it('sends on Enter and deletes on Backspace', () => {
    expect(keypadStroke(num, { key: 'Enter' })).toEqual({ kind: 'send' });
    expect(keypadStroke(num, { key: 'Backspace' })).toEqual({ kind: 'delete' });
  });
  it('leaves shortcuts, IME input and keys that do not type to the browser (Escape still closes the keypad)', () => {
    expect(keypadStroke(reg, { key: 'v', metaKey: true })).toBeNull();
    expect(keypadStroke(reg, { key: 'v', ctrlKey: true })).toBeNull();
    expect(keypadStroke(reg, { key: 'a', ctrlKey: true })).toBeNull();
    expect(keypadStroke(reg, { key: '2', altKey: true })).toBeNull();
    expect(keypadStroke(reg, { key: 'b', isComposing: true })).toBeNull();
    for (const key of ['Escape', 'Tab', 'ArrowLeft', 'Delete', 'Shift', 'F5', 'Unidentified']) expect(keypadStroke(reg, { key }), key).toBeNull();
  });
});

describe('keypad comes from the field, not from code', () => {
  it("reads the example from the field's exampleKey, and shows none when a pack gives none", () => {
    expect(regno.exampleKey).toBe('field.reg_no.example');
    expect(keypadExample('gu', regno)).toBe('B/2019/04821');
    expect(keypadExample('en', { ...regno, exampleKey: undefined })).toBe('');
    expect(keypadExample('en', null)).toBe('');
  });

  it('has an example in every language for every field the keypad is shown for, and the keypad can type it', () => {
    for (const sk of SKILLS) {
      for (const f of sk.fields.filter((x) => x.type === 'regno' || keypadOnly(x))) {
        for (const lang of ['gu', 'hi', 'en'] as Lang[]) {
          const ex = keypadExample(lang, f);
          expect(ex, `${sk.id}.${f.id} ${lang}`).not.toBe('');
          expect(keypadClean(keypadSpec(f), ex), `${sk.id}.${f.id} ${lang}`).toBe(ex);
          if (f.pattern) expect(new RegExp(f.pattern).test(ex), `${sk.id}.${f.id} ${lang}`).toBe(true);
        }
      }
    }
  });

  it('keeps form-specific examples out of the keypad component, and never brings up the phone keyboard', () => {
    const src = readFileSync(new URL('../components/Keypad.tsx', import.meta.url), 'utf8');
    expect(src).not.toContain('B/2019/04821');
    expect(src).not.toMatch(/'B'/);
    // The display is a real text box, so a laptop's keyboard types into it; on a phone it shows no keyboard of its own.
    expect(src).toMatch(/<input[^>]*className="kdisplay"[\s\S]*?inputMode="none"/);
  });
});
