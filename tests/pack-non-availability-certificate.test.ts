import { describe, expect, it } from 'vitest';
import { CATALOGUE, routeRequest } from '../lib/catalogue';
import { getSkill } from '../lib/skills';
import { localInterpret } from '../lib/intents';
import { kbAnswer } from '../lib/kb';
import { hasPicture } from '../lib/pictures';
import { t } from '../lib/i18n';
import { checklist, currentField, expectsYesNo, failedGate, missingDocs, newSession, qrPayload, skillOf, step } from '../lib/engine';
import type { Lang, Out, Session } from '../lib/types';

const ID = 'non-availability-certificate';
const LANGS: Lang[] = ['gu', 'hi', 'en'];
const YES: Record<Lang, string> = { en: 'yes', gu: 'હા', hi: 'हाँ' };
const NO: Record<Lang, string> = { en: 'no', gu: 'ના', hi: 'नहीं' };
const BIRTH = ['birth-cert-name-correction', 'birth-certificate-copy', 'birth-cert-add-name'];

const say = (s: Session, text: string): Out =>
  step(s, localInterpret(text, { step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) }));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const keys = (o: Out) => o.say.map((x) => x.key);
/** A tap on the form's card on the welcome screen. */
const tap = (lang: Lang): Session => step(newSession(lang), { intent: 'service', text: '', value: ID }).session;
/** Tapped and confirmed; it happened in the city; no certificate was ever given. At the papers. */
const atPapers = (lang: Lang): Session => run(tap(lang), YES[lang], YES[lang], NO[lang]);

describe('non-availability certificate: the pack', () => {
  const sk = getSkill(ID)!;

  it('is ready in the catalogue and in the packs, with two rules, three papers and five fields', () => {
    expect(CATALOGUE.find((e) => e.id === ID)?.status).toBe('ready');
    expect(sk.status).toBe('ready');
    expect(sk.titleKey).toBe(CATALOGUE.find((e) => e.id === ID)!.titleKey);
    expect((sk as unknown as { note: string }).note).toMatch(/Form No\. 10/);
    expect(sk.gates.map((g) => [g.id, g.pass])).toEqual([['event_here', true], ['had_certificate', false]]);
    expect(sk.documents.map((d) => [d.id, d.required])).toEqual([['aadhaar', true], ['nac_proof', true], ['nac_affidavit', true]]);
    expect(sk.fields.map((f) => [f.id, f.type])).toEqual([['nac_event', 'text'], ['nac_name', 'person_name'], ['nac_date', 'date'], ['nac_place', 'text'], ['nac_parent', 'person_name']]);
    expect(sk.print.qrFields).toEqual(['service', 'nac_event', 'nac_name', 'nac_date', 'nac_place', 'nac_parent']);
  });

  it('explains each rule in every language, ending with "the counter decides"', () => {
    const end: Record<Lang, RegExp> = { en: /The counter decides\.$/, gu: /કાઉન્ટર નક્કી કરશે\.$/, hi: /काउंटर तय करेगा।$/ };
    for (const g of sk.gates) {
      expect(g.failKey).toBe(`${g.askKey}.fail`);
      for (const l of LANGS) expect(t(l, g.failKey), `${l}:${g.id}`).toMatch(end[l]);
    }
  });

  it('knows each paper by words in all three scripts, and draws each one', () => {
    for (const d of sk.documents) {
      expect(d.aliases.some((a) => /[a-z]/.test(a)), d.id).toBe(true);
      expect(d.aliases.some((a) => /[઀-૿]/.test(a)), d.id).toBe(true);
      expect(d.aliases.some((a) => /[ऀ-ॿ]/.test(a)), d.id).toBe(true);
      expect(hasPicture(d.picture ?? d.id), d.id).toBe(true);
    }
    expect(sk.documents.find((d) => d.id === 'nac_proof')?.picture).toBe('school_leaving_certificate');
    expect(sk.documents.find((d) => d.id === 'nac_affidavit')?.picture).toBe('affidavit');
    expect(sk.fields.filter((f) => f.where).map((f) => [f.id, f.where!.doc])).toEqual([['nac_name', 'nac_proof'], ['nac_date', 'nac_proof'], ['nac_place', 'nac_proof'], ['nac_parent', 'nac_proof']]);
  });
});

