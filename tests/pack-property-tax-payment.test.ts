import { describe, expect, it } from 'vitest';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import en from '../i18n/en.json';
import { CATALOGUE, routeRequest } from '../lib/catalogue';
import { getSkill } from '../lib/skills';
import { localInterpret } from '../lib/intents';
import { checklist, currentField, expectsYesNo, newSession, qrPayload, rowDisplay, skillOf, step } from '../lib/engine';
import { kbAnswer, kbKey } from '../lib/kb';
import { longNumbersAllowed, maskPrivateNumbers } from '../lib/privacy';
import { sourcesFor } from '../lib/adapters/citableTexts';
import { getPicture, hasPicture, pictureOf } from '../lib/pictures';
import { t } from '../lib/i18n';
import type { Lang, Out, Session } from '../lib/types';

/** Paying a property tax bill at the counter: Mitra fills the details for the cashier and takes no money. */

const ID = 'property-tax-payment';
const dicts = { gu, hi, en } as unknown as Record<Lang, Record<string, string>>;
const LANGS: Lang[] = ['gu', 'hi', 'en'];
const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const keys = (o: Out) => o.say.map((x) => x.key);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const tap = (lang: Lang): Out => step(newSession(lang), { intent: 'service', text: '', value: ID });
const YES: Record<Lang, string> = { en: 'yes', gu: 'હા', hi: 'हाँ' };
const sk = getSkill(ID)!;
/** This form's own texts: the keys of its block in the language files. */
const OWN = Object.keys(en).filter((k) => /taxpay|tax_payment/.test(k) && !k.startsWith('svc.'));

describe('property tax payment: the pack', () => {
  it('is ready, in the catalogue under property at the civic centre, and kept short', () => {
    const entry = CATALOGUE.find((e) => e.id === ID)!;
    expect(entry).toMatchObject({ status: 'ready', category: 'property', office: 'civic_centre', titleKey: sk.titleKey });
    expect(sk.status).toBe('ready');
    expect(sk.gates.length).toBeLessThanOrEqual(2);
    expect(sk.documents.length).toBeGreaterThanOrEqual(2);
    expect(sk.documents.length).toBeLessThanOrEqual(3);
    expect(sk.fields.map((f) => f.id)).toEqual(['tenement_no', 'taxpay_owner', 'taxpay_ward', 'taxpay_period']);
    expect(sk.print.qrFields).toEqual(['service', ...sk.fields.map((f) => f.id)]);
    expect(sk.print.watermark).toBe('SAMPLE');
  });

  it('reads the tenement number like the transfer form: digits, long numbers allowed, its box on the tax bill', () => {
    const mine = sk.fields[0];
    const transfer = getSkill('property-name-transfer')!.fields.find((f) => f.id === 'tenement_no')!;
    expect(mine).toMatchObject({ type: 'digits', allowLongNumbers: true, labelKey: transfer.labelKey, askKey: transfer.askKey, where: { doc: transfer.where!.doc, box: transfer.where!.box } });
    // Both forms also read it from the last paid receipt brought in place of the bill, at the same spot.
    expect(mine.where!.alts).toEqual({ tax_receipt: transfer.where!.alts!.tax_receipt });
    expect(longNumbersAllowed(ID, 'tenement_no')).toBe(true);
    expect(longNumbersAllowed(ID, 'taxpay_owner')).toBe(false);
    // A 12-digit tenement number stays; a mobile number said at the same question is still hidden.
    expect(maskPrivateNumbers('0614 0712 3456', { allowLong: true }).masked).toBe(false);
    expect(maskPrivateNumbers('98765 43210', { allowLong: true }).masked).toBe(true);
  });

  it('shows every paper with its own picture, and every box on the tax bill', () => {
    expect(sk.documents.map((d) => [d.id, d.picture, d.required])).toEqual([['property_tax_bill', 'property_tax_bill', true], ['taxpay_receipt', 'tax_receipt', false]]);
    for (const d of sk.documents) expect(hasPicture(pictureOf(sk.documents, d.id).id), d.id).toBe(true);
    expect(getPicture('tax_receipt').src).toBe('/docs/tax_receipt.svg');
    for (const f of sk.fields) expect(f.where?.doc, f.id).toBe('property_tax_bill');
  });

  it('never states an amount, a fee or a rebate in its own texts', () => {
    expect(OWN.length).toBeGreaterThan(20);
    for (const lang of LANGS) {
      for (const k of OWN) {
        expect(dicts[lang][k], `${lang}:${k}`).toBeTypeOf('string');
        expect(dicts[lang][k], `${lang}:${k}`).not.toMatch(/₹|rupee|रुपय|રૂપિય|rebate|discount|penalt|interest|વળતર|छूट/i);
      }
      for (const k of OWN.filter((x) => x !== 'help.what.taxpay_period')) expect(dicts[lang][k], `${lang}:${k}`).not.toMatch(/\p{Nd}/u);
    }
    expect(t('en', sk.confirmKey)).toMatch(/you pay at the counter/);
  });
});

