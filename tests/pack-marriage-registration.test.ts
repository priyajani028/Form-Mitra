import { describe, expect, it } from 'vitest';
import { docsFromText, localInterpret } from '../lib/intents';
import { checklist, currentField, expectsYesNo, newSession, qrPayload, skillOf, step } from '../lib/engine';
import { CATALOGUE, routeRequest, type CatalogueEntry } from '../lib/catalogue';
import { getSkill } from '../lib/skills';
import { getPicture, pictureOf } from '../lib/pictures';
import { t } from '../lib/i18n';
import type { Lang, Out, Session } from '../lib/types';

/**
 * Marriage registration (Gujarat Registration of Marriages Act, 2006; AMC and SMC ward or zone offices), walked turn by turn
 * through the engine with the offline rules: the request, two rule questions, three papers, five details, the review and print.
 */

const ID = 'marriage-registration';
const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const keys = (o: Out) => o.say.map((x) => x.key);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const tap = (s: Session, id: string): Out => step(s, { intent: 'service', text: '', value: id });
const YES: Record<Lang, string> = { en: 'yes', gu: 'હા', hi: 'हाँ' };
const NO: Record<Lang, string> = { en: 'no', gu: 'ના', hi: 'नहीं' };
const sk = getSkill(ID)!;

/** Each value, then a yes to its read-back. */
const fill = (s: Session, ...values: string[]) => values.reduce((acc, v) => run(acc, v, YES[acc.lang]), s);
/** From a tap on the card, through the form question and both rules, to the papers. */
const atPapers = (lang: Lang) => run(tap(newSession(lang), ID).session, YES[lang], YES[lang], YES[lang]);

describe('marriage registration: the pack', () => {
  it('is ready, keeps to the essentials, and says what it follows', () => {
    expect(sk.status).toBe('ready');
    expect(CATALOGUE.find((e) => e.id === ID)?.status).toBe('ready');
    expect(sk.gates.map((g) => g.id)).toEqual(['married_here', 'ages']);
    expect(sk.documents.map((d) => d.id)).toEqual(['marriage_ids', 'marriage_age_proof', 'marriage_invitation']);
    expect(sk.fields.map((f) => f.id)).toEqual(['husband_name', 'wife_name', 'marriage_date', 'marriage_place', 'witness_name']);
    expect(sk.print.qrFields).toEqual(['service', ...sk.fields.map((f) => f.id)]);
    const note = (sk as unknown as { note: string }).note;
    expect(note).toMatch(/Gujarat Registration of Marriages Act, 2006/);
    expect(note).toMatch(/confirm with the corporation/);
  });

  it('explains each rule in its own words, ending "the counter decides", in all three languages', () => {
    const end: Record<Lang, RegExp> = { en: /The counter decides\.$/, gu: /કાઉન્ટર નક્કી કરશે\.$/, hi: /काउंटर तय करेगा।$/ };
    for (const g of sk.gates) {
      expect(g.failKey).toBe(`${g.askKey}.fail`);
      for (const l of ['en', 'gu', 'hi'] as Lang[]) expect(t(l, g.failKey), `${l}:${g.id}`).toMatch(end[l]);
    }
  });

  it('knows each paper by words in all three scripts, and draws the wedding card it points at', () => {
    for (const d of sk.documents) {
      expect(d.aliases.some((a) => /[a-z]/.test(a)), `${d.id} latin`).toBe(true);
      expect(d.aliases.some((a) => /[઀-૿]/.test(a)), `${d.id} gujarati`).toBe(true);
      expect(d.aliases.some((a) => /[ऀ-ॿ]/.test(a)), `${d.id} devanagari`).toBe(true);
    }
    expect(getPicture('wedding_invitation').src).toBe('/docs/wedding_invitation.svg');
    expect(pictureOf(sk.documents, 'marriage_ids').id).toBe('aadhaar_card');
    expect(pictureOf(sk.documents, 'marriage_age_proof').id).toBe('birth_certificate');
    const boxed = sk.fields.filter((f) => f.where).map((f) => [f.id, f.where!.doc]);
    expect(boxed).toEqual([['husband_name', 'marriage_invitation'], ['wife_name', 'marriage_invitation'], ['marriage_date', 'marriage_invitation'], ['marriage_place', 'marriage_invitation']]);
  });
});

