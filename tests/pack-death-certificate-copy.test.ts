import { describe, expect, it } from 'vitest';
import { CATALOGUE, routeRequest } from '../lib/catalogue';
import { getSkill } from '../lib/skills';
import { localInterpret } from '../lib/intents';
import { kbAnswer } from '../lib/kb';
import { hasPicture } from '../lib/pictures';
import { t } from '../lib/i18n';
import { checklist, currentField, expectsYesNo, failedGate, newSession, qrPayload, rowDisplay, skillOf, step } from '../lib/engine';
import type { Lang, Out, Session } from '../lib/types';

const ID = 'death-certificate-copy';
const LANGS: Lang[] = ['gu', 'hi', 'en'];
const YES: Record<Lang, string> = { en: 'yes', gu: 'હા', hi: 'हाँ' };
const NO: Record<Lang, string> = { en: 'no', gu: 'ના', hi: 'नहीं' };

const say = (s: Session, text: string): Out =>
  step(s, localInterpret(text, { step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) }));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const keys = (o: Out) => o.say.map((x) => x.key);
/** A tap on the form's card on the welcome screen. */
const tap = (lang: Lang): Session => step(newSession(lang), { intent: 'service', text: '', value: ID }).session;
/** Tapped, confirmed, through the rule question, papers all at hand: at the first field. */
const toFields = (lang: Lang): Session => run(tap(lang), YES[lang], YES[lang], YES[lang]);

describe('copy of a death certificate: the pack', () => {
  const sk = getSkill(ID)!;

  it('is ready in the catalogue and in the packs, with one rule, three papers and four fields', () => {
    expect(CATALOGUE.find((e) => e.id === ID)?.status).toBe('ready');
    expect(sk.status).toBe('ready');
    expect(sk.titleKey).toBe(CATALOGUE.find((e) => e.id === ID)!.titleKey);
    expect((sk as unknown as { note: string }).note).toMatch(/AMC\/SMC/);
    expect(sk.gates.map((g) => g.id)).toEqual(['registered_here']);
    expect(sk.documents.map((d) => [d.id, d.required])).toEqual([['aadhaar', true], ['death_old_copy', false], ['death_cremation', false]]);
    expect(sk.fields.map((f) => [f.id, f.type])).toEqual([['death_name', 'person_name'], ['death_date', 'date'], ['death_place', 'text'], ['death_relation', 'text']]);
    expect(sk.print.qrFields).toEqual(['service', 'death_name', 'death_date', 'death_place', 'death_relation']);
  });

  it('explains its rule in every language, ending with "the counter decides"', () => {
    const end: Record<Lang, RegExp> = { en: /The counter decides\.$/, gu: /કાઉન્ટર નક્કી કરશે\.$/, hi: /काउंटर तय करेगा।$/ };
    for (const g of sk.gates) {
      expect(g.failKey).toBe(`${g.askKey}.fail`);
      for (const l of LANGS) expect(t(l, g.failKey), l).toMatch(end[l]);
    }
  });

  it('knows each paper by words in all three scripts, and draws each one', () => {
    for (const d of sk.documents) {
      expect(d.aliases.some((a) => /[a-z]/.test(a)), d.id).toBe(true);
      expect(d.aliases.some((a) => /[઀-૿]/.test(a)), d.id).toBe(true);
      expect(d.aliases.some((a) => /[ऀ-ॿ]/.test(a)), d.id).toBe(true);
      expect(hasPicture(d.picture ?? d.id), d.id).toBe(true);
    }
    expect(sk.documents.find((d) => d.id === 'death_old_copy')?.picture).toBe('death_certificate');
    expect(sk.documents.find((d) => d.id === 'death_cremation')?.picture).toBe('cremation_receipt');
    expect(sk.fields.filter((f) => f.where).map((f) => f.where!.doc)).toEqual(['death_old_copy', 'death_old_copy', 'death_old_copy', 'death_cremation']);
  });
});

describe('copy of a death certificate: reaching it', () => {
  it('is reached by a death word, in every language', () => {
    for (const p of ['death certificate', 'I need a copy of my father\'s death certificate', 'મરણનો દાખલો', 'મૃત્યુ પ્રમાણપત્રની નકલ', 'मृत्यु प्रमाणपत्र की कॉपी चाहिए', 'मौत का प्रमाणपत्र']) {
      expect(routeRequest(p).pick, p).toBe(ID);
    }
  });

  it('leaves "copy" alone, and the birth certificate copy with the birth form', () => {
    for (const p of ['I need a copy', 'copy', 'નકલ જોઈએ છે', 'कॉपी चाहिए']) expect(routeRequest(p), p).toEqual({ pick: null, choices: [] });
    for (const p of ["copy of my son's birth certificate", 'I lost my birth certificate', 'જન્મના દાખલાની નકલ', 'जन्म प्रमाणपत्र की नकल चाहिए']) {
      expect(routeRequest(p).pick, p).toBe('birth-certificate-copy');
    }
  });

  it('starts at its own confirm question, at the civic centre (no office note)', () => {
    const o = say(newSession('en'), 'I need a copy of my mother\'s death certificate');
    expect(o.session.step).toBe('REQUEST');
    expect(o.session.skillId).toBe(ID);
    expect(keys(o)).toEqual(['request.confirm.death_copy']);
  });
});

