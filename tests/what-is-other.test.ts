import { describe, expect, it } from 'vitest';
import type { Lang } from '../lib/types';
import { at, decided, keys, offline, withModel } from './understanding-helpers';

/**
 * "What is the weather today?" and "what is the cricket score" at the papers step and the amount question were answered as
 * "what is this?" help (help.what.docs, help.what.income), offline and whenever the model was unsure, since its "unknown"
 * left the offline label standing. A "what is …?" (or "where is …?") about something the form and the question on screen
 * never mention is not that help: off the forms when its words say so (faq.off_topic), else a question for the counter
 * (faq.unknown). "What is this?", "what should I write?" and questions naming the form's own words still get the help.
 */

const POINTS = ['gate', 'docs', 'field:applicant_name', 'field:annual_income', 'field:purpose'];

const OFF: [Lang, string][] = [
  ['en', 'what is the weather today?'],
  ['en', 'what is the cricket score'],
  ['en', "what's the score of the match?"],
  ['hi', 'आज मौसम कैसा है?'],
  ['hi', 'क्रिकेट का स्कोर क्या है?'],
  ['hi', 'cricket ka score kya hai'],
  ['gu', 'ક્રિકેટનો સ્કોર શું છે?'],
  ['gu', 'આજે હવામાન કેવું છે?'],
];

const ELSE: [Lang, string][] = [
  ['en', 'what is the capital of France?'],
  ['en', 'where is the nearest ATM?'],
  ['hi', 'फ्रांस की राजधानी क्या है?'],
  ['hi', 'ATM कहाँ है?'],
  ['gu', 'ફ્રાન્સની રાજધાની શું છે?'],
  ['gu', 'ATM ક્યાં છે?'],
];

/** Questions about the question on screen or the form: the help, as before. */
const HELP_ANYWHERE: [Lang, string][] = [
  ['en', 'what is this?'],
  ['en', 'what does it mean?'],
  ['hi', 'यह क्या है?'],
  ['gu', 'આ શું છે?'],
];
const HELP_IN_FIELD: [Lang, string][] = [
  ...HELP_ANYWHERE,
  ['en', 'what should I write here?'],
  ['en', 'where do I find it?'],
  ['en', 'what is annual income?'],
  ['hi', 'इसमें क्या लिखूँ?'],
  ['hi', 'कहाँ से मिलेगा?'],
  ['hi', 'वार्षिक आय का मतलब क्या है?'],
  ['hi', 'isme kya likhna hai'],
  ['gu', 'આમાં શું લખવાનું?'],
  ['gu', 'ક્યાંથી મળશે?'],
  ['gu', 'વાર્ષિક આવક શું છે?'],
];

const helpFirst = (k: string[]) => /^(?:help|doc|kb)\./.test(k[0] ?? '');

describe('"what is …?" about something else is not help with the question on screen', () => {
  for (const point of POINTS) {
    it(`income certificate, ${point}`, () => {
      const field = point.includes(':') ? point.split(':')[1] : '';
      for (const [lang, text] of OFF) {
        const s = at('income-certificate', lang, point);
        const where = `${lang} "${text}" at ${point}`;
        const o = offline(s, text);
        expect(keys(o)[0], where).toBe('faq.off_topic');
        expect(helpFirst(keys(o)), where).toBe(false);
        expect(decided(o.session), where).toEqual(decided(s));
        // A model that calls it "what" (help with the field), or is unsure: still off the forms.
        for (const reply of [{ intent: 'what', value: field }, { intent: 'where', value: field }, { intent: 'unknown' }]) {
          expect(keys(withModel(s, text, reply))[0], `${where} model ${reply.intent}`).toBe('faq.off_topic');
        }
      }
      for (const [lang, text] of ELSE) {
        const s = at('income-certificate', lang, point);
        const where = `${lang} "${text}" at ${point}`;
        const o = offline(s, text);
        expect(keys(o)[0], where).toBe('faq.unknown');
        expect(decided(o.session), where).toEqual(decided(s));
        // The model decides when it is sure; unsure, the counter's line stands.
        expect(keys(withModel(s, text, { intent: 'unknown' }))[0], where).toBe('faq.unknown');
        expect(keys(withModel(s, text, { intent: 'question', faq: 'off_topic' }))[0], where).toBe('faq.off_topic');
      }
    });
  }

  it('the amount question and the papers, as reported', () => {
    for (const point of ['docs', 'field:annual_income']) {
      for (const text of ['what is the weather today?', 'what is the cricket score']) {
        const k = keys(offline(at('income-certificate', 'en', point), text));
        expect(k).not.toContain('help.what.docs');
        expect(k).not.toContain('help.what.income');
      }
    }
  });
});

describe('questions about the question on screen or the form still get the help', () => {
  it('at a rule question and the papers', () => {
    for (const point of ['gate', 'docs']) {
      for (const [lang, text] of HELP_ANYWHERE) {
        expect(helpFirst(keys(offline(at('income-certificate', lang, point), text))), `${lang} "${text}" at ${point}`).toBe(true);
      }
    }
  });

  it('at each detail', () => {
    for (const point of ['field:applicant_name', 'field:annual_income', 'field:purpose']) {
      for (const [lang, text] of HELP_IN_FIELD) {
        expect(helpFirst(keys(offline(at('income-certificate', lang, point), text))), `${lang} "${text}" at ${point}`).toBe(true);
      }
    }
  });

  it('in other forms, with their own words', () => {
    const s = at('property-name-transfer', 'en', 'field:tenement_no');
    expect(keys(offline(s, 'what is a tenement number?'))[0]).toMatch(/^help\.what\./);
    expect(keys(offline(at('income-certificate', 'en', 'gate'), 'what is resident?'))[0]).toBe('help.what.gate');
    expect(keys(offline(at('marriage-registration', 'en', 'field:husband_name'), 'where do I find it?'))[0]).toMatch(/^help\.where\./);
  });
});