describe('marriage registration: choosing it', () => {
  it('starts from its card with the ward-office note, then its own confirm question', () => {
    const o = tap(newSession('en'), ID);
    expect(o.session).toMatchObject({ step: 'REQUEST', skillId: ID });
    expect(keys(o)).toEqual(['catalogue.office_note', 'request.confirm.marriage']);
    expect(texts(o)).toMatch(/Ward office/);
  });

  it('is found from a sentence in each language', () => {
    for (const [lang, said] of [['gu', 'મારે લગ્નની નોંધણી કરાવવી છે'], ['hi', 'शादी का रजिस्ट्रेशन करवाना है'], ['en', 'we got married and need the certificate']] as [Lang, string][]) {
      const o = say(newSession(lang), said);
      expect(o.session.skillId, lang).toBe(ID);
      expect(keys(o), lang).toEqual(['catalogue.office_note', 'request.confirm.marriage']);
    }
  });

  it('leaves requests for the other forms where they were, even when a husband or wife is named', () => {
    const pick = (q: string) => routeRequest(q).pick;
    expect(pick('copy of my son\'s birth certificate')).toBe('birth-certificate-copy');
    expect(pick('my wife lost her birth certificate, I need a copy')).toBe('birth-certificate-copy');
    expect(pick('transfer the property tax to my wife\'s name')).toBe('property-name-transfer');
    expect(pick('पत्नी का आय प्रमाणपत्र चाहिए')).toBe('income-certificate');
    expect(pick('પતિના જન્મના દાખલાની નકલ જોઈએ છે')).toBe('birth-certificate-copy');
    expect(routeRequest('birth certificate').choices).toEqual(['birth-cert-name-correction', 'birth-certificate-copy', 'birth-cert-add-name']);
  });

  it('a listed-only service at a ward office still gets the honest line, then the office note', () => {
    const entry: CatalogueEntry = {
      id: 'listed-only-service', status: 'planned', category: 'marriage', office: 'ward_office',
      titleKey: 'catalogue.not_ready', descriptionKey: 'catalogue.not_ready', triggers: { gu: [], hi: [], en: [] },
    };
    CATALOGUE.push(entry);
    try {
      const o = tap(newSession('en'), entry.id);
      expect(o.session).toMatchObject({ step: 'WELCOME', skillId: null });
      expect(keys(o)).toEqual(['catalogue.planned', 'catalogue.office_note']);
    } finally {
      CATALOGUE.splice(CATALOGUE.indexOf(entry), 1);
    }
  });
});

