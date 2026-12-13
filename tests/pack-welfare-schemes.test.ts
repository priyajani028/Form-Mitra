import { describe, expect, it } from 'vitest';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import en from '../i18n/en.json';
import { getSkill } from '../lib/skills';
import { catalogueEntry, routeRequest, searchCatalogue } from '../lib/catalogue';
import { localInterpret } from '../lib/intents';
import { kbAnswer } from '../lib/kb';
import { t } from '../lib/i18n';
import { getPicture } from '../lib/pictures';
import { checklist, currentField, expectsYesNo, newSession, qrPayload, rowDisplay, skillOf, step } from '../lib/engine';
import type { Lang, Out, Session } from '../lib/types';

const ID = 'welfare-schemes';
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
/** Confirms the form, passes the age rule (yes) and the other-pension rule (no). */
const toPapers = (lang: Lang): Session => run(tap(lang).session, YES[lang], YES[lang], NO[lang]);
const sk = () => getSkill(ID)!;

describe('old-age pension (the welfare entry): the pack', () => {
  it('is one ready form, the old-age pension, with a short flow: two rules, three papers, four fields', () => {
    const s = sk();
    expect(s.status).toBe('ready');
    expect(catalogueEntry(ID)?.status).toBe('ready');
    expect(s.titleKey).toBe(catalogueEntry(ID)?.titleKey);
    expect((s as unknown as { note: string }).note).toMatch(/old-age pension/);
    expect(s.gates.map((g) => [g.id, g.pass])).toEqual([['welfare_age', true], ['welfare_other_pension', false]]);
    expect(s.documents.map((d) => [d.id, d.picture, d.required])).toEqual([
      ['aadhaar', 'aadhaar_card', true],
      ['welfare_age_proof', 'birth_certificate', true],
      ['welfare_passbook', 'bank_passbook', true],
    ]);
    expect(s.fields.map((f) => [f.id, f.type])).toEqual([
      ['welfare_name', 'person_name'],
      ['welfare_dob', 'date'],
      ['welfare_relative', 'person_name'],
      ['welfare_bank', 'text'],
    ]);
    expect(s.print.qrFields).toEqual(['service', 'welfare_name', 'welfare_dob', 'welfare_relative', 'welfare_bank']);
    expect(getPicture('bank_passbook').src).toBe('/docs/bank_passbook.svg');
  });

  it('says on its card exactly what the form is, in all three languages', () => {
    const title: Record<Lang, RegExp> = { en: /^Old-age pension$/, gu: /વૃદ્ધ પેન્શન/, hi: /वृद्धावस्था पेंशन/ };
    for (const l of LANGS) {
      expect(t(l, 'svc.welfare.title'), l).toMatch(title[l]);
      expect(t(l, 'svc.welfare.desc'), l).toMatch(l === 'en' ? /old-age pension/ : title[l]);
    }
  });

  it('explains each rule in its own words, ending "the counter decides", in all three languages', () => {
    const end: Record<Lang, RegExp> = { en: /The counter decides\.$/, gu: /કાઉન્ટર નક્કી કરશે\.$/, hi: /काउंटर तय करेगा।$/ };
    for (const g of sk().gates) {
      expect(g.failKey).toBe(`${g.askKey}.fail`);
      for (const l of LANGS) expect(t(l, g.failKey), `${l}:${g.id}`).toMatch(end[l]);
    }
  });

  it('knows each paper by words in all three scripts, and has no number in its papers texts', () => {
    for (const d of sk().documents) {
      expect(d.aliases.some((a) => /[a-z]/.test(a)), d.id).toBe(true);
      expect(d.aliases.some((a) => /[઀-૿]/.test(a)), d.id).toBe(true);
      expect(d.aliases.some((a) => /[ऀ-ॿ]/.test(a)), d.id).toBe(true);
    }
    const own = Object.keys(dicts.en).filter((k) => /welfare/.test(k));
    expect(own.length).toBeGreaterThan(40);
    for (const l of LANGS) for (const k of own) expect(dicts[l][k], `${l}:${k}`).toBeTypeOf('string');
    for (const l of LANGS) for (const k of own.filter((x) => x.startsWith('kb.'))) expect(dicts[l][k], `${l}:${k}`).not.toMatch(/\p{Nd}|₹/u);
  });
});

