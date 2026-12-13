import { describe, expect, it } from 'vitest';
import { saysDontKnow } from '../lib/intents';
import { READY_SKILLS } from '../lib/skills';
import type { Lang } from '../lib/types';
import { at, decided, keys, offline, withModel } from './understanding-helpers';

/**
 * QA-05: "पता नहीं", "मालूम नहीं", "ખબર નથી" ("I don't know") where a yes or no is asked decides nothing. Its "नहीं" or
 * "નથી" used to count as a no: a rule that passes on yes failed with the handoff, one that passes on no passed, and at the
 * papers it was "I don't have them". Now Mitra says that's all right, offers the desk helper, and asks the same question
 * again; nothing changes. Offline and whatever a model labels it.
 */

const SAID: [Lang, string][] = [
  ['hi', 'पता नहीं'],
  ['hi', 'मालूम नहीं'],
  ['hi', 'मुझे नहीं पता'],
  ['hi', 'नहीं, पता नहीं'],
  ['hi', 'pata nahi'],
  ['hi', 'maloom nahi'],
  ['gu', 'ખબર નથી'],
  ['gu', 'મને ખબર નથી'],
  ['gu', 'ખબર નહીં'],
  ['gu', 'khabar nathi'],
  ['en', "I don't know"],
  ['en', 'no idea'],
  ['en', "I'm not sure"],
  ['en', 'not sure'],
];

describe('QA-05: "I don\'t know" decides nothing where a yes or no is asked', () => {
  it('saysDontKnow: only a sentence that says nothing more', () => {
    for (const [, text] of SAID) expect(saysDontKnow(text), text).toBe(true);
    for (const text of ['शायद', 'કદાચ', 'maybe', 'sorry, I really don\'t know', 'हाँ, पता नहीं']) expect(saysDontKnow(text), text).toBe(true);
    for (const text of ['नहीं', 'ના', 'no', 'पता', 'पता नहीं आधार कहाँ है', 'मेरे पास पता प्रमाण नहीं है', "I don't know the date", "I don't have it", 'sure', 'ખબર છે']) {
      expect(saysDontKnow(text), text).toBe(false);
    }
    // "Maybe" is no "I don't know it" where a value is asked.
    expect(saysDontKnow('maybe', false)).toBe(false);
  });

  for (const sk of READY_SKILLS) {
    for (const g of sk.gates) {
      it(`${sk.id}, rule ${g.id}: neither passes nor fails, offline or with a model's yes or no`, () => {
        for (const [lang, text] of SAID) {
          const s = at(sk.id, lang, `gate:${g.id}`);
          const o = offline(s, text);
          expect(decided(o.session), `${lang} "${text}"`).toEqual(decided(s));
          expect(keys(o), `${lang} "${text}"`).toEqual(['yesno.dont_know', g.askKey]);
          for (const intent of ['yes', 'no']) {
            const m = withModel(s, text, { intent });
            expect(decided(m.session), `${lang} "${text}" model ${intent}`).toEqual(decided(s));
            expect(keys(m)[0]).toBe('yesno.dont_know');
          }
        }
      });
    }
  }

  it('at the papers it is not "I don\'t have them", offline or with a model\'s label', () => {
    for (const [lang, text] of SAID) {
      for (const point of ['docs', 'docs-alt:address_proof']) {
        const s = at('income-certificate', lang, point);
        const o = offline(s, text);
        expect(decided(o.session), `${point} ${lang} "${text}"`).toEqual(decided(s));
        expect(o.session.docMode).toBe(s.docMode);
        expect(o.session.altAsk ?? null).toEqual(s.altAsk ?? null);
        expect(keys(o)[0]).toBe('yesno.dont_know');
        for (const reply of [{ intent: 'no' }, { intent: 'dont_have' }, { intent: 'doc', docs: { aadhaar: false } }]) {
          const m = withModel(s, text, reply);
          expect(decided(m.session), `${point} ${lang} "${text}" model ${reply.intent}`).toEqual(decided(s));
        }
      }
    }
    // Asked "which papers don't you have?", it names none.
    const which = offline(at('income-certificate', 'hi', 'docs'), 'नहीं').session;
    expect(which.docMode).toBe('which');
    const o = offline(which, 'पता नहीं');
    expect(decided(o.session)).toEqual(decided(which));
    expect(keys(o)).toEqual(['yesno.dont_know', 'docs.which']);
  });

  it('at a read-back, the review and the form question: nothing is confirmed, sent or chosen', () => {
    for (const [lang, text] of SAID) {
      for (const point of ['readback:applicant_name', 'readback:annual_income', 'readback:purpose', 'review', 'confirm']) {
        const s = at('income-certificate', lang, point);
        for (const o of [offline(s, text), withModel(s, text, { intent: 'no' }), withModel(s, text, { intent: 'yes' })]) {
          expect(decided(o.session), `${point} ${lang} "${text}"`).toEqual(decided(s));
          expect(o.navigate).toBeUndefined();
          expect(keys(o)[0]).toBe('yesno.dont_know');
        }
      }
    }
    expect(keys(offline(at('income-certificate', 'gu', 'readback:applicant_name'), 'ખબર નથી'))).toEqual(['yesno.dont_know', 'readback.person_name']);
    expect(keys(offline(at('income-certificate', 'hi', 'review'), 'पता नहीं'))).toEqual(['yesno.dont_know', 'review.done']);
  });

  it('the helper it offers comes when asked for in those words', () => {
    for (const [lang, text] of [['en', 'call the helper'], ['hi', 'सहायक को बुलाओ'], ['gu', 'સહાયકને બોલાવો']] as [Lang, string][]) {
      for (const point of ['gate', 'docs', 'readback:applicant_name', 'review']) {
        const o = offline(at('income-certificate', lang, point), text);
        expect(o.session.helper, `${lang} ${point}`).toBe(true);
      }
    }
  });

  it('where a value is asked, "I don\'t know" still leaves it for the employee; "maybe" does not', () => {
    const s = at('income-certificate', 'hi', 'field:annual_income');
    const o = offline(s, 'पता नहीं');
    expect(keys(o)[0]).toBe('help.dont_have');
    expect(o.session.answers.annual_income?.skipped).toBe(true);
    const maybe = offline(at('income-certificate', 'gu', 'field:annual_income'), 'કદાચ');
    expect(maybe.session.answers.annual_income).toBeUndefined();
  });
});
