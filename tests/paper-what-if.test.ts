import { describe, expect, it } from 'vitest';
import { localInterpret } from '../lib/intents';
import { getSkill } from '../lib/skills';
import { kbKey } from '../lib/kb';
import { currentField, expectsYesNo, newSession, skillOf, step } from '../lib/engine';
import type { Interp, Lang, Out, Session } from '../lib/types';

/**
 * "What if I don't have the Aadhaar?" (QA-07): a question about a paper, answered with why it is needed and what may be
 * brought in its place, then the waiting question again. The papers never change, and it is never a "no", a paper said
 * missing or a name. Offline, and with the labels a model has given it (a question with the paper as missing, or a paper).
 */

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s), nameField: s.step === 'FIELDS' && currentField(s)?.type === 'person_name' });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const keys = (o: Out) => o.say.map((x) => x.key);
const YES: Record<Lang, string> = { en: 'yes', gu: 'હા', hi: 'हाँ' };
const NO: Record<Lang, string> = { en: 'no', gu: 'ના', hi: 'नहीं' };

function atDocs(id: string, lang: Lang): Session {
  let s = step(newSession(lang), { intent: 'service', text: '', value: id }).session;
  s = say(s, YES[lang]).session;
  for (const g of getSkill(id)!.gates) s = say(s, g.pass ? YES[lang] : NO[lang]).session;
  return s;
}

const IF_NO_AADHAAR: [Lang, string][] = [
  ['en', "what if I don't have Aadhaar?"],
  ['en', 'what if I dont have the aadhaar card'],
  ['hi', 'अगर आधार नहीं है तो?'],
  ['hi', 'अगर आधार न हो तो क्या करें?'],
  ['hi', 'aadhaar nahi hai to kya karu?'],
  ['gu', 'આધાર ન હોય તો?'],
  ['gu', 'આધાર ના હોય તો શું કરવું?'],
];

/** The same sentence as models have labelled it: a question with the paper as missing, or the paper as missing. */
const live = (text: string, doc: string): Interp[] => [
  { intent: 'question', faq: 'docs', alt: 'any', docs: { [doc]: false }, text, confidence: 0.9 },
  { intent: 'question', faq: 'docs', docs: { [doc]: false }, sources: [`kb.${doc}.alt`], text, confidence: 0.9 },
  { intent: 'doc', docs: { [doc]: false }, text, confidence: 0.9 },
  { intent: 'what', doc, text, confidence: 0.9 },
];

describe('"what if I don\'t have it?" at the papers', () => {
  // Marriage: IDs with alternatives, no question reads from them. Income: the Aadhaar, which the name is read from, or another ID.
  const CASES: [string, string, string[]][] = [
    ['marriage-registration', 'marriage_ids', ['need.marriage_ids', 'kb.marriage_ids.alt']],
    ['income-certificate', 'aadhaar', ['need.aadhaar', 'kb.aadhaar.alt_income', 'stop.no_form_alt']],
    // Welfare: the Aadhaar, with nothing listed in its place.
    ['welfare-schemes', 'aadhaar', ['need.aadhaar_welfare', 'kb.aadhaar.alt_welfare', 'stop.no_form']],
  ];
  for (const [form, doc, answer] of CASES) {
    for (const [lang, said] of IF_NO_AADHAAR) {
      it(`[${lang}] ${form}: "${said}" offline`, () => {
        const s = atDocs(form, lang);
        const o = say(s, said);
        expect(keys(o)).toEqual([...answer, 'docs.ask']);
        expect(o.session.docs).toEqual({});
        expect(o.session.blocked).toBe(false);
        expect(o.session.altAsk ?? null).toBeNull();
        expect(o.paper).toBe(doc);
      });
      it(`[${lang}] ${form}: "${said}" as a model labelled it`, () => {
        const s = atDocs(form, lang);
        for (const i of live(said, doc)) {
          const o = step(s, i);
          expect(keys(o), JSON.stringify(i)).toEqual([...answer, 'docs.ask']);
          expect(o.session.docs, JSON.stringify(i)).toEqual({});
          expect(o.session.blocked).toBe(false);
        }
      });
    }
  }

  it('in the middle of the papers: the waiting question again, nothing changed', () => {
    const s = step(atDocs('marriage-registration', 'en'), { intent: 'doc', text: '', docs: { marriage_invitation: true } }).session;
    const o = say(s, "what if I don't have Aadhaar?");
    expect(o.session.docs).toEqual(s.docs);
    expect(keys(o).at(-1)).toBe('docs.rest');
    // While an offer waits: the offer's question again.
    const offer = step(atDocs('income-certificate', 'hi'), { intent: 'doc', text: '', docs: { address_proof: false } }).session;
    const asked = say(offer, 'अगर आधार नहीं है तो?');
    expect(asked.session.docs).toEqual(offer.docs);
    expect(asked.session.altAsk).toEqual(offer.altAsk);
    expect(keys(asked).at(-1)).toBe('alt.ask');
  });

  it('an optional paper: it is not required', () => {
    const o = say(atDocs('birth-certificate-copy', 'en'), "what if I don't have the old copy?");
    expect(keys(o)).toEqual(['docs.optional', 'docs.ask']);
    expect(o.session.docs).toEqual({});
  });

  it('"what if I lost it?" is still the answer about a lost paper', () => {
    const o = say(atDocs('marriage-registration', 'en'), 'what if I lost the Aadhaar?');
    expect(keys(o)[0]).toBe('kb.marriage_ids.lost');
    expect(o.session.docs).toEqual({});
  });

  it('"I don\'t have the Aadhaar" is still a paper said missing', () => {
    expect(say(atDocs('marriage-registration', 'en'), "I don't have the Aadhaar").session.docs).toEqual({ marriage_ids: false });
    expect(say(atDocs('marriage-registration', 'hi'), 'आधार नहीं है').session.docs).toEqual({ marriage_ids: false });
    expect(say(atDocs('marriage-registration', 'gu'), 'આધાર નથી').session.docs).toEqual({ marriage_ids: false });
  });
});

describe('"what if I don\'t have it?" elsewhere in a form', () => {
  for (const [lang, said] of IF_NO_AADHAAR) {
    it(`[${lang}] "${said}" at "do you want this form?" is not a no`, () => {
      const s = step(newSession(lang), { intent: 'service', text: '', value: 'income-certificate' }).session;
      expect(s.step).toBe('REQUEST');
      const o = say(s, said);
      expect(o.session.step).toBe('REQUEST');
      expect(o.session.skillId).toBe('income-certificate');
      expect(keys(o)).toEqual(['need.aadhaar', 'kb.aadhaar.alt_income', 'stop.no_form_alt', getSkill('income-certificate')!.confirmKey]);
    });

    it(`[${lang}] "${said}" at the name question is not a name`, () => {
      let s = atDocs('income-certificate', lang);
      s = say(s, YES[lang]).session;
      expect(currentField(s)?.id).toBe('applicant_name');
      const o = say(s, said);
      expect(o.session.awaiting).toBe('value');
      expect(o.session.pending ?? null).toBeNull();
      expect(keys(o).at(-1)).toBe('field.applicant_name.ask');
      expect(keys(o)).toContain(kbKey(getSkill('income-certificate')!.documents[0], 'alt'));
    });
  }
});
