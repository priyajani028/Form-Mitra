import { describe, expect, it } from 'vitest';
import { getSkill } from '../lib/skills';
import type { Lang } from '../lib/types';
import { at, decided, keys, offline, withModel } from './understanding-helpers';

/**
 * QA-13: "what is the fee?" at a field got the field's help ("help.what.<field>"), not the fee. The counter's questions (the
 * fee, the time, the office hours, the status, where to submit) get the counter's prepared answer wherever they are asked,
 * offline or whatever field help a model labels them; then the same question again, with nothing changed.
 */

const ASKED: [Lang, string, string][] = [
  ['en', 'what is the fee?', 'fees'],
  ['en', 'what is the fee for this form?', 'fees'],
  ['en', 'how much does it cost?', 'fees'],
  ['en', 'where do I submit it?', 'place'],
  ['en', 'how long will it take?', 'time'],
  ['en', 'what are the office hours?', 'hours'],
  ['hi', 'फीस क्या है?', 'fees'],
  ['hi', 'फीस कितनी है?', 'fees'],
  ['hi', 'fees kya hai?', 'fees'],
  ['hi', 'इसे कहाँ जमा करना है?', 'place'],
  ['gu', 'ફી શું છે?', 'fees'],
  ['gu', 'ફી કેટલી છે?', 'fees'],
  ['gu', 'આ ક્યાં જમા કરાવવાનું?', 'place'],
];

const income = getSkill('income-certificate')!;
const POINTS = ['gate', 'docs', ...income.fields.map((f) => `field:${f.id}`), ...income.fields.map((f) => `readback:${f.id}`), 'review'];

describe('QA-13: the counter\'s questions get the counter\'s answer, not field help', () => {
  for (const point of POINTS) {
    it(`income certificate, ${point}`, () => {
      for (const [lang, text, faq] of ASKED) {
        const s = at('income-certificate', lang, point);
        const o = offline(s, text);
        const where = `${lang} "${text}" at ${point}`;
        expect(keys(o)[0], where).toBe(`faq.${faq}`);
        expect(decided(o.session), where).toEqual(decided(s));
        const field = point.includes(':') ? point.split(':')[1] : undefined;
        for (const intent of ['what', 'where', 'why']) {
          const m = withModel(s, text, { intent, value: field ?? '' });
          expect(keys(m)[0], `${where} model ${intent}`).toBe(`faq.${faq}`);
          expect(keys(m).some((k) => k.startsWith('help.')), `${where} model ${intent}`).toBe(false);
        }
      }
    });
  }

  it('a question about the field itself still gets its help', () => {
    const s = at('income-certificate', 'en', 'field:applicant_name');
    expect(keys(offline(s, 'what should I say here?'))[0]).toMatch(/^help\.what\./);
    expect(keys(offline(s, 'why do you need my name?'))[0]).toMatch(/^help\.why\./);
  });
});
