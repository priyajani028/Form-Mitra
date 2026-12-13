import { describe, expect, it } from 'vitest';
import { localInterpret, softYesAsked } from '../lib/intents';
import { getSkill } from '../lib/skills';
import type { Lang } from '../lib/types';
import { at, decided, keys, offline, withModel } from './understanding-helpers';

/**
 * QA-04: "ઝેરોક્ષ ચાલશે?" ("will a photocopy do?") is a question about the photocopy, never the soft yes "ચાલશે" ("it will
 * do") it holds. With the model down it used to send the form at the review, confirm a read-back, mark every paper had and
 * confirm the form. A sentence that asks (a question word, a "?", a tag, or "will X do" about something named) is never a
 * soft yes, offline or whatever label a model gives it.
 */

const FORM = 'income-certificate';
const ASKED: [Lang, string][] = [
  ['gu', 'ઝેરોક્ષ ચાલશે?'],
  ['gu', 'xerox chalse?'],
  ['gu', 'ઝેરોક્ષ ચાલશે ને'],
  ['gu', 'ઝેરોક્ષ ચાલશે'],
  ['hi', 'photocopy chalega?'],
  ['hi', 'फोटोकॉपी चलेगा?'],
  ['hi', 'फोटोकॉपी चलेगी'],
  ['en', 'photocopy chalega?'],
  ['en', 'xerox chalse'],
  ['en', 'will a photocopy do?'],
];
/** Every point where a yes moves the form on. */
const POINTS = ['confirm', 'gate', 'docs', 'docs-alt:address_proof', 'readback:applicant_name', 'readback:annual_income', 'readback:purpose', 'review'];

describe('QA-04: a soft yes that asks is a question, never a yes', () => {
  it('softYesAsked: asked by "?", a tag, or "will X do" about something named; a bare soft yes still answers', () => {
    for (const [, text] of ASKED.filter(([, x]) => !x.startsWith('will'))) expect(softYesAsked(text).asked, text).toBe(true);
    for (const text of ['ચાલશે?', 'theek hai?', 'chalega na?', 'chalse ne']) expect(softYesAsked(text), text).toEqual({ asked: true, bare: true });
    for (const text of ['ચાલશે', 'chalega', 'theek hai', 'ઠીક છે', 'ye chalega', 'sab chalega', 'હા, ચાલશે', 'haan chalega?', 'yes, fine?']) expect(softYesAsked(text).asked, text).toBe(false);
  });

  for (const point of POINTS) {
    for (const [lang, text] of ASKED) {
      it(`${point}, ${lang} "${text}": nothing is decided, offline or with a model's yes`, () => {
        const s = at(FORM, lang, point);
        const o = offline(s, text);
        expect(o.label.intent, 'offline label').not.toBe('yes');
        expect(o.navigate, 'the form is not sent').toBeUndefined();
        expect(decided(o.session)).toEqual(decided(s));
        // A model that calls it a yes is not followed (lib/turn.ts labelFits).
        const m = withModel(s, text, { intent: 'yes', ack: 'ok' });
        expect(m.label.intent, 'model label').not.toBe('yes');
        expect(m.navigate).toBeUndefined();
        expect(decided(m.session)).toEqual(decided(s));
      });
    }
  }

  it('is answered as a question, then the waiting question is asked again', () => {
    for (const [lang, text] of [['gu', 'ઝેરોક્ષ ચાલશે?'], ['hi', 'photocopy chalega?']] as [Lang, string][]) {
      const review = offline(at(FORM, lang, 'review'), text);
      expect(keys(review), `${lang} review`).toEqual(['faq.unknown', 'review.done']);
      // At a detail, the photocopy question is about the paper the detail is read from.
      const field = offline(at(FORM, lang, 'field:applicant_name'), text);
      expect(keys(field), `${lang} field`).toEqual(['kb.aadhaar.copy', 'field.applicant_name.ask']);
      expect(field.session.awaiting).toBe('value');
      const rb = offline(at(FORM, lang, 'readback:applicant_name'), text);
      expect(keys(rb), `${lang} read-back`).toEqual(['kb.aadhaar.copy', 'readback.person_name']);
      const gate = offline(at(FORM, lang, 'gate'), text);
      expect(keys(gate), `${lang} gate`).toEqual(['faq.unknown', 'gate.resident']);
    }
  });

  it('a bare soft yes said as a question ("ચાલશે?", "theek hai?") hears no yes or no, and is never a new value', () => {
    for (const point of POINTS) {
      for (const text of ['ચાલશે?', 'theek hai?']) {
        const s = at(FORM, 'gu', point);
        const o = offline(s, text);
        expect(o.navigate, `${point} ${text}`).toBeUndefined();
        expect(decided(o.session), `${point} ${text}`).toEqual(decided(s));
      }
    }
    expect(keys(offline(at(FORM, 'gu', 'readback:purpose'), 'ચાલશે?'))).toEqual(['yesno.unclear', 'readback.text']);
  });

  it('"yes, but will a photocopy do?" is the yes and the question', () => {
    const i = localInterpret('હા, પણ ઝેરોક્ષ ચાલશે?', { step: 'REVIEW', expectYesNo: true, inField: false, skill: getSkill(FORM) });
    expect(i.intent).toBe('yes');
    expect(i.extra?.intent).toBe('question');
    // Where a value is asked, it is a question, never the value.
    const o = offline(at(FORM, 'gu', 'field:applicant_name'), 'હા, પણ ઝેરોક્ષ ચાલશે?');
    expect(o.session.awaiting).toBe('value');
    expect(o.session.pending).toBeNull();
  });

  it('a soft yes that answers still answers: "ચાલશે", "chalega", "ठीक है", "theek hai" at the review send the form', () => {
    for (const [lang, text] of [['gu', 'ચાલશે'], ['hi', 'chalega'], ['hi', 'ठीक है'], ['en', 'theek hai'], ['gu', 'હા, ચાલશે']] as [Lang, string][]) {
      const o = offline(at(FORM, lang, 'review'), text);
      expect(o.navigate, text).toBe('submit');
    }
    // And a soft yes at a read-back confirms the value.
    const rb = offline(at(FORM, 'hi', 'readback:applicant_name'), 'chalega');
    expect(rb.session.answers.applicant_name?.confirmed).toBe(true);
  });
});
