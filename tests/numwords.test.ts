import { describe, expect, it } from 'vitest';
import { monthFromToken, parseAmount, parseDate, parseRegNo } from '../lib/parsers';
import { wordsToDigits } from '../lib/numwords';
import { groundedIn } from '../lib/grounding';
import { newSession } from '../lib/engine';
import { prepareTurn } from '../lib/turn';
import { localInterpret } from '../lib/intents';
import { expectsYesNo, skillOf, step } from '../lib/engine';
import { getSkill } from '../lib/skills';
import type { Out, Session } from '../lib/types';

/** Dates said in words, the way people say them, in English, Hindi and Gujarati (native script or Latin letters). */

const SPOKEN = [
  'Pandar August, two thousand nineteen',
  'fifteen August twenty nineteen',
  'પંદર ઓગસ્ટ બે હજાર ઓગણીસ',
  'पंद्रह अगस्त दो हज़ार उन्नीस',
  'पंद्रह अगस्त दो हजार उन्नीस',
  'pandrah august do hazaar unnis',
  'fifteenth of August two thousand and nineteen',
  'August fifteen, twenty nineteen',
];

describe('dates said in words', () => {
  it('reads each as 15 August 2019, and a model value of that date counts as grounded in it', () => {
    for (const said of SPOKEN) {
      expect(parseDate(said), said).toBe('2019-08-15');
      expect(groundedIn('date', '15 August 2019', said), said).toBe(true);
      expect(groundedIn('date', '16 August 2019', said), said).toBe(false);
    }
  });
  it('reads years as people say them', () => {
    expect(parseDate('twenty first March nineteen ninety five')).toBe('1995-03-21');
    expect(parseDate('इक्कीस मार्च उन्नीस सौ पचानवे')).toBe('1995-03-21');
    expect(parseDate('એકવીસ માર્ચ ઓગણીસ સો પંચાણું')).toBe('1995-03-21');
    expect(parseDate('do march unnis sau pachaanve')).toBe('1995-03-02');
    expect(parseDate('the first of May two thousand twenty')).toBe('2020-05-01');
    expect(wordsToDigits('two thousand and nineteen')).toBe('2019');
    expect(wordsToDigits('pandrah do hazaar unnis')).toBe('15 2019');
  });
  it('still turns down what is not a real, past, complete date', () => {
    for (const said of ['fifteen August', 'August two thousand nineteen', 'thirty one February two thousand nineteen', 'fifteen August twenty ninety', 'one two three', 'I do not remember the date', 'the first one']) {
      expect(parseDate(said), said).toBeNull();
    }
  });
  it('does not read ordinary words as numbers', () => {
    // "do", "one", "so", "be" are numbers only next to another number or a month name.
    expect(wordsToDigits('I do not know so I will be back', (t) => monthFromToken(t) > 0)).toBe('i do not know so i will be back');
    expect(wordsToDigits('do August', (t) => monthFromToken(t) > 0)).toBe('2 august');
    expect(parseDate('I do remember: 15 August 2019')).toBe('2019-08-15');
    expect(parseDate('the old one, 15 August 2019')).toBe('2019-08-15');
    // The same words give no registration number or amount, and a real registration number is read.
    expect(parseRegNo('I do not remember the number')).toBeNull();
    expect(parseAmount('I do not know')).toBeNull();
    expect(parseRegNo('B 2019 04821')).toBe('B/2019/04821');
  });
  it('lets a date said in words take the fast path, with no model call', () => {
    const birth = getSkill('birth-cert-name-correction')!;
    const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
    const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
    const lines = ['birth certificate name change', 'yes', ...birth.gates.map((g) => (g.pass ? 'yes' : 'no')), 'yes', 'B 2019 04821', 'yes', 'Aarav Patel', 'yes'];
    const atDob = lines.reduce((s, l) => say(s, l).session, newSession('en'));
    expect(atDob.step).toBe('FIELDS');
    const p = prepareTurn(atDob, 'Pandar August, two thousand nineteen', { source: 'voice' });
    expect(p.fast).toBe(true);
    expect(step(atDob, p.local).session.pending).toBe('2019-08-15');
  });
});