describe('copy of a death certificate, end to end', () => {
  it('goes from a tap to print in Gujarati, skipping the receipt it does not have', () => {
    let s = run(tap('gu'), 'હા', 'હા');
    expect(s.step).toBe('DOCS');
    const missing = say(s, 'સ્મશાનની પાવતી નથી');
    expect(missing.session.docs).toEqual({ death_cremation: false });
    s = run(missing.session, 'હા');
    expect(s.step).toBe('FIELDS');
    expect(checklist(s).map((c) => [c.id, c.have, c.optional ?? false])).toEqual([['aadhaar', true, false], ['death_old_copy', true, true], ['death_cremation', false, true]]);
    s = run(s, 'હસમુખભાઈ શાહ', 'હા', '૩ ફેબ્રુઆરી ૨૦૨૪', 'હા', 'નગર હૉસ્પિટલ', 'હા', 'દીકરી', 'હા');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.death_name).toMatchObject({ value: 'હસમુખભાઈ શાહ', confirmed: true });
    expect(s.answers.death_date.value).toBe('2024-02-03');
    expect(s.answers.death_place.value).toBe('નગર હૉસ્પિટલ');
    expect(s.answers.death_relation.value).toBe('દીકરી');
    expect(say(s, 'હા').navigate).toBe('submit');
    expect(Object.keys(JSON.parse(qrPayload(s))).sort()).toEqual(['death_date', 'death_name', 'death_place', 'death_relation', 'sample', 'service']);
  });

  it('goes from the request to print in Hindi and English', () => {
    const hi = run(toFields('hi'), 'हसमुख शाह', 'हाँ', '03/02/2024', 'हाँ', 'नगर अस्पताल', 'हाँ', 'बेटी', 'हाँ');
    expect(hi.step).toBe('REVIEW');
    expect(hi.answers.death_relation.value).toBe('बेटी');
    const en = run(toFields('en'), 'Hasmukh Shah', 'yes', '3 February 2024', 'yes', 'City Hospital', 'yes', 'daughter', 'yes');
    expect(en.step).toBe('REVIEW');
    expect(en.answers.death_name).toMatchObject({ latin: 'HASMUKH SHAH', confirmed: true });
    expect(rowDisplay(en, getSkill(ID)!.fields[1])).toBe('3 February 2024');
  });

  it('stops at the rule when the death was not registered here, and hands over to an employee', () => {
    for (const lang of LANGS) {
      const at = run(tap(lang), YES[lang]);
      expect(at.step).toBe('GATES');
      const o = say(at, NO[lang]);
      expect(o.session.blocked, lang).toBe(true);
      expect(failedGate(o.session)?.id).toBe('registered_here');
      expect(keys(o), lang).toEqual(['gate.death.registered.fail', 'gate.handoff', 'gate.timer_note']);
    }
    expect(texts(say(run(tap('en'), 'yes'), 'no'))).toMatch(/only for deaths registered in Ahmedabad.*counter decides/);
  });

  it('changes a value at the review and comes back to the review', () => {
    let s = run(toFields('en'), 'Hasmukh Shah', 'yes', '3 February 2024', 'yes', 'City Hospital', 'yes', 'son', 'yes');
    expect(s.step).toBe('REVIEW');
    const o = say(s, 'change the date of death');
    expect(o.session.step).toBe('FIELDS');
    expect(currentField(o.session)?.id).toBe('death_date');
    s = run(o.session, '4 February 2024', 'yes');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.death_date.value).toBe('2024-02-04');
    expect(s.answers.death_name.value).toBe('Hasmukh Shah');
    const gu = run(toFields('gu'), 'હસમુખ શાહ', 'હા', '3/2/2024', 'હા', 'નગર હૉસ્પિટલ', 'હા', 'દીકરો', 'હા', 'મરણ સ્થળ બદલવું છે', 'ઘરે, ખાડિયા', 'હા');
    expect(gu.step).toBe('REVIEW');
    expect(gu.answers.death_place.value).toBe('ઘરે, ખાડિયા');
  });

  it('answers why, where and paper questions from its own texts', () => {
    const s = toFields('en');
    expect(keys(say(s, 'why do you need this?'))[0]).toBe('help.why.death_name');
    expect(keys(say(s, 'where do I find this?'))[0]).toBe('help.where.death_name');
    expect(keys(say(run(toFields('gu'), 'હસમુખ શાહ', 'હા', '3/2/2024', 'હા'), 'આ કેમ જોઈએ?'))[0]).toBe('help.why.death_place');
    expect(kbAnswer(ID, 'en', 'what if I lost the old copy?')).toBe('kb.death_old_copy.lost');
    expect(kbAnswer(ID, 'en', 'does the name on the aadhaar have to match?')).toBe('kb.death_copy.match_aadhaar');
    expect(kbAnswer(ID, 'hi', 'श्मशान की रसीद की फोटोकॉपी चलेगी?')).toBe('kb.death_cremation.copy');
    expect(kbAnswer(ID, 'gu', 'સ્મશાનની પાવતી ખોવાઈ ગઈ છે')).toBe('kb.death_cremation.lost');
  });
});
