import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { keypadExample, keypadKeys } from '../lib/keypad';
import { keypadOnly } from '../lib/privacy';
import { SKILLS } from '../lib/skills';
import type { Lang } from '../lib/types';

const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

describe('keypad comes from the field, not from code', () => {
  it('takes letter keys from the example', () => {
    expect(keypadKeys('B/2019/04821')).toEqual([...digits, 'B', '0', '⌫']);
    expect(keypadKeys('12345')).toEqual([...digits, '', '0', '⌫']);
    expect(keypadKeys('')).toEqual([...digits, '', '0', '⌫']);
    expect(keypadKeys('ab-12-cd')).toEqual([...digits, 'A', 'B', 'C', 'D', '0', '⌫']);
    expect(keypadKeys('A/12/B')).toEqual([...digits, 'A', '', '', 'B', '0', '⌫']);
  });

  it("reads the example from the field's exampleKey, and shows none when a pack gives none", () => {
    const regno = SKILLS.flatMap((s) => s.fields).find((f) => f.id === 'reg_no')!;
    expect(regno.exampleKey).toBe('field.reg_no.example');
    expect(keypadExample('gu', regno)).toBe('B/2019/04821');
    expect(keypadExample('en', { ...regno, exampleKey: undefined })).toBe('');
    expect(keypadExample('en', null)).toBe('');
  });

  it('has an example in every language for every field the keypad is shown for', () => {
    for (const sk of SKILLS) {
      for (const f of sk.fields.filter((x) => x.type === 'regno' || keypadOnly(x))) {
        for (const lang of ['gu', 'hi', 'en'] as Lang[]) expect(keypadExample(lang, f), `${sk.id}.${f.id} ${lang}`).not.toBe('');
      }
    }
  });

  it('keeps form-specific examples out of the keypad component', () => {
    const src = readFileSync(new URL('../components/Widgets.tsx', import.meta.url), 'utf8');
    const keypad = src.slice(src.indexOf('export function Keypad'));
    expect(keypad).not.toContain('B/2019/04821');
    expect(keypad).not.toMatch(/'B'/);
  });
});