describe('non-availability certificate: reaching it', () => {
  it('is reached by its own words, in every language', () => {
    for (const p of ['non-availability certificate', 'NAC', 'no record of my birth', 'અનુપલબ્ધતા પ્રમાણપત્ર', 'જન્મની નોંધ નથી', 'अनुपलब्धता प्रमाणपत्र', 'जन्म का रिकॉर्ड नहीं मिला']) {
      expect(routeRequest(p).pick, p).toBe(ID);
    }
  });

  it('never takes a plain birth certificate request, a copy, or a death certificate', () => {
    for (const p of ['birth certificate', 'જન્મનો દાખલો', 'जन्म प्रमाणपत्र']) expect(routeRequest(p), p).toEqual({ pick: null, choices: BIRTH });
    expect(routeRequest('I lost my birth certificate').pick).toBe('birth-certificate-copy');
    expect(routeRequest('death certificate').pick).toBe('death-certificate-copy');
    expect(routeRequest('certificate')).toEqual({ pick: null, choices: [] });
  });

  it('starts at its own confirm question, at the civic centre (no office note)', () => {
    const o = say(newSession('hi'), 'अनुपलब्धता प्रमाणपत्र चाहिए');
    expect(o.session.step).toBe('REQUEST');
    expect(o.session.skillId).toBe(ID);
    expect(keys(o)).toEqual(['request.confirm.non_availability']);
  });
});

describe('non-availability certificate, end to end', () => {
  it('goes from a tap to print in Gujarati, with the affidavit on the checklist as missing', () => {
    let s = atPapers('gu');
    expect(s.step).toBe('DOCS');
    const missing = say(s, 'સોગંદનામું નથી');
    expect(missing.session.docs).toEqual({ nac_affidavit: false });
    s = run(missing.session, 'હા');
    expect(s.step).toBe('FIELDS');
    expect(missingDocs(s)).toEqual(['nac_affidavit']);
    expect(checklist(s).find((c) => c.id === 'nac_affidavit')?.have).toBe(false);
    expect(currentField(s)?.id).toBe('nac_event');
    s = run(s, 'જન્મ', 'હા', 'રમેશભાઈ પટેલ', 'હા', '૧૨ જૂન ૧૯૭૨', 'હા', 'ઘરે, ખાડિયા', 'હા', 'કનુભાઈ પટેલ', 'હા');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.nac_event.value).toBe('જન્મ');
    expect(s.answers.nac_name).toMatchObject({ value: 'રમેશભાઈ પટેલ', confirmed: true });
    expect(s.answers.nac_date.value).toBe('1972-06-12');
    expect(s.answers.nac_parent.confirmed).toBe(true);
    expect(say(s, 'હા').navigate).toBe('submit');
    expect(Object.keys(JSON.parse(qrPayload(s))).sort()).toEqual(['nac_date', 'nac_event', 'nac_name', 'nac_parent', 'nac_place', 'sample', 'service']);
  });

  it('goes from the request to print in Hindi and English', () => {
    const hi = run(atPapers('hi'), 'हाँ', 'मृत्यु', 'हाँ', 'रमेश पटेल', 'हाँ', '12/06/1972', 'हाँ', 'नगर अस्पताल', 'हाँ', 'कनुभाई पटेल', 'हाँ');
    expect(hi.step).toBe('REVIEW');
    expect(hi.answers.nac_event.value).toBe('मृत्यु');
    const en = run(atPapers('en'), 'yes', 'birth', 'yes', 'Ramesh Patel', 'yes', '12 June 1972', 'yes', 'at home in Khadia', 'yes', 'Kanubhai Patel', 'yes');
    expect(en.step).toBe('REVIEW');
    expect(en.answers.nac_name).toMatchObject({ latin: 'RAMESH PATEL', confirmed: true });
    expect(en.answers.nac_place.value).toBe('at home in Khadia');
  });

  it('stops when the event was outside the city, or a certificate was given, and hands over to an employee', () => {
    for (const lang of LANGS) {
      const away = say(run(tap(lang), YES[lang]), NO[lang]);
      expect(away.session.blocked, lang).toBe(true);
      expect(failedGate(away.session)?.id).toBe('event_here');
      expect(keys(away), lang).toEqual(['gate.nac.in_city.fail', 'gate.handoff', 'gate.timer_note']);
      const given = say(run(tap(lang), YES[lang], YES[lang]), YES[lang]);
      expect(given.session.blocked, lang).toBe(true);
      expect(failedGate(given.session)?.id).toBe('had_certificate');
      expect(keys(given), lang).toEqual(['gate.nac.had_certificate.fail', 'gate.handoff', 'gate.timer_note']);
    }
    expect(texts(say(run(tap('en'), 'yes', 'yes'), 'yes'))).toMatch(/ask for a copy instead.*counter decides/);
  });

  it('changes a value at the review and comes back to the review', () => {
    let s = run(atPapers('en'), 'yes', 'birth', 'yes', 'Ramesh Patel', 'yes', '12 June 1972', 'yes', 'Khadia', 'yes', 'Kanubhai Patel', 'yes');
    expect(s.step).toBe('REVIEW');
    const o = say(s, "change the father's name");
    expect(currentField(o.session)?.id).toBe('nac_parent');
    s = run(o.session, 'Savitaben Patel', 'yes');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.nac_parent.value).toBe('Savitaben Patel');
    expect(s.answers.nac_name.value).toBe('Ramesh Patel');
    const hi = run(atPapers('hi'), 'हाँ', 'जन्म', 'हाँ', 'रमेश पटेल', 'हाँ', '12/06/1972', 'हाँ', 'खाड़िया', 'हाँ', 'कनुभाई पटेल', 'हाँ', 'तारीख बदलनी है', '13/06/1972', 'हाँ');
    expect(hi.step).toBe('REVIEW');
    expect(hi.answers.nac_date.value).toBe('1972-06-13');
  });

  it('answers why, where and paper questions from its own texts', () => {
    const s = run(atPapers('en'), 'yes', 'birth', 'yes');
    expect(currentField(s)?.id).toBe('nac_name');
    expect(keys(say(s, 'why do you need this?'))[0]).toBe('help.why.nac_name');
    expect(keys(say(s, 'where do I find this?'))[0]).toBe('help.where.nac_name');
    expect(keys(say(run(atPapers('gu'), 'હા'), 'આ કેમ જોઈએ?'))[0]).toBe('help.why.nac_event');
    expect(kbAnswer(ID, 'en', 'what if the affidavit is lost?')).toBe('kb.nac_affidavit.lost');
    expect(kbAnswer(ID, 'hi', 'स्कूल लीविंग सर्टिफिकेट की फोटोकॉपी चलेगी?')).toBe('kb.nac_proof.copy');
    expect(kbAnswer(ID, 'gu', 'સોગંદનામું ખોવાઈ ગયું છે')).toBe('kb.nac_affidavit.lost');
    expect(kbAnswer(ID, 'en', 'does the name on my aadhaar have to match?')).toBe('kb.nac.match_aadhaar');
  });
});

