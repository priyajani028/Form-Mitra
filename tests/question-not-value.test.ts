import { describe, expect, it } from 'vitest';
import { asksInWords } from '../lib/asking';
import { READY_SKILLS } from '../lib/skills';
import type { Lang } from '../lib/types';
import { at, decided, offline, withModel } from './understanding-helpers';

/**
 * QA-14: with the model down, Gujarati questions at a field ("આ ફોર્મ શેના માટે છે?", "what is this form for?") became the
 * value: "શેના" (of what) and the other "whose / which / for what" words were not known as question words. A question is
 * never a value, at any field or read-back of any form, offline or labelled a value by a model.
 */

const ASKED: [Lang, string][] = [
  ['gu', 'આ ફોર્મ શેના માટે છે?'],
  ['gu', 'આ શેના માટે જોઈએ?'],
  ['gu', 'આ કોનું નામ લખવાનું?'],
  ['gu', 'આ કેમ જોઈએ છે?'],
  ['gu', 'આમાં શેની વિગત લખવાની?'],
  ['hi', 'यह फ़ॉर्म किस लिए है?'],
  ['hi', 'यह किसका नाम है?'],
  ['hi', 'kiska naam likhna hai?'],
  ['hi', 'यह क्यों चाहिए?'],
  ['en', 'what is this form for?'],
  ['en', 'why do you need this?'],
];

describe('QA-14: a question is never a value', () => {
  it('the "of what", "whose", "which" words ask', () => {
    for (const [, text] of ASKED) expect(asksInWords(text), text).toBe(true);
    for (const text of ['Sheena Patel', 'school admission', 'શીના પટેલ', 'शिक्षा के लिए']) expect(asksInWords(text), text).toBe(false);
  });

  for (const sk of READY_SKILLS) {
    it(`${sk.id}: at every field and read-back`, () => {
      for (const f of sk.fields) {
        for (const point of [`field:${f.id}`, `readback:${f.id}`]) {
          for (const [lang, text] of ASKED) {
            const s = at(sk.id, lang, point);
            for (const [how, o] of [['offline', offline(s, text)], ['model value', withModel(s, text, { intent: 'value', value: text })]] as const) {
              const where = `${point} ${lang} "${text}" ${how}`;
              expect(decided(o.session), where).toEqual(decided(s));
            }
          }
        }
      }
    });
  }
});
