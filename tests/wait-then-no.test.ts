import { describe, expect, it } from 'vitest';
import { noWord } from '../lib/checkin';
import { getSkill } from '../lib/skills';
import type { Lang } from '../lib/types';
import { at, keys, offline } from './understanding-helpers';

/**
 * QA-16: "એક મિનિટ, ના" at a read-back or the review was only a wait (the "ના" was taken for the "right?" tag), while "ek
 * minute, no" and "एक मिनट, नहीं" are that no. A "na" after a pause, with no "?", is now the no in Gujarati as in Hindi and
 * English; with no pause ("થોભો ના", "रुको ना") it still softens the wait, and at a rule question any of them is a wait.
 */

const SAID: [Lang, string][] = [
  ['gu', 'એક મિનિટ, ના'],
  ['gu', 'ek minute, na'],
  ['gu', 'થોભો, ના'],
  ['gu', 'એક મિનિટ, ના જી'],
  ['hi', 'एक मिनट, नहीं'],
  ['hi', 'एक मिनट, ना'],
  ['en', 'ek minute, no'],
];
const SOFT: [Lang, string][] = [
  ['gu', 'એક મિનિટ ના'],
  ['gu', 'થોભો ના'],
  ['hi', 'रुको ना'],
];

describe('QA-16: "one minute, no" at a read-back or the review is that no, in every language', () => {
  it('noWord: the "na" after a pause is a no; straight after the wait it is not', () => {
    for (const [, text] of SAID) expect(noWord(text), text).not.toBeNull();
    for (const [, text] of SOFT) expect(noWord(text), text).toBeNull();
    expect(noWord('આવે છે, ના?')).toBeNull();
  });

  const income = getSkill('income-certificate')!;
  for (const point of [...income.fields.map((f) => `readback:${f.id}`), 'review']) {
    it(`income certificate, ${point}`, () => {
      for (const [lang, text] of SAID) {
        const s = at('income-certificate', lang, point);
        const o = offline(s, text);
        expect(o.label.intent, `${lang} "${text}"`).toBe('no');
        expect(o.pause ?? false, `${lang} "${text}"`).toBe(false);
        if (point === 'review') expect(keys(o)[0], `${lang} "${text}"`).toBe('review.change');
        else expect(o.session.answers[point.split(':')[1]]?.confirmed ?? false, `${lang} "${text}"`).toBe(false);
      }
      for (const [lang, text] of SOFT) {
        const o = offline(at('income-certificate', lang, point), text);
        expect(keys(o), `${lang} "${text}"`).toEqual(['faq.wait']);
        expect(o.pause).toBe(true);
      }
    });
  }

  it('at a rule question or a field it is a wait, as in Hindi and English', () => {
    for (const point of ['gate', 'field:applicant_name']) {
      for (const [lang, text] of SAID) {
        const o = offline(at('income-certificate', lang, point), text);
        expect(keys(o), `${point} ${lang} "${text}"`).toEqual(['faq.wait']);
        expect(o.pause, `${point} ${lang} "${text}"`).toBe(true);
      }
    }
  });
});
