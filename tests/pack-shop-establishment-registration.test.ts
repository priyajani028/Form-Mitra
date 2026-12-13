import { describe, expect, it } from 'vitest';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import en from '../i18n/en.json';
import { catalogueEntry, routeRequest } from '../lib/catalogue';
import { getSkill } from '../lib/skills';
import { localInterpret } from '../lib/intents';
import { kbAnswer } from '../lib/kb';
import { t } from '../lib/i18n';
import { getPicture } from '../lib/pictures';
import { checklist, currentField, expectsYesNo, newSession, qrPayload, rowDisplay, skillOf, step } from '../lib/engine';
import type { Lang, Out, Session } from '../lib/types';

const ID = 'shop-establishment-registration';
const LANGS: Lang[] = ['gu', 'hi', 'en'];
const dicts = { gu, hi, en } as unknown as Record<Lang, Record<string, string>>;
const say = (s: Session, text: string): Out =>
  step(s, localInterpret(text, { step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) }));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const keys = (o: Out) => o.say.map((x) => x.key);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
/** A tap on the welcome screen's card. */
const tap = (lang: Lang): Out => step(newSession(lang), { intent: 'service', text: '', value: ID });
const YES: Record<Lang, string> = { en: 'yes', gu: 'હા', hi: 'हाँ' };
const NO: Record<Lang, string> = { en: 'no', gu: 'ના', hi: 'नहीं' };
const toPapers = (lang: Lang): Session => run(tap(lang).session, YES[lang], YES[lang], YES[lang]);
const sk = () => getSkill(ID)!;

describe('shop registration (Gumasta): the pack', () => {
  it('is a ready form with a short flow: two rules, three papers, four fields', () => {
    const s = sk();
    expect(s.status).toBe('ready');
    expect(catalogueEntry(ID)?.status).toBe('ready');
    expect(s.titleKey).toBe(catalogueEntry(ID)?.titleKey);
    expect((s as unknown as { note: string }).note).toMatch(/AMC\/SMC/);
    expect(s.gates.map((g) => g.id)).toEqual(['shop_in_city', 'shop_first_time']);
    expect(s.documents.map((d) => [d.id, d.picture, d.required])).toEqual([
      ['aadhaar', 'aadhaar_card', true],
      ['shop_pan', 'pan_card', true],
      ['shop_place', 'rent_agreement', true],
    ]);
    expect(s.fields.map((f) => [f.id, f.type])).toEqual([
      ['shop_name', 'person_name'],
      ['shop_owner_name', 'person_name'],
      ['shop_address', 'text'],
      ['shop_business', 'text'],
    ]);
    expect(s.print.qrFields).toEqual(['service', 'shop_name', 'shop_owner_name', 'shop_address', 'shop_business']);
    expect(s.print.watermark).toBe('SAMPLE');
  });

  it('explains each rule in its own words, ending "the counter decides", in all three languages', () => {
    const end: Record<Lang, RegExp> = { en: /The counter decides\.$/, gu: /કાઉન્ટર નક્કી કરશે\.$/, hi: /काउंटर तय करेगा।$/ };
    for (const g of sk().gates) {
      expect(g.failKey).toBe(`${g.askKey}.fail`);
      for (const l of LANGS) expect(t(l, g.failKey), `${l}:${g.id}`).toMatch(end[l]);
    }
  });

  it('knows each paper by words in all three scripts, and points the highlight boxes at its own papers', () => {
    for (const d of sk().documents) {
      expect(d.aliases.some((a) => /[a-z]/.test(a)), d.id).toBe(true);
      expect(d.aliases.some((a) => /[઀-૿]/.test(a)), d.id).toBe(true);
      expect(d.aliases.some((a) => /[ऀ-ॿ]/.test(a)), d.id).toBe(true);
    }
    const where = sk().fields.filter((f) => f.where);
    expect(where.map((f) => [f.id, f.where!.doc])).toEqual([['shop_owner_name', 'aadhaar'], ['shop_address', 'shop_place']]);
    expect(getPicture('rent_agreement').src).toBe('/docs/rent_agreement.svg');
  });

  it('has every text in all three languages, with no number, fee or time in the papers texts', () => {
    const own = Object.keys(dicts.en).filter((k) => /shop/.test(k));
    expect(own.length).toBeGreaterThan(40);
    for (const k of own) for (const l of LANGS) expect(dicts[l][k], `${l}:${k}`).toBeTypeOf('string');
    for (const l of LANGS) for (const k of own.filter((x) => x.startsWith('kb.'))) expect(dicts[l][k], `${l}:${k}`).not.toMatch(/\p{Nd}|₹/u);
  });
});