describe('marriage registration, end to end', () => {
  it('goes from a tap to print in English, with a "why?" on the way', () => {
    let s = tap(newSession('en'), ID).session;
    expect(keys(say(s, 'yes'))).toEqual(['gate.marriage.here']);
    s = run(s, 'yes', 'yes');
    expect(keys(say(s, 'why?'))).toEqual(['help.why.gate', 'gate.marriage.ages']);
    s = run(s, 'yes');
    expect(s.step).toBe('DOCS');
    s = run(s, 'yes');
    expect(currentField(s)?.id).toBe('husband_name');
    const why = say(s, 'why do you need this?');
    expect(keys(why)).toEqual(['help.why.marriage_husband', 'field.marriage_husband.ask']);
    expect(why.session).toEqual(s);
    expect(keys(say(s, 'where do I find it?'))[0]).toBe('help.where.marriage_husband');
    s = fill(s, 'Rohan Kiritbhai Mehta', 'Priya Sureshbhai Desai', '15 February 2026', 'Sample Party Plot, Navrangpura', 'Meena Shah');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.husband_name).toMatchObject({ latin: 'ROHAN KIRITBHAI MEHTA', confirmed: true });
    expect(s.answers.marriage_date.value).toBe('2026-02-15');
    expect(checklist(s).map((c) => [c.id, c.have])).toEqual([['marriage_ids', true], ['marriage_age_proof', true], ['marriage_invitation', true]]);
    expect(say(s, 'yes').navigate).toBe('submit');
    expect(JSON.parse(qrPayload(s))).toEqual({
      service: ID, husband_name: 'ROHAN KIRITBHAI MEHTA', wife_name: 'PRIYA SURESHBHAI DESAI', marriage_date: '2026-02-15',
      marriage_place: 'Sample Party Plot, Navrangpura', witness_name: 'MEENA SHAH', sample: 'true',
    });
  });

  it('goes from a spoken request to print in Gujarati, noting a missing ID', () => {
    let s = run(newSession('gu'), 'મારે લગ્નની નોંધણી કરાવવી છે', 'હા', 'હા', 'હા');
    expect(s.step).toBe('DOCS');
    const missing = say(s, 'આધાર નથી');
    expect(missing.session.docs).toEqual({ marriage_ids: false });
    // No question reads from the IDs: with none of what may replace them, they go on the checklist and the form goes on.
    s = run(missing.session, 'ના', 'હા');
    expect(s.step).toBe('FIELDS');
    s = fill(s, 'રોહન મહેતા', 'પ્રિયા દેસાઈ', '15 ફેબ્રુઆરી 2026', 'સેમ્પલ પાર્ટી પ્લોટ, નવરંગપુરા', 'મીના શાહ');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.wife_name).toMatchObject({ value: 'પ્રિયા દેસાઈ', latin: 'PRIYA DESAI' });
    expect(checklist(s).find((c) => c.id === 'marriage_ids')?.have).toBe(false);
    expect(say(s, 'હા').navigate).toBe('submit');
  });

  it('offers the marriage affidavit for a missing wedding card, stops when there is neither, and goes on when it is found', () => {
    const s = run(newSession('gu'), 'મારે લગ્નની નોંધણી કરાવવી છે', 'હા', 'હા', 'હા');
    const offer = say(s, 'કંકોત્રી નથી');
    expect(offer.session.docs).toEqual({ marriage_invitation: false });
    expect(offer.session.altAsk).toEqual({ doc: 'marriage_invitation' });
    expect(keys(offer)).toEqual(['need.marriage_invitation', 'alt.offer', 'alt.ask']);
    const stop = say(offer.session, 'ના');
    expect(stop.session.blocked).toBe(true);
    expect(keys(stop)).toEqual(['stop.no_form_alt', 'stop.handoff', 'gate.timer_note']);
    expect(texts(stop)).toContain(t('gu', 'prove.marriage'));
    const found = run(stop.session, 'મળી ગયું', 'હા');
    expect(found.step).toBe('FIELDS');
    expect(found.docs.marriage_invitation).toBe(true);
  });

  it('never takes a wedding photo for the invitation card: a photo shows neither the names nor the date', () => {
    const photo: Record<Lang, string> = { en: 'I have the wedding photo', gu: 'મારી પાસે લગ્નનો ફોટો છે', hi: 'मेरे पास शादी की फोटो है' };
    for (const lang of ['en', 'gu', 'hi'] as Lang[]) {
      expect(docsFromText(sk, photo[lang]).marriage_invitation, lang).toBeUndefined();
      expect(docsFromText(sk, `${photo[lang]}, ${t(lang, 'doc.marriage_invitation')} ${NO[lang]}`).marriage_invitation, lang).not.toBe(true);
      expect(t(lang, 'doc.marriage_invitation'), lang).not.toMatch(/photo|फोटो|ફોટો/i);
    }
  });

  it('answers questions about the papers from the knowledge base, in Hindi and English', () => {
    const hi = atPapers('hi');
    expect(keys(say(hi, 'आधार की फोटोकॉपी चलेगी?'))).toEqual(['kb.marriage_ids.copy', 'docs.ask']);
    expect(keys(say(hi, 'कार्ड खो गया तो?'))).toEqual(['kb.marriage_invitation.lost', 'docs.ask']);
    expect(say(hi, 'जन्म प्रमाणपत्र नहीं है').session.docs).toEqual({ marriage_age_proof: false });
    const en = atPapers('en');
    // A PAN card is not listed in place of the Aadhaar: said plainly, then why the paper is needed, what is listed, and "Do
    // you have one of these?".
    expect(keys(say(en, 'is a PAN card accepted?'))).toEqual(['alt.not_listed', 'need.marriage_ids', 'kb.marriage_ids.alt', 'alt.ask']);
    expect(say(en, "I don't have the Aadhaar card").session.docs).toEqual({ marriage_ids: false });
  });

  it('stops at a failed rule and hands over to an employee', () => {
    for (const lang of ['en', 'gu', 'hi'] as Lang[]) {
      const at = run(tap(newSession(lang), ID).session, YES[lang], YES[lang]);
      expect(at.gateIdx, lang).toBe(1);
      const o = say(at, NO[lang]);
      expect(o.session.blocked, lang).toBe(true);
      expect(keys(o), lang).toEqual(['gate.marriage.ages.fail', 'gate.handoff', 'gate.timer_note']);
    }
    const away = say(run(tap(newSession('en'), ID).session, 'yes'), 'no');
    expect(away.session.blocked).toBe(true);
    expect(texts(away)).toMatch(/city where the wedding took place/);
  });

  it('changes a value at the review and comes back to it', () => {
    let s = fill(run(atPapers('en'), 'yes'), 'Rohan Mehta', 'Priya Desai', '15 February 2026', 'Sample Party Plot', 'Meena Shah');
    expect(s.step).toBe('REVIEW');
    const change = say(s, "change the wife's name");
    expect(change.session).toMatchObject({ step: 'FIELDS', fieldIdx: 1 });
    expect(keys(change)).toEqual(['change.start', 'field.marriage_wife.ask']);
    s = run(change.session, 'Priya Shah', 'yes');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.wife_name).toMatchObject({ latin: 'PRIYA SHAH', confirmed: true });
    expect(s.answers.husband_name.latin).toBe('ROHAN MEHTA');
    s = run(s, 'change the date', '16 February 2026', 'yes');
    expect(s.answers.marriage_date.value).toBe('2026-02-16');
    expect(s.step).toBe('REVIEW');
    // Three names: "change the name" asks which detail, and stays at the review.
    const which = say(s, 'change the name');
    expect(keys(which)).toEqual(['review.change']);
    expect(which.session.step).toBe('REVIEW');
  });
});