describe('property tax payment: choosing the form', () => {
  it('is reached by a tap, and by asking to pay the tax in each language', () => {
    const o = tap('en');
    expect(o.session).toMatchObject({ step: 'REQUEST', skillId: ID });
    expect(keys(o)).toEqual(['request.confirm.tax_payment']);
    for (const p of ['I want to pay my property tax', 'house tax payment', 'મારે મિલકત વેરો ભરવો છે', 'ઘરવેરાનું બિલ ભરવું છે', 'मुझे संपत्ति कर का भुगतान करना है', 'हाउस टैक्स जमा करना है']) {
      expect(routeRequest(p).pick, p).toBe(ID);
    }
    expect(say(newSession('gu'), 'ઘરવેરો ભરવો છે').session).toMatchObject({ step: 'REQUEST', skillId: ID });
  });

  it('leaves a transfer or a change of the owner\'s name with the transfer form', () => {
    for (const p of ['property tax', 'house tax', 'property tax name transfer', "change the owner's name in the property tax", 'ઘરવેરામાં નામ ફેર કરાવવું છે', 'प्रॉपर्टी टैक्स में मालिक का नाम बदलना है', 'I bought a flat and want the tax bill in my name']) {
      expect(routeRequest(p).pick, p).toBe('property-name-transfer');
    }
    // A bare "tax bill" fits both property forms: Mitra asks which one, and "pay" picks this one.
    const o = say(newSession('en'), 'tax bill');
    expect(o.session.choices).toEqual(['property-name-transfer', ID]);
    expect(say(o.session, 'pay').session.skillId).toBe(ID);
    expect(say(o.session, 'transfer').session.skillId).toBe('property-name-transfer');
  });
});

describe('property tax payment, end to end', () => {
  it('goes from a tap to print in Gujarati, with a "why" and a change at the review', () => {
    let s = run(tap('gu').session, 'હા');
    expect(s.step).toBe('GATES');
    s = run(s, 'હા');
    expect(s.step).toBe('DOCS');
    const noReceipt = say(s, 'પાવતી નથી');
    expect(noReceipt.session.docs).toEqual({ taxpay_receipt: false });
    expect(keys(noReceipt)).toContain('docs.optional');
    s = run(noReceipt.session, 'હા');
    expect(s.step).toBe('FIELDS');
    expect(currentField(s)?.id).toBe('tenement_no');
    s = run(s, '૦૬૧૪ ૦૭૧૨ ૩૪૫૬');
    expect(s.pending).toBe('061407123456');
    s = run(s, 'હા');
    const why = say(s, 'કેમ?');
    expect(keys(why)).toEqual(['help.why.taxpay_owner', 'field.taxpay_owner.ask']);
    s = run(why.session, 'જયંતીલાલ પટેલ', 'હા', 'પશ્ચિમ ઝોન, વોર્ડ 4', 'હા', '2025-26', 'હા');
    expect(s.step).toBe('REVIEW');
    expect(rowDisplay(s, sk.fields[0])).toBe('0614 0712 3456');
    expect(s.answers.taxpay_period.value).toBe('2025-26');

    const change = say(s, 'વોર્ડ બદલો');
    expect(change.session.step).toBe('FIELDS');
    expect(currentField(change.session)?.id).toBe('taxpay_ward');
    s = run(change.session, 'પશ્ચિમ ઝોન, વોર્ડ 5', 'હા');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.taxpay_ward).toMatchObject({ value: 'પશ્ચિમ ઝોન, વોર્ડ 5', confirmed: true });

    const done = say(s, 'હા');
    expect(done.navigate).toBe('submit');
    expect(JSON.parse(qrPayload(done.session))).toEqual({
      service: ID, tenement_no: '061407123456', taxpay_owner: expect.stringMatching(/PATEL$/), taxpay_ward: 'પશ્ચિમ ઝોન, વોર્ડ 5', taxpay_period: '2025-26', sample: 'true',
    });
    expect(checklist(done.session).map((c) => [c.id, c.have, c.optional ?? false])).toEqual([['property_tax_bill', true, false], ['taxpay_receipt', false, true]]);
  });

  it('goes to print in English, answering "where" and "what if I lost it" along the way', () => {
    let s = run(tap('en').session, 'yes', 'yes', 'yes');
    expect(s.step).toBe('FIELDS');
    s = run(s, '0614 0712 3456', 'yes', 'Jayantilal Patel', 'yes', 'West zone, ward 4', 'yes');
    expect(currentField(s)?.id).toBe('taxpay_period');
    expect(texts(say(s, 'where do I find this'))).toMatch(/assessment year/);
    expect(keys(say(s, 'what if I lost the tax bill?'))[0]).toBe('kb.taxpay_bill.lost');
    s = run(s, '2025-26', 'yes');
    expect(s.step).toBe('REVIEW');
    const change = say(s, 'change the year');
    expect(currentField(change.session)?.id).toBe('taxpay_period');
    s = run(change.session, '2024-25 and 2025-26', 'yes');
    expect(s.answers.taxpay_period.value).toBe('2024-25 and 2025-26');
    expect(say(s, 'yes').navigate).toBe('submit');
  });

  it('stops at the rule when the property is not in the city, and offers the desk helper', () => {
    const o = say(run(tap('hi').session, 'हाँ'), 'नहीं');
    expect(o.session.blocked).toBe(true);
    expect(keys(o)).toEqual(['gate.taxpay.in_city.fail', 'gate.handoff', 'gate.timer_note']);
    expect(texts(o)).toMatch(/काउंटर तय करेगा/);
  });
});