describe('shop registration (Gumasta): choosing the form', () => {
  it('is reached by voice in Gujarati, Hindi and English', () => {
    const said = ['ગુમાસ્તા લાઇસન્સ કઢાવવું છે', 'મારી દુકાનની નોંધણી કરાવવી છે', 'नई दुकान का गुमास्ता पंजीकरण करवाना है', 'मुझे अपनी दुकान रजिस्टर करवानी है', 'I want to register my shop', 'gumasta registration for my new business'];
    for (const p of said) expect(routeRequest(p).pick, p).toBe(ID);
  });

  it('leaves the requests of the other forms where they were', () => {
    expect(routeRequest('income certificate for my shop').pick).toBe('income-certificate');
    expect(routeRequest('water connection for my shop').pick).toBe('water-drainage-connection');
    expect(routeRequest('I want a driving licence')).toEqual({ pick: null, choices: [] });
    expect(routeRequest('property transfer').pick).toBe('property-name-transfer');
  });

  it('asks the confirm question, then the rules', () => {
    for (const lang of LANGS) {
      const o = tap(lang);
      expect(o.session.step, lang).toBe('REQUEST');
      expect(keys(o), lang).toEqual(['request.confirm.shop']);
      const g = say(o.session, YES[lang]);
      expect(g.session.step, lang).toBe('GATES');
      expect(keys(g), lang).toEqual(['gate.shop.in_city']);
    }
    expect(texts(tap('en'))).toMatch(/register a new shop or business \(Gumasta\)/);
  });
});

