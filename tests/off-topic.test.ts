import { describe, expect, it } from 'vitest';
import { newSession } from '../lib/engine';
import { faqSays, matchFaq, saidAsWritten } from '../lib/faq';
import { t } from '../lib/i18n';
import { buildSystemPrompt } from '../lib/adapters/prompt';
import { sanitize } from '../lib/adapters/sanitize';
import type { Lang, Session } from '../lib/types';
import { at, decided, keys, offline, withModel } from './understanding-helpers';

/**
 * Off-topic sentences ("what is the weather today?", "tell me a joke", "I like mangoes", "book a train ticket") got
 * "faq.unknown" ("I don't have verified information about that. Please ask the employee at the counter."), which is for a
 * question about the forms that has no prepared answer. They now get "faq.off_topic" ("I can only help with the forms at this
 * civic centre. Let's carry on."), then the question that was waiting, at every step, with nothing changed; offline, and when
 * a model labels them so (question, faq "off_topic"). "faq.unknown" stays for questions about the counter or the form with
 * no prepared text.
 */

const OFF: [Lang, string][] = [
  ['en', 'what is the weather today?'],
  ['en', 'who is the prime minister?'],
  ['en', 'tell me a joke'],
  ['en', 'I like mangoes'],
  ['en', 'can you book a train ticket for me?'],
  ['en', 'what is the cricket score'],
  ['hi', 'आज मौसम कैसा है?'],
  ['hi', 'प्रधानमंत्री कौन है?'],
  ['hi', 'एक चुटकुला सुनाओ'],
  ['hi', 'मुझे आम पसंद है'],
  ['hi', 'aaj mausam kaisa hai?'],
  ['hi', 'क्रिकेट का स्कोर क्या है?'],
  ['gu', 'આજે હવામાન કેવું છે?'],
  ['gu', 'વડાપ્રધાન કોણ છે?'],
  ['gu', 'મને કેરી ગમે છે'],
  ['gu', 'ક્રિકેટનો સ્કોર શું છે?'],
  ['gu', 'કોઈ ગીત સંભળાવો'],
];

const POINTS = ['confirm', 'gate', 'docs', 'field:applicant_name', 'field:annual_income', 'field:purpose', 'readback:applicant_name', 'readback:annual_income', 'review'];

/** A session at a point of the income certificate, or the welcome. */
const reach = (lang: Lang, point: string): Session => (point === 'welcome' ? newSession(lang) : at('income-certificate', lang, point));

describe('the off-topic line, at every step', () => {
  it('has its own wording in each language, said as written', () => {
    expect(t('en', 'faq.off_topic')).toBe("I can only help with the forms at this civic centre. Let's carry on.");
    for (const lang of ['en', 'hi', 'gu'] as Lang[]) {
      const line = t(lang, 'faq.off_topic');
      expect(line, lang).not.toBe('faq.off_topic');
      expect(line, lang).not.toBe(t(lang, 'faq.unknown'));
      expect(line, lang).not.toMatch(/[{}0-9]/);
      expect(faqSays(lang, null, 'off_topic')).toEqual([{ key: 'faq.off_topic', text: line, fixed: true }]);
    }
    // Mitra has no fixed gender: no first-person form that shows one.
    expect(t('hi', 'faq.off_topic')).not.toMatch(/सकता|सकती|करूँगा|करूँगी|करता|करती/);
    expect(t('gu', 'faq.off_topic')).not.toMatch(/રહ્યો|રહી છું|કરતો|કરતી/);
    expect(saidAsWritten('off_topic')).toBe(true);
  });

  it('at the welcome: the line, then which form', () => {
    for (const [lang, text] of OFF) {
      const s = newSession(lang);
      const o = offline(s, text);
      expect(keys(o), `${lang} "${text}"`).toEqual(['faq.off_topic', 'faq.ask_form']);
      expect(decided(o.session)).toEqual(decided(s));
    }
  });

  for (const point of POINTS) {
    it(`income certificate, ${point}: the line, then the same question, nothing changed`, () => {
      for (const [lang, text] of OFF) {
        const s = reach(lang, point);
        const where = `${lang} "${text}" at ${point}`;
        const o = offline(s, text);
        expect(o.label, where).toMatchObject({ intent: 'question', faq: 'off_topic' });
        expect(keys(o)[0], where).toBe('faq.off_topic');
        expect(keys(o).length, where).toBeGreaterThan(1);
        expect(keys(o)).not.toContain('faq.unknown');
        expect(keys(o).some((k) => k.startsWith('help.')), where).toBe(false);
        expect(decided(o.session), where).toEqual(decided(s));
        // The same with a model that labels it so, or that is unsure ("unknown": the offline label stands).
        for (const reply of [{ intent: 'question', faq: 'off_topic' as const }, { intent: 'unknown' }]) {
          const m = withModel(s, text, reply);
          expect(keys(m)[0], `${where} model ${reply.intent}`).toBe('faq.off_topic');
          expect(decided(m.session), `${where} model ${reply.intent}`).toEqual(decided(s));
        }
      }
    });
  }

  it('elsewhere too: other forms, the papers of each', () => {
    for (const form of ['birth-certificate-copy', 'marriage-registration', 'property-tax-payment']) {
      for (const [lang, text] of OFF) {
        const s = at(form, lang, 'docs');
        const o = offline(s, text);
        expect(keys(o)[0], `${form} ${lang} "${text}"`).toBe('faq.off_topic');
        expect(decided(o.session)).toEqual(decided(s));
      }
    }
  });
});