describe('old-age pension: choosing the form', () => {
  it('is reached by the old-age pension, and by widow assistance or PM SVANidhi as before', () => {
    const said = [
      'old age pension form', 'I want to apply for widow pension', 'PM SVANidhi loan', 'welfare scheme',
      'વૃદ્ધ પેન્શન જોઈએ છે', 'વિધવા સહાયનું ફોર્મ', 'સ્વનિધિ યોજના',
      'वृद्धावस्था पेंशन का फॉर्म भरना है', 'विधवा पेंशन चाहिए', 'स्वनिधि योजना',
    ];
    for (const p of said) expect(routeRequest(p).pick, p).toBe(ID);
  });

  it('says plainly which form this is, after naming the Seva Setu office', () => {
    for (const lang of LANGS) {
      const o = say(newSession(lang), lang === 'en' ? 'widow assistance' : lang === 'gu' ? 'વિધવા સહાય' : 'विधवा सहायता');
      expect(o.session.step, lang).toBe('REQUEST');
      expect(o.session.skillId, lang).toBe(ID);
      expect(keys(o), lang).toEqual(['catalogue.office_note', 'request.confirm.welfare_pension']);
    }
    const en1 = texts(say(newSession('en'), 'PM SVANidhi'));
    expect(en1).toMatch(/Seva Setu/);
    expect(en1).toMatch(/only for the old-age pension/);
    // "No" at that question goes back to the start, with nothing filled.
    const back = say(say(newSession('en'), 'widow pension').session, 'no');
    expect(back.session.step).toBe('WELCOME');
    expect(back.session.skillId).toBeNull();
  });

  it('never takes an income certificate request, which stays with the Jan Seva Kendra form', () => {
    for (const p of ['income certificate', 'I need an income certificate for the pension scheme', 'income certificate for widow pension', 'आय प्रमाणपत्र पेंशन के लिए', 'आय प्रमाणपत्र योजना के लिए', 'આવકનો દાખલો પેન્શન માટે', 'આવકનો દાખલો યોજના માટે']) {
      expect(routeRequest(p).pick, p).toBe('income-certificate');
    }
    expect(searchCatalogue('income').map((e) => e.id)).toEqual(['income-certificate']);
    expect(searchCatalogue('pension').map((e) => e.id)).toEqual([ID]);
  });
});

describe('old-age pension, end to end', () => {
  it('goes from the card to print in Hindi, with a change of the date at the review', () => {
    let s = toPapers('hi');
    expect(s.step).toBe('DOCS');
    s = run(s, 'हाँ');
    expect(s.step).toBe('FIELDS');
    expect(currentField(s)?.id).toBe('welfare_name');
    s = run(s, 'रमणभाई पटेल', 'हाँ', '12/03/1958', 'हाँ', 'कांतिलाल पटेल', 'हाँ', 'सिटी सैम्पल बैंक, रिंग रोड शाखा', 'हाँ');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.welfare_dob.value).toBe('1958-03-12');
    const ch = say(s, 'जन्म तिथि बदलनी है');
    expect(currentField(ch.session)?.id).toBe('welfare_dob');
    s = run(ch.session, '14/03/1958', 'हाँ');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.welfare_dob.value).toBe('1958-03-14');
    const printed = say(s, 'हाँ');
    expect(printed.navigate).toBe('submit');
    expect(Object.keys(JSON.parse(qrPayload(printed.session))).sort()).toEqual(['sample', 'service', 'welfare_bank', 'welfare_dob', 'welfare_name', 'welfare_relative']);
  });

  it('goes from the card to print in English, with a "why?" and a paper brought in place of another', () => {
    let s = toPapers('en');
    // The post office passbook is offered in its place: the bank details are then read from it.
    s = run(s, "I don't have the passbook", 'yes', 'yes');
    expect(s.step).toBe('FIELDS');
    expect(s.alts).toEqual({ welfare_passbook: 'post_office_passbook' });
    expect(texts(say(s, 'why?'))).toMatch(/pension is given in this name/);
    s = run(s, 'Ramanbhai Patel', 'yes');
    expect(texts(say(s, 'where do I find this'))).toMatch(/age proof/);
    s = run(s, '12 March 1958', 'yes', 'Kantilal Patel', 'yes', 'City Sample Bank, Ring Road branch', 'yes');
    expect(s.step).toBe('REVIEW');
    expect(rowDisplay(s, sk().fields[3])).toBe('City Sample Bank, Ring Road branch');
    expect(checklist(s).find((c) => c.id === 'welfare_passbook')).toMatchObject({ have: true, alt: 'post_office_passbook' });
    expect(currentField(say(s, "change the father's name").session)?.id).toBe('welfare_relative');
    expect(say(s, 'yes').navigate).toBe('submit');
  });

  it('stops when the applicant is under 60, or already gets another government pension', () => {
    const young = say(run(tap('gu').session, 'હા'), 'ના');
    expect(young.session.blocked).toBe(true);
    expect(keys(young)).toEqual(['gate.welfare.age.fail', 'gate.handoff', 'gate.timer_note']);
    const other = say(run(tap('en').session, 'yes', 'yes'), 'yes');
    expect(other.session.blocked).toBe(true);
    expect(keys(other)).toEqual(['gate.welfare.other_pension.fail', 'gate.handoff', 'gate.timer_note']);
    // "Go back" returns to the rule question.
    expect(say(other.session, 'go back').session.blocked).toBe(false);
  });

  it('answers questions about its papers from the knowledge base', () => {
    expect(kbAnswer(ID, 'en', 'what if the passbook is lost?')).toBe('kb.welfare_passbook.lost');
    expect(kbAnswer(ID, 'en', 'what else can I bring instead of the age proof?')).toBe('kb.welfare_age_proof.alt');
    expect(kbAnswer(ID, 'hi', 'पासबुक की फोटोकॉपी चलेगी?')).toBe('kb.welfare_passbook.copy');
    expect(kbAnswer(ID, 'gu', 'ઉંમરનો પુરાવો ન હોય તો?')).toBe('kb.welfare_age_proof.lost');
    const docs = toPapers('en');
    expect(texts(say(docs, 'why do you need the aadhaar?'))).toMatch(/applicant's name and identity/);
  });
});