describe('shop registration (Gumasta), end to end', () => {
  it('goes from the card to print in English, with a "why?" and a change at the review', () => {
    let s = toPapers('en');
    expect(s.step).toBe('DOCS');
    s = run(s, 'yes');
    expect(s.step).toBe('FIELDS');
    expect(currentField(s)?.id).toBe('shop_name');
    expect(texts(say(s, 'why?'))).toMatch(/written on the registration/);
    s = run(s, 'Shree Ganesh Kirana', 'yes');
    expect(s.answers.shop_name).toMatchObject({ latin: 'SHREE GANESH KIRANA', confirmed: true });
    expect(currentField(s)?.id).toBe('shop_owner_name');
    expect(texts(say(s, 'where do I find this'))).toMatch(/owner's Aadhaar card/);
    s = run(s, 'Nirav Desai', 'yes', 'Shop 4, Sample Complex, Ring Road', 'yes', 'grocery shop', 'yes');
    expect(s.step).toBe('REVIEW');
    expect(rowDisplay(s, sk().fields[2])).toBe('Shop 4, Sample Complex, Ring Road');
    // A change at the review: the detail is asked again, read back, and the review comes back.
    const ch = say(s, 'change the address');
    expect(ch.session.step).toBe('FIELDS');
    expect(currentField(ch.session)?.id).toBe('shop_address');
    s = run(ch.session, 'Shop 7, Sample Market, CG Road', 'yes');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.shop_address.value).toBe('Shop 7, Sample Market, CG Road');
    const printed = say(s, 'yes');
    expect(printed.navigate).toBe('submit');
    expect(Object.keys(JSON.parse(qrPayload(printed.session))).sort()).toEqual(['sample', 'service', 'shop_address', 'shop_business', 'shop_name', 'shop_owner_name']);
  });

  it('goes from the card to print in Gujarati, with a missing paper on the checklist', () => {
    let s = toPapers('gu');
    const missing = say(s, 'ભાડા કરાર નથી');
    expect(missing.session.docs).toEqual({ shop_place: false });
    // One paper said to be missing: why it is needed, what can be brought instead, in one line; "no" keeps the paper on the
    // checklist.
    expect(missing.say.map((x) => x.key)).toEqual(['need.shop_place', 'alt.offer', 'alt.ask']);
    // "No" to all of them: the shop's address is read from this paper, so the form cannot go on without it.
    const stop = say(missing.session, 'ના');
    expect(stop.session.blocked).toBe(true);
    expect(stop.say.map((x) => x.key)).toEqual(['stop.no_form_alt', 'stop.handoff', 'gate.timer_note']);
    // The light bill after all: brought in its place, and the form goes on. The PAN card, which no question reads from, goes on
    // the checklist.
    s = run(stop.session, 'લાઇટ બિલ છે', 'પાન કાર્ડ નથી', 'હા');
    expect(s.step).toBe('FIELDS');
    s = run(s, 'શ્રી ગણેશ કરિયાણા', 'હા', 'નિરવ દેસાઈ', 'હા', 'દુકાન ૪, સેમ્પલ કોમ્પ્લેક્સ, રિંગ રોડ', 'હા', 'કરિયાણું', 'હા');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.shop_owner_name).toMatchObject({ confirmed: true });
    expect(checklist(s).map((c) => [c.id, c.have, c.alt])).toEqual([['aadhaar', true, undefined], ['shop_pan', false, undefined], ['shop_place', true, 'electricity_bill']]);
    expect(say(s, 'હા').navigate).toBe('submit');
  });

  it('changes the shop name, not the owner name, when "the shop name" is said at the review', () => {
    const s = run(toPapers('en'), 'yes', 'Shree Ganesh Kirana', 'yes', 'Nirav Desai', 'yes', 'Shop 4, Ring Road', 'yes', 'tailoring', 'yes');
    expect(s.step).toBe('REVIEW');
    for (const said of ['change the shop name', 'the shop name is wrong']) {
      expect(currentField(say(s, said).session)?.id, said).toBe('shop_name');
    }
    expect(currentField(say(s, "change the owner's name").session)?.id).toBe('shop_owner_name');
    expect(currentField(say(s, 'change the type of business').session)?.id).toBe('shop_business');
  });

  it('stops at a failed rule, explains it, and offers the desk helper', () => {
    const outside = say(run(tap('en').session, 'yes'), 'no');
    expect(outside.session.blocked).toBe(true);
    expect(keys(outside)).toEqual(['gate.shop.in_city.fail', 'gate.handoff', 'gate.timer_note']);
    const again = say(run(tap('hi').session, 'हाँ', 'हाँ'), 'नहीं');
    expect(again.session.blocked).toBe(true);
    expect(texts(again)).toMatch(/पहले पंजीकरण/);
  });

  it('answers questions about its papers from the knowledge base', () => {
    expect(kbAnswer(ID, 'en', 'what if the PAN card is lost?')).toBe('kb.shop_pan.lost');
    expect(kbAnswer(ID, 'en', 'the rent agreement is in my landlord\'s name')).toBe('kb.shop_place.match');
    expect(kbAnswer(ID, 'gu', 'ભાડા કરારની ઝેરોક્ષ ચાલશે?')).toBe('kb.shop_place.copy');
    expect(kbAnswer(ID, 'hi', 'पैन कार्ड खो गया है तो क्या करें?')).toBe('kb.shop_pan.lost');
    expect(kbAnswer(ID, 'en', 'why do you need the aadhaar')).toBe('kb.aadhaar.why_shop');
    const docs = toPapers('en');
    expect(texts(say(docs, 'why do you need the aadhaar?'))).toMatch(/name of the shop's owner/);
    expect(say(docs, "I don't have the PAN card").session.docs).toEqual({ shop_pan: false });
  });
});

describe('shop registration: the shop paper\'s own name is not one brought in its place (QA-18)', () => {
  const HAVE: Record<Lang, (x: string) => string> = { en: (x) => `I have the ${x}`, hi: (x) => `${x} है`, gu: (x) => `${x} છે` };
  const LACK: Record<Lang, (x: string) => string> = { en: (x) => `I don't have the ${x}`, hi: (x) => `${x} नहीं है`, gu: (x) => `${x} નથી` };
  for (const lang of LANGS) {
    it(`[${lang}] saying "${t(lang, 'doc.shop_place')}" records the paper itself, never a property tax bill`, () => {
      const name = t(lang, 'doc.shop_place');
      expect(name).not.toMatch(/tax|कर बिल|वेरा|વેરા/i);
      const had = say(toPapers(lang), HAVE[lang](name));
      expect(had.session.docs).toEqual({ shop_place: true });
      expect(had.session.alts ?? {}).toEqual({});
      const lacked = say(toPapers(lang), LACK[lang](name));
      expect(lacked.session.docs).toEqual({ shop_place: false });
      expect(lacked.session.alts ?? {}).toEqual({});
      expect(keys(lacked)).toEqual(['need.shop_place', 'alt.offer', 'alt.ask']);
    });
  }
  it('the property tax bill said in its place is brought instead, not the paper itself', () => {
    const o = say(say(toPapers('en'), "I don't have the rent agreement").session, 'I have the property tax bill');
    expect(o.session.alts).toEqual({ shop_place: 'property_tax_bill' });
  });
});
