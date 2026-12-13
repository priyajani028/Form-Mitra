import { describe, expect, it } from 'vitest';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import en from '../i18n/en.json';
import { CATALOGUE, routeRequest } from '../lib/catalogue';
import { getSkill } from '../lib/skills';
import { localInterpret } from '../lib/intents';
import { checklist, currentField, expectsYesNo, newSession, qrPayload, rowDisplay, skillOf, step } from '../lib/engine';
import { kbAnswer, kbKey } from '../lib/kb';
import { longNumbersAllowed } from '../lib/privacy';
import { sourcesFor } from '../lib/adapters/citableTexts';
import { getPicture, hasPicture, pictureOf } from '../lib/pictures';
import type { Lang, Out, Session } from '../lib/types';

/** Asking for a new water or drainage connection: applied for through a licensed plumber, with the property tax paid. */

const ID = 'water-drainage-connection';
const dicts = { gu, hi, en } as unknown as Record<Lang, Record<string, string>>;
const LANGS: Lang[] = ['gu', 'hi', 'en'];
const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const keys = (o: Out) => o.say.map((x) => x.key);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const tap = (lang: Lang): Out => step(newSession(lang), { intent: 'service', text: '', value: ID });
const sk = getSkill(ID)!;
/** This form's own texts: the keys of its block in the language files. */
const OWN = Object.keys(en).filter((k) => /(^|[._])water/.test(k) && !k.startsWith('svc.'));

describe('water or drainage connection: the pack', () => {
  it('is ready, in the catalogue under water at the civic centre, and kept short', () => {
    expect(CATALOGUE.find((e) => e.id === ID)).toMatchObject({ status: 'ready', category: 'water', office: 'civic_centre', titleKey: sk.titleKey });
    expect(sk.gates.map((g) => [g.id, g.pass])).toEqual([['property_here', true], ['tax_paid', true]]);
    expect(sk.documents.map((d) => [d.id, d.picture, d.required])).toEqual([
      ['property_tax_bill', 'property_tax_bill', true], ['sale_deed', 'sale_deed', true], ['water_plumber_form', 'plumber_form', true],
    ]);
    expect(sk.fields.map((f) => [f.id, f.type])).toEqual([['tenement_no', 'digits'], ['water_owner', 'person_name'], ['water_kind', 'text'], ['water_plumber', 'person_name']]);
    expect(sk.print.qrFields).toEqual(['service', ...sk.fields.map((f) => f.id)]);
    expect(longNumbersAllowed(ID, 'tenement_no')).toBe(true);
  });

  it('points each field at the paper it comes from, and the plumber\'s form has its own picture', () => {
    expect(sk.fields.map((f) => f.where?.doc)).toEqual(['property_tax_bill', 'property_tax_bill', 'water_plumber_form', 'water_plumber_form']);
    expect(getPicture('plumber_form').src).toBe('/docs/plumber_form.svg');
    for (const d of sk.documents) expect(hasPicture(pictureOf(sk.documents, d.id).id), d.id).toBe(true);
  });

  it('has every own text in all three languages, with no number, fee or amount', () => {
    expect(OWN.length).toBeGreaterThan(20);
    for (const lang of LANGS) {
      for (const k of OWN) {
        expect(dicts[lang][k], `${lang}:${k}`).toBeTypeOf('string');
        expect(dicts[lang][k], `${lang}:${k}`).not.toMatch(/\p{Nd}|₹|\bfees?\b|rupee|रुपय|રૂપિય|फीस|ફી/u);
      }
    }
  });
});

describe('water or drainage connection: choosing the form', () => {
  it('is reached by a tap, and by asking for a connection in each language', () => {
    expect(keys(tap('hi'))).toEqual(['request.confirm.water']);
    for (const p of ['I need a new water connection', 'drainage connection for my house', 'ગટરનું જોડાણ લેવું છે', 'નવું નળ કનેક્શન જોઈએ છે', 'सीवर कनेक्शन के लिए आवेदन करना है', 'घर में नया पानी का कनेक्शन चाहिए']) {
      expect(routeRequest(p).pick, p).toBe(ID);
    }
    expect(say(newSession('en'), 'I need a water connection').session).toMatchObject({ step: 'REQUEST', skillId: ID });
  });

  it('does not take paying a bill, and still asks when a name transfer is named too', () => {
    for (const p of ['pay water bill', 'પાણીનું બિલ ભરવું છે', 'पानी का बिल भुगतान']) expect(routeRequest(p).pick, p).not.toBe(ID);
    expect(routeRequest('water tax pay karna hai').pick).toBe('property-tax-payment');
    expect(routeRequest('water connection name transfer')).toEqual({ pick: null, choices: ['property-name-transfer', ID] });
  });
});