describe('non-availability certificate: the proof fits a birth and a death (QA-10)', () => {
  const sk = getSkill(ID)!;
  const proof = sk.documents.find((d) => d.id === 'nac_proof')!;
  it('lists nothing in its place: the hospital record of a birth was offered even for a death, and the event is asked later', () => {
    expect(proof.alternatives ?? []).toEqual([]);
    for (const lang of LANGS) {
      const o = step(atPapers(lang), { intent: 'doc', text: '', docs: { nac_proof: false } });
      // The name, the date, the place and a parent's name are read from it: without it the form stops.
      expect(keys(o)).toEqual(['need.nac_proof', 'stop.no_form', 'stop.handoff', 'gate.timer_note']);
      expect(texts(o)).not.toMatch(/hospital record of the birth|जन्म का अस्पताल|જન્મનો હૉસ્પિટલ/i);
    }
    expect(t('en', 'kb.nac_proof.alt')).not.toMatch(/hospital/i);
  });
  it('a paper from the time of a death is the proof itself, in each language', () => {
    for (const [lang, said] of [['en', 'I have the cremation receipt'], ['hi', 'श्मशान की रसीद है'], ['gu', 'સ્મશાનની પાવતી છે'], ['en', 'I have the hospital record']] as [Lang, string][]) {
      expect(say(atPapers(lang), said).session.docs, said).toEqual({ nac_proof: true });
    }
    // Where to get it names both.
    expect(t('en', 'doc.where.nac_proof')).toMatch(/birth[\s\S]*death/);
    expect(t('hi', 'doc.where.nac_proof')).toMatch(/जन्म[\s\S]*मृत्यु/);
    expect(t('gu', 'doc.where.nac_proof')).toMatch(/જન્મ[\s\S]*મરણ/);
  });
  it('is heard by the Hindi word for proof (QA-17): lacking it stops the form', () => {
    for (const said of ['मेरे पास जन्म या मृत्यु का प्रमाण नहीं है', 'जन्म का प्रमाण नहीं है', 'मृत्यु का प्रमाण नहीं है']) {
      const o = say(atPapers('hi'), said);
      expect(o.session.docs, said).toEqual({ nac_proof: false });
      expect(keys(o), said).toContain('stop.no_form');
      expect(keys(o), said).not.toContain('docs.which');
    }
  });
});