describe('property tax payment: the bill and the last receipt are two papers (QA-09)', () => {
  const atPapers = (lang: Lang) => run(tap(lang).session, lang === 'en' ? 'yes' : lang === 'hi' ? 'हाँ' : 'હા', ...getSkill(ID)!.gates.map(() => (lang === 'en' ? 'yes' : lang === 'hi' ? 'हाँ' : 'હા')));
  it('naming the receipt never marks the bill, in each language', () => {
    for (const [lang, said] of [
      ['en', 'I have the property tax receipt'], ['en', 'I have the tax receipt'],
      ['hi', 'प्रॉपर्टी टैक्स की रसीद है'], ['hi', 'टैक्स रसीद है'],
      ['gu', 'મિલકત વેરાની પાવતી છે'], ['gu', 'વેરાની પાવતી છે'],
    ] as [Lang, string][]) {
      const s = atPapers(lang);
      expect(s.step, said).toBe('DOCS');
      const o = say(s, said);
      expect(o.session.docs, said).toEqual({ taxpay_receipt: true });
      expect(o.session.alts ?? {}, said).toEqual({});
    }
  });
  it('without the bill, the last paid receipt stands in for it (and is the receipt too); without either, the form stops', () => {
    const offer = say(atPapers('en'), "I don't have the property tax bill");
    expect(offer.session.blocked).toBe(false);
    expect(offer.session.altAsk).toEqual({ doc: 'property_tax_bill' });
    const o = say(offer.session, 'I have the property tax receipt');
    expect(o.session.blocked).toBe(false);
    expect(o.session.docs).toEqual({ property_tax_bill: true, taxpay_receipt: true });
    expect(o.session.alts).toEqual({ property_tax_bill: 'tax_receipt' });
    expect(checklist(o.session).map((c) => [c.id, c.have, c.alt])).toEqual([['property_tax_bill', true, 'tax_receipt'], ['taxpay_receipt', true, undefined]]);
    const stop = say(offer.session, 'no');
    expect(stop.session.blocked).toBe(true);
    expect(keys(stop)).toContain('stop.no_form_alt');
    expect(texts(stop)).toContain(t('en', 'prove.tax_record'));
  });
});

describe('property tax payment: questions about the papers', () => {
  it('answers from its own texts where the transfer form\'s would not fit', () => {
    const bill = sk.documents[0];
    // "What else can I bring?" too: the transfer form takes a paid receipt, but a receipt does not show the period to be paid.
    for (const topic of ['why', 'where', 'lost', 'copy', 'match', 'alt'] as const) expect(kbKey(bill, topic)).toBe(`kb.taxpay_bill.${topic}`);
    expect(kbAnswer(ID, 'en', 'I lost the receipt')).toBe('kb.taxpay_receipt.lost');
    expect(kbAnswer(ID, 'hi', 'रसीद की फोटोकॉपी चलेगी?')).toBe('kb.taxpay_receipt.copy');
    expect(t('en', 'kb.taxpay_bill.match')).toMatch(/separate form/);
  });

  it('gives the model only this form\'s texts to reword', () => {
    for (const lang of LANGS) {
      const src = sourcesFor(ID, lang);
      for (const k of ['help.why.taxpay_ward', 'kb.taxpay_bill.lost', 'kb.taxpay_receipt.alt', 'gate.taxpay.in_city.fail']) expect(src[k], `${lang}:${k}`).toBe(dicts[lang][k]);
      expect(src['kb.property_tax_bill.match'], lang).toBeUndefined();
    }
  });
});