describe('water or drainage connection, end to end', () => {
  it('goes from a tap to print in English, with a "why" and a change at the review', () => {
    let s = run(tap('en').session, 'yes');
    expect(s.step).toBe('GATES');
    s = run(s, 'yes', 'yes');
    expect(s.step).toBe('DOCS');
    s = run(s, 'yes');
    expect(s.step).toBe('FIELDS');
    s = run(s, '0614 0712 3456', 'yes', 'Jayantilal Patel', 'yes');
    expect(currentField(s)?.id).toBe('water_kind');
    const why = say(s, 'why do you need this');
    expect(keys(why)).toEqual(['help.why.water_kind', 'field.water_kind.ask']);
    s = run(why.session, 'both', 'yes', 'Nilesh Shah', 'yes');
    expect(s.step).toBe('REVIEW');
    expect(rowDisplay(s, sk.fields[0])).toBe('0614 0712 3456');

    const change = say(s, 'change the connection');
    expect(currentField(change.session)?.id).toBe('water_kind');
    s = run(change.session, 'water only', 'yes');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.water_kind).toMatchObject({ value: 'water only', confirmed: true });

    const done = say(s, 'yes');
    expect(done.navigate).toBe('submit');
    expect(JSON.parse(qrPayload(done.session))).toEqual({
      service: ID, tenement_no: '061407123456', water_owner: 'JAYANTILAL PATEL', water_kind: 'water only', water_plumber: 'NILESH SHAH', sample: 'true',
    });
    expect(checklist(done.session).every((c) => c.have)).toBe(true);
  });

  it('stops at a missing plumber\'s form, which the connection and the plumber are read from', () => {
    const s = run(tap('gu').session, 'હા', 'હા', 'હા');
    const stop = say(s, 'પ્લમ્બરનું ફોર્મ નથી');
    expect(stop.session.docs).toEqual({ water_plumber_form: false });
    expect(stop.session.blocked).toBe(true);
    expect(stop.say.map((x) => x.key)).toEqual(['need.water_plumber_form', 'stop.no_form', 'stop.handoff', 'gate.timer_note']);
  });

  it('goes to the review in Gujarati with a missing sale deed on the checklist', () => {
    let s = run(tap('gu').session, 'હા', 'હા', 'હા');
    expect(s.step).toBe('DOCS');
    const missing = say(s, 'વેચાણ દસ્તાવેજ નથી');
    expect(missing.session.docs).toEqual({ sale_deed: false });
    // No question reads from the sale deed here: with none of what may replace it, it goes on the checklist.
    s = run(missing.session, 'ના', 'હા', '૦૬૧૪ ૦૭૧૨ ૩૪૫૬', 'હા', 'જયંતીલાલ પટેલ', 'હા', 'પાણી અને ગટર બંને', 'હા', 'નીલેશ શાહ', 'હા');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.water_kind.value).toBe('પાણી અને ગટર બંને');
    expect(checklist(s).find((c) => c.id === 'sale_deed')?.have).toBe(false);
    const plumber = say(s, 'પ્લમ્બરનું નામ બદલો');
    expect(currentField(plumber.session)?.id).toBe('water_plumber');
  });

  it('stops when the tax is not paid, says the payment form can be filled here, and offers the desk helper', () => {
    for (const [lang, yes, no] of [['gu', 'હા', 'ના'], ['hi', 'हाँ', 'नहीं'], ['en', 'yes', 'no']] as [Lang, string, string][]) {
      const o = say(run(tap(lang).session, yes, yes), no);
      expect(o.session.blocked, lang).toBe(true);
      expect(keys(o), lang).toEqual(['gate.water.tax_paid.fail', 'gate.handoff', 'gate.timer_note']);
    }
    expect(texts(say(run(tap('en').session, 'yes', 'yes'), 'no'))).toMatch(/tax payment form can also be filled here/);
  });
});

describe('water or drainage connection: questions about the papers', () => {
  it('says why each paper is needed for a connection, not for a transfer', () => {
    const [bill, deed, plumber] = sk.documents;
    expect(kbKey(bill, 'why')).toBe('kb.water_tax_bill.why');
    expect(kbKey(deed, 'why')).toBe('kb.water_deed.why');
    expect(kbKey(deed, 'lost')).toBe('kb.sale_deed.lost');
    expect(kbKey(plumber, 'where')).toBe('doc.where.water_plumber_form');
    expect(kbAnswer(ID, 'en', "what if I lost the plumber's form?")).toBe('kb.water_plumber_form.lost');
    expect(kbAnswer(ID, 'hi', 'प्लंबर का नक्शा कहाँ से मिलेगा?')).toBe('doc.where.water_plumber_form');
  });

  it('gives the model only this form\'s texts to reword', () => {
    for (const lang of LANGS) {
      const src = sourcesFor(ID, lang);
      for (const k of ['help.why.water_tenement', 'kb.water_tax_bill.match', 'kb.water_plumber_form.alt', 'gate.water.tax_paid.fail']) expect(src[k], `${lang}:${k}`).toBe(dicts[lang][k]);
      expect(src['kb.property_tax_bill.match'], lang).toBeUndefined();
      expect(src['kb.sale_deed.match'], lang).toBeUndefined();
    }
  });
});