describe('"faq.unknown" stays for questions about the counter or the form with no prepared text', () => {
  const COUNTER: [Lang, string][] = [
    ['en', 'do you accept a cheque?'],
    ['en', 'is there parking here?'],
    ['hi', 'क्या यहाँ पार्किंग की सुविधा है?'],
    ['hi', 'क्या चेक चलता है?'],
    ['gu', 'શું અહીં પાર્કિંગની સુવિધા છે?'],
  ];
  it('offline, at a rule question and at the papers', () => {
    for (const point of ['gate', 'docs']) {
      for (const [lang, text] of COUNTER) {
        const s = at('income-certificate', lang, point);
        expect(keys(offline(s, text))[0], `${lang} "${text}" at ${point}`).toBe('faq.unknown');
      }
    }
    expect(matchFaq('what is the capital of France?')).toBe('unknown');
    expect(matchFaq('what is the weather today?')).toBe('off_topic');
  });
  it('and when a model says so', () => {
    const s = at('income-certificate', 'en', 'field:applicant_name');
    expect(keys(withModel(s, 'is there parking here?', { intent: 'question', faq: 'unknown' }))[0]).toBe('faq.unknown');
  });
});

describe('a model\'s "off the forms" never replaces what the words say about the form', () => {
  it('a paper, a form, a counter question, all the papers, a plain yes', () => {
    const off = { intent: 'question', faq: 'off_topic' as const };
    const docs = at('income-certificate', 'en', 'docs');
    expect(withModel(docs, 'I have the aadhaar card', off).session.docs).toMatchObject({ aadhaar: true });
    expect(keys(withModel(docs, 'yes I have all of them', off))).toContain('docs.all');
    expect(keys(withModel(at('income-certificate', 'hi', 'docs'), 'हाँ सब हैं', off))).toContain('docs.all');
    expect(keys(withModel(at('income-certificate', 'gu', 'docs'), 'હા બધા છે', off))).toContain('docs.all');
    expect(keys(withModel(at('income-certificate', 'en', 'field:annual_income'), 'what is the fee?', off))[0]).toBe('faq.fees');
    expect(withModel(newSession('en'), 'I need an income certificate', off).session.skillId).toBe('income-certificate');
    expect(keys(withModel(at('income-certificate', 'en', 'gate'), 'can you hear me?', off))[0]).toBe('faq.hear_me');
  });

  it('but stands over a sentence the offline rules would have taken as a value', () => {
    const s = at('income-certificate', 'en', 'field:applicant_name');
    const o = withModel(s, 'I am going to the market after this', { intent: 'question', faq: 'off_topic' });
    expect(keys(o)).toEqual(['faq.off_topic', 'field.applicant_name.ask']);
    expect(decided(o.session)).toEqual(decided(s));
  });
});

describe('the model is taught the difference, and its reply is checked', () => {
  it('the instruction names both, and says off-topic is never a value', () => {
    for (const lang of ['en', 'hi', 'gu'] as Lang[]) {
      const prompt = buildSystemPrompt({ lang, skillId: 'income-certificate' });
      expect(prompt).toContain('off_topic = ');
      expect(prompt).toContain('unknown = a question about the forms');
      expect(prompt).toMatch(/OFF-TOPIC: .*never a value/);
    }
  });

  it('keeps "off_topic" only for a question, with no model words', () => {
    const q = sanitize({ intent: 'question', faq: 'off_topic', answer: 'It is sunny.', sources: ['faq.how'], confidence: 0.9 }, { lang: 'en' });
    expect(q).toMatchObject({ intent: 'question', faq: 'off_topic', answer: '', sources: [] });
    // "What is the weather?" labelled what (or where) off the forms is a question off the forms, never help.
    expect(sanitize({ intent: 'what', faq: 'off_topic', value: 'annual_income', confidence: 0.9 }, { lang: 'en', skillId: 'income-certificate' })).toMatchObject({ intent: 'question', faq: 'off_topic' });
    expect(sanitize({ intent: 'value', value: 'mangoes', faq: 'off_topic', confidence: 0.9 }, { lang: 'en' })).toMatchObject({ intent: 'value', faq: '' });
    expect(sanitize({ intent: 'value', value: 'Rudra', extra: { intent: 'question', faq: 'off_topic', answer: 'x', sources: [] }, confidence: 0.9 }, { lang: 'en' })?.extra).toEqual({ intent: 'question', faq: 'off_topic' });
  });
});
