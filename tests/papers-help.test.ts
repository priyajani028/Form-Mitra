import { describe, expect, it } from 'vitest';
import { getSkill } from '../lib/skills';
import { checklist, expectsYesNo, newSession, paperStatus, pickAlt, skillOf, step, toggleDoc } from '../lib/engine';
import { localInterpret } from '../lib/intents';
import { inline, insteadLabel } from '../lib/papers';
import { buildSystemPrompt, turnMessage } from '../lib/adapters/prompt';
import { sanitize } from '../lib/adapters/sanitize';
import { sourcesFor } from '../lib/adapters/citableTexts';
import { mergeReply, modelContext, prepareTurn, readReply, stepCode } from '../lib/turn';
import type { Interp, Lang, Out, Session } from '../lib/types';

/**
 * Papers help (docs/papers-sources.md): why a paper is needed, what it is and where to get it, and what can be brought
 * instead. These tests drive the engine with labels as a model would send them; the phrase tests further down say the same
 * things in words, offline.
 */

const keys = (o: Out) => o.say.map((x) => x.key);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const model = (s: Session, i: Omit<Interp, 'text'> & { text?: string }): Out => step(s, { text: '', confidence: 0.9, ...i });
const YES: Interp = { intent: 'yes', text: 'yes' };
const NO: Interp = { intent: 'no', text: 'no' };

/** At the papers step of a form: confirmed, every rule question passed. */
function atDocs(id: string, lang: Lang = 'en'): Session {
  let s = step(newSession(lang), { intent: 'service', text: '', value: id }).session;
  s = step(s, YES).session;
  for (const g of getSkill(id)!.gates) s = step(s, g.pass ? YES : NO).session;
  expect(s.step).toBe('DOCS');
  return s;
}

describe('"I don\'t have it": what can be brought instead is offered', () => {
  it('offers the alternatives of the missing paper, shows that paper, and changes nothing else yet', () => {
    const o = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    // Just said to be missing: why it is needed, then what can be brought in its place, in one short line.
    expect(keys(o)).toEqual(['need.address_proof', 'alt.offer', 'alt.ask']);
    expect(texts(o)).toBe(
      'The electricity bill is asked for as proof of your address. In its place, the counter may take a paper that shows the same: ration card, water bill or bank passbook. Do you have one of these?',
    );
    expect(o.paper).toBe('address_proof');
    expect(o.session.altAsk).toEqual({ doc: 'address_proof' });
    expect(o.session.docs).toEqual({ address_proof: false });
  });

  it('"yes, the ration card" covers the paper, and the papers question goes on', () => {
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    const o = model(offer.session, { intent: 'yes', alt: 'ration_card', text: 'yes, the ration card' });
    expect(keys(o)).toEqual(['alt.noted', 'docs.rest']);
    expect(texts(o)).toBe('Noted: ration card instead of address proof. And do you have the other papers?');
    expect(o.session.altAsk).toBeNull();
    expect(o.session.docs.address_proof).toBe(true);
    expect(o.session.alts).toEqual({ address_proof: 'ration_card' });
    const done = step(o.session, YES);
    expect(keys(done)[0]).toBe('docs.all');
    expect(done.session.step).toBe('FIELDS');
    expect(paperStatus(done.session)).toEqual([
      { id: 'aadhaar', status: 'have' },
      { id: 'address_proof', status: 'alt', alt: 'ration_card' },
      { id: 'income_proof', status: 'have' },
    ]);
    expect(checklist(done.session).find((c) => c.id === 'address_proof')).toEqual({ id: 'address_proof', labelKey: 'doc.address_proof', have: true, alt: 'ration_card' });
  });

  it('a plain "yes" with several to choose from asks which one, then takes it by name', () => {
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    const which = step(offer.session, YES);
    expect(keys(which)).toEqual(['alt.which']);
    expect(which.session.altAsk).toEqual({ doc: 'address_proof', which: true });
    expect(which.paper).toBe('address_proof');
    const o = model(which.session, { intent: 'doc', alt: 'water_bill', text: 'the water bill' });
    expect(keys(o)[0]).toBe('alt.noted');
    expect(o.session.alts).toEqual({ address_proof: 'water_bill' });
  });

  it('a plain "yes" with only one alternative takes that one', () => {
    const offer = model(atDocs('welfare-schemes'), { intent: 'doc', docs: { welfare_passbook: false } });
    expect(keys(offer)).toEqual(['need.welfare_passbook', 'alt.offer', 'alt.ask']);
    const o = step(offer.session, YES);
    expect(texts(o)).toMatch(/^Noted: post office passbook instead of /);
    expect(o.session.alts).toEqual({ welfare_passbook: 'post_office_passbook' });
  });

  it('"no" puts the paper on the checklist with one line on where to get it, and goes on', () => {
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    const o = step(offer.session, NO);
    expect(keys(o)).toEqual(['alt.missing', 'doc.where.address_proof', 'docs.rest']);
    expect(o.session.docs).toEqual({ address_proof: false });
    expect(o.session.altAsk).toBeNull();
    const done = step(o.session, YES);
    expect(done.session.step).toBe('FIELDS');
    // Named, and "goes on your checklist" said, when it was declined: the closing line says neither again.
    expect(keys(done)[0]).toBe('docs.go_on');
    expect(checklist(done.session).find((c) => c.id === 'address_proof')?.have).toBe(false);
    expect(paperStatus(done.session)[1]).toEqual({ id: 'address_proof', status: 'missing' });
  });

  it('with nothing listed in its place, says why it is needed, notes it on the checklist and goes on; the rest is said when asked', () => {
    // The shop's PAN card: nothing is listed in its place, and no question reads from it.
    const o = model(atDocs('shop-establishment-registration'), { intent: 'doc', docs: { shop_pan: false } });
    expect(keys(o)).toEqual(['need.shop_pan', 'alt.none_list', 'docs.rest']);
    expect(texts(o)).toBe(
      "The owner's PAN card is asked for because the registration records the owner's PAN. Nothing else is listed in its place, so it goes on your checklist. And do you have the other papers?",
    );
    // Asked straight after, the same paper gets the full answer: why nothing can be brought instead, and where to get it. Its
    // reason was just said, so it is not said again.
    const asked = model(o.session, { intent: 'question', alt: 'any', doc: 'shop_pan', text: 'what else can I bring for the PAN?' });
    expect(keys(asked).slice(0, 2)).toEqual(['kb.shop_pan.alt', 'doc.where.shop_pan']);
    expect(asked.session.docs).toEqual({ shop_pan: false });
    expect(o.session.altAsk ?? null).toBeNull();
    expect(o.session.docMode).toBe('rest');
    // The checklist was already said: the end only goes on, without naming the paper again.
    const done = step(o.session, YES);
    expect(keys(done)[0]).toBe('docs.go_on');
    expect(texts(done)).not.toMatch(/PAN/);
  });

  it('with nothing listed in its place for a paper a question reads from: why it is needed, and the form stops there', () => {
    const o = model(atDocs('welfare-schemes'), { intent: 'doc', docs: { aadhaar: false } });
    expect(keys(o)).toEqual(['need.aadhaar_welfare', 'stop.no_form', 'stop.handoff', 'gate.timer_note']);
    expect(texts(o)).toBe(
      'Your Aadhaar is asked for as proof of who you are, and the pension is paid into the bank account linked to it. This form needs proof of who you are: your Aadhaar. Without it the form cannot be filled. I can call the desk helper for you. If you do have it, say: I have it. In two minutes, this screen goes back to the start by itself.',
    );
    expect(o.session.blocked).toBe(true);
    expect(o.session.step).toBe('DOCS');
  });

  it('notes several papers said missing at once, offers only when asked, and names none of them again at the end', () => {
    const o = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false, income_proof: false } });
    expect(keys(o)).toEqual(['docs.noted', 'docs.rest']);
    expect(texts(o)).toBe("Noted: you don't have address proof, income proof. And do you have the other papers?");
    expect(o.session.altAsk ?? null).toBeNull();
    // Asked about one of them: always offered, in full.
    const asked = model(o.session, { intent: 'question', alt: 'any', doc: 'income_proof', text: 'what else can I bring for the income proof?' });
    expect(keys(asked)).toEqual(['need.income_proof', 'kb.income_proof.alt', 'alt.ask']);
    const declined = step(asked.session, NO);
    expect(keys(declined)).toEqual(['alt.missing', 'doc.where.income_proof', 'docs.rest']);
    const done = step(declined.session, YES);
    expect(keys(done)[0]).toBe('docs.go_on');
    expect(done.session.step).toBe('FIELDS');
    expect(paperStatus(done.session).map((p) => p.status)).toEqual(['have', 'missing', 'missing']);
  });

  it('says "goes on your checklist" once per papers step', () => {
    let s = step(atDocs('income-certificate'), NO).session;
    s = step(s, NO).session; // one by one
    s = step(s, YES).session; // Aadhaar: yes
    const first = step(s, NO); // address proof: no
    expect(keys(first)).toEqual(['need.address_proof', 'alt.offer', 'alt.ask']);
    const declined = step(first.session, NO);
    expect(keys(declined)).toEqual(['alt.missing', 'doc.where.address_proof', 'doc.one.ask']);
    const second = step(declined.session, NO); // income proof: no
    expect(keys(second)).toEqual(['need.income_proof', 'alt.offer', 'alt.ask']);
    const last = step(second.session, NO);
    expect(keys(last).slice(0, 3)).toEqual(['docs.noted', 'doc.where.income_proof', 'docs.go_on']);
    expect(texts(last).match(/checklist/g)).toBeNull();
    expect(last.session.step).toBe('FIELDS');
  });

  it('"yes, I have them all" gets one short line, then the first question', () => {
    const o = step(atDocs('income-certificate'), YES);
    expect(keys(o)).toEqual(['docs.all', 'field.applicant_name.ask']);
  });

  it('works in "each" mode: a "no" to one paper offers its alternatives, then asks the next', () => {
    let s = step(atDocs('birth-cert-name-correction'), NO).session; // which are missing?
    s = step(s, NO).session; // one by one
    expect(s.docMode).toBe('each');
    expect(s.docIdx).toBe(0);
    s = step(s, YES).session; // old certificate: yes
    const o = step(s, NO); // child's Aadhaar: no
    expect(keys(o)).toEqual(['need.child_aadhaar', 'alt.offer', 'alt.ask']);
    const covered = model(o.session, { intent: 'yes', alt: 'school_leaving_certificate', text: 'yes the school leaving certificate' });
    expect(keys(covered)).toEqual(['alt.noted', 'doc.one.ask']);
    expect(covered.session.docIdx).toBe(2);
  });

  it('several missing with nothing left to ask: named once in the closing line, with the checklist', () => {
    const o = model(atDocs('income-certificate'), { intent: 'doc', docs: { aadhaar: true, address_proof: false, income_proof: false } });
    expect(keys(o)[0]).toBe('docs.missing');
    expect(texts(o)).toMatch(/^Okay\. Missing: Address proof, Income proof\. I'll note it on your checklist\./);
    expect(o.session.step).toBe('FIELDS');
  });

  it('several missing at once, one of them a paper a question reads from: its alternatives are offered first', () => {
    const o = model(atDocs('property-name-transfer'), { intent: 'doc', docs: { property_tax_bill: true, sale_deed: false, aadhaar: false } });
    expect(keys(o)).toEqual(['docs.noted', 'need.sale_deed', 'alt.offer', 'alt.ask']);
    expect(o.session.altAsk).toEqual({ doc: 'sale_deed' });
    // "No": the form stops at the sale deed; the Aadhaar, which no question reads from, is only on the checklist.
    const stop = step(o.session, NO);
    expect(stop.session.blocked).toBe(true);
    expect(keys(stop)).toEqual(['stop.no_form_alt', 'stop.handoff', 'gate.timer_note']);
  });

  it('names at the end only the papers not named before, and says the checklist once', () => {
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    const declined = step(offer.session, NO);
    expect(keys(declined)[0]).toBe('alt.missing');
    // A tile tapped as missing says nothing; the closing line names that one only, without the checklist again.
    const done = step(toggleDoc(declined.session, 'income_proof'), YES);
    expect(keys(done).slice(0, 2)).toEqual(['docs.noted', 'docs.go_on']);
    expect(texts(done)).toMatch(/^Noted: you don't have income proof\. Let's fill in the details\./);
    expect(texts(done)).not.toMatch(/address proof|checklist/i);
  });

  it('is said in Gujarati and Hindi with every name filled in', () => {
    for (const lang of ['gu', 'hi'] as Lang[]) {
      const offer = model(atDocs('income-certificate', lang), { intent: 'doc', docs: { address_proof: false } });
      expect(texts(offer), lang).not.toMatch(/[{}]/);
      expect(texts(offer), lang).toContain(lang === 'gu' ? ' અથવા ' : ' या ');
      const o = model(offer.session, { intent: 'yes', alt: 'ration_card', text: lang === 'gu' ? 'હા, રેશન કાર્ડ છે' : 'हाँ, राशन कार्ड है' });
      expect(texts(o), lang).not.toMatch(/[{}]/);
      // The paper's name never stands before a verb or a postposition that would have to agree with it.
      expect(o.say[0].text, lang).toBe(lang === 'gu' ? 'નોંધ્યું: રહેઠાણનો પુરાવો — તેના બદલે રેશન કાર્ડ.' : 'नोट किया: पते का प्रमाण — इसकी जगह राशन कार्ड।');
      expect(texts(o), lang).toContain(lang === 'gu' ? 'રેશન કાર્ડ' : 'राशन कार्ड');
      const no = step(offer.session, { intent: 'no', text: '' });
      expect(texts(no), lang).not.toMatch(/[{}]/);
      expect(no.say[0].text, lang).toBe(lang === 'gu' ? 'ઠીક છે, ચેકલિસ્ટમાં ઉમેર્યું: રહેઠાણનો પુરાવો.' : 'ठीक है, चेकलिस्ट में जोड़ा: पते का प्रमाण।');
    }
  });
});

describe('"Is there any other option?" asked as a question', () => {
  it('offers at the papers step, about the paper named, without saying it is missing yet', () => {
    const o = model(atDocs('income-certificate'), { intent: 'question', alt: 'any', doc: 'income_proof', faq: 'unknown' });
    expect(keys(o)).toEqual(['need.income_proof', 'kb.income_proof.alt', 'alt.ask']);
    expect(o.session.docs).toEqual({});
    expect(o.session.altAsk).toEqual({ doc: 'income_proof' });
  });

  it('asks which paper when none is named or being asked about', () => {
    const o = model(atDocs('income-certificate'), { intent: 'question', alt: 'any', faq: 'unknown' });
    expect(keys(o)).toEqual(['docs.which']);
    expect(o.session.docMode).toBe('which');
  });

  it('is about the paper being asked about one by one', () => {
    let s = step(atDocs('welfare-schemes'), NO).session;
    s = step(s, NO).session;
    expect(s.docMode).toBe('each');
    const o = model(s, { intent: 'question', alt: 'any', faq: 'unknown' });
    // Asked only: why it is needed, nothing is listed in its place, where to get it, and the paper is asked about again;
    // nothing changes.
    expect(keys(o)).toEqual(['need.aadhaar_welfare', 'kb.aadhaar.alt_welfare', 'doc.where.aadhaar', 'doc.one.ask_must']);
    expect(o.session.docs).toEqual({});
  });

  it('"will a ration card do?": says it is listed, asks about that one, and a "yes" covers the paper', () => {
    const o = model(atDocs('income-certificate'), { intent: 'question', alt: 'ration_card', faq: 'unknown', text: 'will a ration card do?' });
    expect(keys(o)).toEqual(['alt.listed', 'alt.ask_one']);
    expect(texts(o)).toBe('Yes, ration card can be brought instead of address proof. The counter decides. Do you have the ration card?');
    expect(o.session.altAsk).toEqual({ doc: 'address_proof', hint: 'ration_card' });
    const yes = step(o.session, YES);
    expect(yes.session.alts).toEqual({ address_proof: 'ration_card' });
    // "No" to that one: the others are offered, with why the paper is needed (not said yet).
    const no = step(o.session, NO);
    expect(keys(no)).toEqual(['need.address_proof', 'alt.offer', 'alt.ask']);
    // Offered after a question only: "no" to all of them says nothing about the paper itself.
    const none = step(no.session, NO);
    expect(none.session.docs).toEqual({});
    expect(none.session.altAsk).toBeNull();
    expect(keys(none)).toEqual(['docs.ask']);
  });

  it('says plainly when the kind asked about is not on the list', () => {
    const o = model(atDocs('income-certificate'), { intent: 'question', alt: 'pan_card', doc: 'address_proof', faq: 'unknown', text: 'is a PAN card accepted for the address proof?' });
    expect(keys(o)).toEqual(['alt.not_listed', 'need.address_proof', 'kb.address_proof.alt', 'alt.ask']);
    expect(texts(o)).toMatch(/^PAN card is not on the list for address proof\. The electricity bill is asked for as proof of your address\./);
  });

  it('answers at a detail without changing anything, shows the paper, and asks the detail again', () => {
    const s = step(atDocs('income-certificate'), YES).session;
    const o = model(s, { intent: 'question', alt: 'any', doc: 'address_proof', faq: 'unknown' });
    expect(keys(o)).toEqual(['need.address_proof', 'kb.address_proof.alt', 'field.applicant_name.ask']);
    expect(o.paper).toBe('address_proof');
    expect(o.session.docs).toEqual(s.docs);
    // A paper with nothing listed in its place (the pension's Aadhaar): why, that nothing is listed, where to get it.
    const none = model(step(atDocs('welfare-schemes'), YES).session, { intent: 'question', alt: 'any', doc: 'aadhaar', faq: 'unknown' });
    expect(keys(none)).toEqual(['need.aadhaar_welfare', 'kb.aadhaar.alt_welfare', 'doc.where.aadhaar', 'field.welfare_name.ask']);
  });

  it('answers at a rule question and asks it again', () => {
    let s = step(newSession('en'), { intent: 'service', text: '', value: 'income-certificate' }).session;
    s = step(s, YES).session;
    expect(s.step).toBe('GATES');
    const o = model(s, { intent: 'question', alt: 'any', doc: 'address_proof', faq: 'unknown' });
    expect(keys(o).slice(0, 2)).toEqual(['need.address_proof', 'kb.address_proof.alt']);
    expect(keys(o)[2]).toMatch(/^gate\./);
    expect(o.session.gateIdx).toBe(0);
  });
});

describe('why and what, about one paper', () => {
  it('"what is it?" says what it is and where to get it', () => {
    const o = model(atDocs('income-certificate'), { intent: 'what', doc: 'address_proof' });
    expect(keys(o)).toEqual(['doc.what.address_proof', 'doc.where.address_proof', 'docs.ask']);
    expect(o.paper).toBe('address_proof');
  });

  it('"why?" with no paper named is about the paper being asked about', () => {
    let s = step(atDocs('welfare-schemes'), NO).session;
    s = step(s, NO).session;
    const o = model(s, { intent: 'why' });
    expect(keys(o)).toEqual(['kb.aadhaar.why_welfare', 'doc.one.ask_must']);
    expect(o.paper).toBe('aadhaar');
  });

  it('"what is a city survey copy?" answers about that kind of paper', () => {
    const o = model(atDocs('property-name-transfer'), { intent: 'what', alt: 'city_survey_copy', text: 'what is a city survey copy?' });
    expect(keys(o)).toEqual(['paper.what.city_survey_copy', 'paper.where.city_survey_copy', 'docs.ask']);
    expect(o.paper).toBe('sale_deed');
  });

  it('keeps the offer waiting through a question, then asks only its question again', () => {
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    const o = model(offer.session, { intent: 'what', alt: 'water_bill', text: 'what is a water bill?' });
    expect(keys(o)).toEqual(['paper.what.water_bill', 'paper.where.water_bill', 'alt.ask']);
    expect(o.paper).toBe('address_proof');
    expect(o.session.altAsk).toEqual({ doc: 'address_proof' });
  });
});

describe('alternatives tapped or said later', () => {
  it('a tapped alternative covers the paper and the papers step goes on', () => {
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    const o = pickAlt(offer.session, 'address_proof', 'bank_passbook');
    expect(keys(o)).toEqual(['alt.noted', 'docs.rest']);
    expect(o.session.alts).toEqual({ address_proof: 'bank_passbook' });
  });

  it('a tapped alternative during the details is noted, and the detail is asked again', () => {
    const s = step(atDocs('income-certificate'), YES).session;
    const o = pickAlt(s, 'income_proof', 'employer_certificate');
    expect(keys(o)).toEqual(['alt.noted', 'field.applicant_name.ask']);
    expect(o.session.alts).toEqual({ income_proof: 'employer_certificate' });
  });

  it('ignores a kind that is not listed for that paper, and taps after printing', () => {
    const s = atDocs('income-certificate');
    expect(pickAlt(s, 'address_proof', 'passport').session).toEqual(s);
    expect(pickAlt(s, 'aadhaar', 'ration_card').session).toEqual(s);
  });

  it('"I have a ration card instead" at the review is noted and the review question asked again', () => {
    let s = atDocs('income-certificate');
    s = step(s, { intent: 'doc', text: '', docs: { address_proof: false } }).session;
    s = step(s, NO).session;
    s = step(s, YES).session;
    expect(s.step).toBe('FIELDS');
    s = { ...s, step: 'REVIEW' };
    const o = model(s, { intent: 'doc', alt: 'ration_card', text: 'I have a ration card instead' });
    expect(keys(o)[0]).toBe('alt.noted');
    expect(o.session.step).toBe('REVIEW');
    expect(paperStatus(o.session)[1]).toEqual({ id: 'address_proof', status: 'alt', alt: 'ration_card' });
  });

  it('a tap on the paper\'s own tile drops what was noted in its place', () => {
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    const covered = step(offer.session, { intent: 'yes', alt: 'ration_card', text: 'yes, the ration card' }).session;
    const t = toggleDoc(covered, 'address_proof');
    expect(t.docs.address_proof).toBe(false);
    expect(t.alts).toEqual({});
  });
});

/* ---------- the same, said in words, offline ---------- */

const say = (s: Session, text: string): Out =>
  step(s, localInterpret(text, { step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) }));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const W: Record<Lang, { yes: string; no: string }> = { en: { yes: 'yes', no: 'no' }, gu: { yes: 'હા', no: 'ના' }, hi: { yes: 'हाँ', no: 'नहीं' } };

describe('offline, in three languages: "I don\'t have it" and an alternative', () => {
  const cases: [Lang, string, string, string][] = [
    // [language, the paper said missing, one of the alternatives said as had, its kind]
    ['gu', 'લાઇટ બિલ નથી', 'હા, રેશન કાર્ડ છે', 'ration_card'],
    ['hi', 'बिजली का बिल नहीं है', 'हाँ, राशन कार्ड है', 'ration_card'],
    ['en', "I don't have the light bill", 'yes, the water bill', 'water_bill'],
  ];
  for (const [lang, missing, chosen, kind] of cases) {
    it(`[${lang}] offers, takes "${chosen}", and reaches the details with everything covered`, () => {
      const offer = say(atDocs('income-certificate', lang), missing);
      expect(keys(offer)).toEqual(['need.address_proof', 'alt.offer', 'alt.ask']);
      expect(offer.paper).toBe('address_proof');
      const covered = say(offer.session, chosen);
      expect(keys(covered)).toEqual(['alt.noted', 'docs.rest']);
      expect(covered.session.alts).toEqual({ address_proof: kind });
      const done = say(covered.session, W[lang].yes);
      expect(keys(done)[0]).toBe('docs.all');
      expect(done.session.step).toBe('FIELDS');
      expect(texts(covered)).not.toMatch(/[{}]/);
    });

    it(`[${lang}] "no" to the offer puts the paper on the checklist, then the rest`, () => {
      const offer = say(atDocs('income-certificate', lang), missing);
      const no = say(offer.session, W[lang].no);
      expect(keys(no)).toEqual(['alt.missing', 'doc.where.address_proof', 'docs.rest']);
      const done = say(no.session, W[lang].yes);
      expect(keys(done)[0]).toBe('docs.go_on');
      expect(paperStatus(done.session).find((p) => p.id === 'address_proof')).toEqual({ id: 'address_proof', status: 'missing' });
    });
  }

  it('says why a paper with nothing listed in its place is needed and notes it, in each language', () => {
    for (const [lang, said] of [['gu', 'પાન કાર્ડ નથી'], ['hi', 'पैन कार्ड नहीं है'], ['en', 'no pan card']] as [Lang, string][]) {
      const o = say(atDocs('shop-establishment-registration', lang), said);
      expect(keys(o), lang).toEqual(['need.shop_pan', 'alt.none_list', 'docs.rest']);
      expect(o.session.docs, lang).toEqual({ shop_pan: false });
    }
  });

  it('says why a paper a question reads from is needed, and that the form cannot be filled without it, in each language', () => {
    for (const [lang, said] of [['gu', 'આધાર નથી'], ['hi', 'आधार नहीं है'], ['en', 'no aadhaar']] as [Lang, string][]) {
      const o = say(atDocs('welfare-schemes', lang), said);
      expect(keys(o), lang).toEqual(['need.aadhaar_welfare', 'stop.no_form', 'stop.handoff', 'gate.timer_note']);
      expect(o.session.docs, lang).toEqual({ aadhaar: false });
      expect(o.session.blocked, lang).toBe(true);
    }
  });

  it('"yes, I have them all" gets one short line, then the first question, in each language', () => {
    for (const [lang, said] of [['gu', 'હા, બધા છે'], ['hi', 'हाँ, सब हैं'], ['en', 'I have all of them']] as [Lang, string][]) {
      expect(keys(say(atDocs('income-certificate', lang), said)), lang).toEqual(['docs.all', 'field.applicant_name.ask']);
    }
  });
});

describe('offline: "is there any other option?" and "will this do?"', () => {
  it('asks about a named paper, in each language, and waits for the answer', () => {
    for (const [lang, said] of [
      ['en', 'is there any other option for the light bill?'],
      ['gu', 'light bill na badle biju kai chale?'],
      ['hi', 'बिजली के बिल के बदले में क्या ला सकते हैं?'],
      ['gu', 'લાઇટ બિલ નથી, બીજો કોઈ વિકલ્પ છે?'],
      ['hi', 'बिजली का बिल नहीं है, कोई और कागज़ चलेगा?'],
    ] as [Lang, string][]) {
      const o = say(atDocs('income-certificate', lang), said);
      expect(keys(o), said).toEqual(['need.address_proof', 'kb.address_proof.alt', 'alt.ask']);
      expect(o.session.altAsk, said).toEqual({ doc: 'address_proof' });
    }
  });

  it('"રેશન કાર્ડ ચાલશે?": yes, it is listed; "હા" covers the paper', () => {
    const o = say(atDocs('income-certificate', 'gu'), 'રેશન કાર્ડ ચાલશે?');
    expect(keys(o)).toEqual(['alt.listed', 'alt.ask_one']);
    expect(texts(o)).toContain('રેશન કાર્ડ');
    const yes = say(o.session, 'હા');
    expect(yes.session.alts).toEqual({ address_proof: 'ration_card' });
    expect(keys(yes)[0]).toBe('alt.noted');
  });

  it('"डाकघर की पासबुक चलेगी?" finds the paper it stands in for', () => {
    const o = say(atDocs('welfare-schemes', 'hi'), 'डाकघर की पासबुक चलेगी?');
    expect(keys(o)).toEqual(['alt.listed', 'alt.ask_one']);
    expect(o.paper).toBe('welfare_passbook');
  });

  it('"biju kai chale?" is about the paper being asked about one by one', () => {
    let s = run(atDocs('birth-cert-name-correction', 'gu'), 'ના', 'ના'); // which are missing? -> one by one
    expect(s.docMode).toBe('each');
    s = run(s, 'હા'); // the old certificate
    const o = say(s, 'biju kai chale?');
    expect(keys(o)).toEqual(['need.child_aadhaar', 'kb.child_aadhaar.alt', 'alt.ask']);
    const covered = say(o.session, 'school leaving certificate che');
    expect(covered.session.alts).toEqual({ child_aadhaar: 'school_leaving_certificate' });
    expect(keys(covered)).toEqual(['alt.noted', 'doc.one.ask']);
  });

  it('works after "which papers don\'t you have?" and in "the rest"', () => {
    const which = run(atDocs('birth-cert-name-correction'), 'I have only two out of three');
    expect(which.docMode).toBe('which');
    const offer = say(which, 'aadhaar card');
    expect(keys(offer)).toEqual(['need.child_aadhaar', 'alt.offer', 'alt.ask']);
    // "No" to all of them: the child's name is read from the Aadhaar, so the form stops; "I have it after all" goes on.
    const stop = say(offer.session, 'no');
    expect(stop.session.blocked).toBe(true);
    const rest = say(stop.session, 'actually I have it');
    expect(rest.session.blocked).toBe(false);
    expect(rest.session.docs.child_aadhaar).toBe(true);
    expect(rest.session.docMode).toBe('rest');
    const asked = say(rest.session, 'is there any other option for the ID?');
    expect(keys(asked)).toEqual(['need.parent_id', 'kb.parent_id.alt', 'alt.ask']);
    const covered = say(asked.session, 'I have a voter ID');
    expect(covered.session.alts).toEqual({ parent_id: 'voter_id' });
    expect(keys(covered)).toEqual(['alt.noted', 'docs.rest']);
  });

  it('keeps "can someone else come for me?" the prepared answer about that', () => {
    for (const [lang, said] of [['gu', 'મારી જગ્યાએ બીજું કોઈ આવી શકે?'], ['hi', 'मेरी जगह कोई और आ सकता है?'], ['en', 'can someone else come for me?']] as [Lang, string][]) {
      const o = say(atDocs('income-certificate', lang), said);
      expect(keys(o)[0], said).toBe('faq.proxy');
      expect(o.session.altAsk ?? null, said).toBeNull();
    }
  });
});

describe('offline: why and what about a paper, and kinds of paper', () => {
  it('"why do you need the light bill?" in each language', () => {
    for (const [lang, said] of [['en', 'why do you need the light bill?'], ['gu', 'લાઇટ બિલ કેમ જોઈએ?'], ['hi', 'बिजली का बिल क्यों चाहिए?']] as [Lang, string][]) {
      const o = say(atDocs('income-certificate', lang), said);
      expect(keys(o), said).toEqual(['doc.why.address_proof', 'docs.ask']);
      expect(o.paper, said).toBe('address_proof');
    }
  });

  it('"what is it?" says what and where, in each language', () => {
    for (const [lang, said] of [['en', 'what is the income proof?'], ['gu', 'આવકનો પુરાવો શું છે?'], ['hi', 'आय का प्रमाण क्या है?']] as [Lang, string][]) {
      expect(keys(say(atDocs('income-certificate', lang), said)), said).toEqual(['doc.what.income_proof', 'doc.where.income_proof', 'docs.ask']);
    }
  });

  it('"what is an index copy?" and "where do I get a ration card?" answer about that kind', () => {
    expect(keys(say(atDocs('property-name-transfer'), 'what is an index copy?'))).toEqual(['paper.what.index_copy', 'paper.where.index_copy', 'docs.ask']);
    expect(keys(say(atDocs('income-certificate'), 'where do I get a ration card?'))).toEqual(['paper.where.ration_card', 'docs.ask']);
  });
});

describe('offline, at a later step', () => {
  const atFields = (lang: Lang = 'en') => run(atDocs('income-certificate', lang), W[lang].yes);

  it('answers "any other option?" during the details, shows the paper, and asks the detail again', () => {
    const s = atFields();
    const o = say(s, 'is there any other option for the income proof?');
    expect(keys(o)).toEqual(['need.income_proof', 'kb.income_proof.alt', 'field.applicant_name.ask']);
    expect(o.paper).toBe('income_proof');
    expect(o.session.docs).toEqual(s.docs);
    expect(o.session.answers).toEqual({});
  });

  it('notes "I have a ration card instead" during the details', () => {
    const o = say(atFields(), 'I have a ration card instead');
    expect(keys(o)).toEqual(['alt.noted', 'field.applicant_name.ask']);
    expect(paperStatus(o.session)[1]).toEqual({ id: 'address_proof', status: 'alt', alt: 'ration_card' });
  });

  it('keeps a purpose that mentions a kind of paper as the value', () => {
    const s = run(atFields(), 'Rudra Patel', 'yes', '120000', 'yes');
    expect(getSkill('income-certificate')!.fields[s.fieldIdx].id).toBe('purpose');
    const o = say(s, 'for a new ration card instead of the old one');
    expect(o.session.alts ?? {}).toEqual({});
    expect(o.session.awaiting).toBe('confirm');
    expect(o.session.pending).toMatch(/ration card/i);
  });

  it('answers at a rule question and asks it again', () => {
    let s = step(newSession('gu'), { intent: 'service', text: '', value: 'income-certificate' }).session;
    s = run(s, 'હા');
    expect(s.step).toBe('GATES');
    const o = say(s, 'લાઇટ બિલ નથી, બીજો કોઈ વિકલ્પ છે?');
    expect(keys(o).slice(0, 2)).toEqual(['need.address_proof', 'kb.address_proof.alt']);
    expect(keys(o)[2]).toMatch(/^gate\./);
    expect(o.session.docs).toEqual({});
  });
});

describe('the paper covered by something else, as written on the checklist', () => {
  it('reads "Ration card (instead of address proof)" in the session language', () => {
    expect(insteadLabel('en', 'doc.address_proof', 'ration_card')).toBe('Ration card (instead of address proof)');
    expect(insteadLabel('gu', 'doc.address_proof', 'ration_card')).toBe('રેશન કાર્ડ (બદલામાં: રહેઠાણનો પુરાવો)');
    expect(insteadLabel('hi', 'doc.address_proof', 'ration_card')).toBe('राशन कार्ड (बदले में: पते का प्रमाण)');
    expect(insteadLabel('en', 'doc.address_proof')).toBe('Address proof');
  });

  it('starts English names lower-case mid-sentence, except Aadhaar and short forms', () => {
    expect(['Ration card', 'Your ID', 'Aadhaar card', 'PAN card', 'ID and address proof of both', "Owner's PAN card"].map((n) => inline('en', n))).toEqual([
      'ration card',
      'your ID',
      'Aadhaar card',
      'PAN card',
      'ID and address proof of both',
      "owner's PAN card",
    ]);
    expect(inline('gu', 'રેશન કાર્ડ')).toBe('રેશન કાર્ડ');
  });
});

/* ---------- the model's side ---------- */

describe('the model: what it is told and what is kept of its answer', () => {
  it('lists what may be brought instead of each paper, and the kinds by id', () => {
    const p = buildSystemPrompt({ lang: 'en', skillId: 'income-certificate' });
    expect(p).toContain('address_proof: Address proof');
    expect(p).toContain('instead: ration_card, water_bill, bank_passbook');
    expect(p).toContain('aadhaar: Your Aadhaar');
    expect(p).toMatch(/aadhaar: Your Aadhaar \(words: [^)]*; instead: voter_id, pan_card, passport, driving_licence\)/);
    expect(buildSystemPrompt({ lang: 'en', skillId: 'welfare-schemes' })).toMatch(/aadhaar: Your Aadhaar \(words: [^)]*; instead: nothing listed\)/);
    expect(p).toContain('PAPER KINDS');
    expect(p).toContain('ration_card: Ration card');
    expect(p).toContain('"alt": string');
  });

  it('is told when Mitra has just asked "Do you have one of these?"', () => {
    const m = turnMessage('yes the ration card', { lang: 'en', step: 'DOCS', awaiting: 'value', skillId: 'income-certificate', fieldId: null, altFor: 'address_proof' });
    expect(m).toMatch(/instead of the paper address_proof .*Do you have one of these\?/);
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    expect(modelContext(offer.session).altFor).toBe('address_proof');
    expect(stepCode(offer.session)).toBe('docs_alt');
    expect(modelContext(atDocs('income-certificate')).altFor).toBeUndefined();
  });

  it('keeps only known kind ids, and "any" only with a question', () => {
    const ctx = { skillId: 'income-certificate', lang: 'en' as Lang };
    expect(sanitize({ intent: 'doc', alt: 'ration_card', confidence: 0.9 }, ctx)?.alt).toBe('ration_card');
    expect(sanitize({ intent: 'question', alt: 'any', confidence: 0.9 }, ctx)?.alt).toBe('any');
    expect(sanitize({ intent: 'doc', alt: 'any', confidence: 0.9 }, ctx)?.alt).toBeUndefined();
    expect(sanitize({ intent: 'doc', alt: 'library_card', confidence: 0.9 }, ctx)?.alt).toBeUndefined();
    expect(sanitize({ intent: 'doc', alt: 42, confidence: 0.9 }, ctx)?.alt).toBeUndefined();
    expect(sanitize({ intent: 'doc', confidence: 0.9 }, ctx)).not.toHaveProperty('alt');
  });

  it('may cite what each listed kind is and where to get it', () => {
    const src = sourcesFor('income-certificate', 'gu');
    for (const k of ['paper.what.ration_card', 'paper.where.ration_card', 'paper.what.income_self_declaration', 'kb.aadhaar.alt_income', 'kb.address_proof.alt']) expect(src[k], k).toBeTruthy();
    expect(src['paper.what.index_copy']).toBeUndefined();
  });

  it('carries the model\'s kind into the turn, and the offline one when the model leaves it out', () => {
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    const p = prepareTurn(offer.session, 'haan woh ration card wala', { source: 'typed' });
    const reply = readReply({ intent: 'yes', value: '', fields: {}, docs: {}, alt: 'ration_card', service: '', choices: [], faq: '', answer: '', sources: [], ack: '', confidence: 0.92 });
    const i = mergeReply(offer.session, p, reply);
    expect(i.alt).toBe('ration_card');
    expect(step(offer.session, i).session.alts).toEqual({ address_proof: 'ration_card' });
    const p2 = prepareTurn(offer.session, 'yes, the ration card', { source: 'typed' });
    const noAlt = readReply({ intent: 'yes', value: '', fields: {}, docs: {}, service: '', choices: [], faq: '', answer: '', sources: [], ack: '', confidence: 0.92 });
    expect(mergeReply(offer.session, p2, noAlt).alt).toBe('ration_card');
  });

  it('does not answer a side question again when the alternatives were just offered', () => {
    const s = atDocs('income-certificate');
    const o = step(s, { intent: 'doc', text: '', docs: { address_proof: false }, extra: { intent: 'question', faq: 'unknown' }, confidence: 0.9 });
    expect(keys(o)).toEqual(['need.address_proof', 'alt.offer', 'alt.ask']);
  });
});

describe('"I don\'t have the bill, what else?": the offer, whatever the label, with the alternatives said once', () => {
  const EN = "I don't have the electricity bill, what else?";
  const GU = 'મારી પાસે લાઇટ બિલ નથી, બીજું શું ચાલે?';
  const ANSWER: Record<'en' | 'gu', string> = {
    en: 'Instead of the electricity bill, you can bring a ration card, a recent water bill, or a bank passbook that shows your address. The counter decides.',
    gu: 'લાઇટ બિલના બદલે રેશન કાર્ડ, તાજું પાણીનું બિલ, અથવા તમારું સરનામું દેખાય તેવી બેંક પાસબુક લાવી શકો. કાઉન્ટર નક્કી કરશે.',
  };
  const RATION: Record<'en' | 'gu', RegExp> = { en: /ration card/gi, gu: /રેશન કાર્ડ/g };
  const SRC = ['kb.address_proof.alt'];
  /** Labels as the model has sent them (or might), each with its answer in its own words. */
  const shapes = (lang: 'en' | 'gu'): [string, Omit<Interp, 'text'>][] => [
    ['question, alt "any"', { intent: 'question', faq: 'docs', alt: 'any', docs: { address_proof: false }, answer: ANSWER[lang], sources: SRC }],
    ['question, no alt', { intent: 'question', faq: 'docs', docs: { address_proof: false }, answer: ANSWER[lang], sources: SRC }],
    ['question, no alt, no answer', { intent: 'question', faq: 'unknown', docs: { address_proof: false } }],
    ['why', { intent: 'why', doc: 'address_proof', docs: { address_proof: false }, answer: ANSWER[lang], sources: SRC }],
    ['what', { intent: 'what', doc: 'address_proof', docs: { address_proof: false }, answer: ANSWER[lang], sources: SRC }],
    ['doc, answer as a side question', { intent: 'doc', docs: { address_proof: false }, ack: 'noted', extra: { intent: 'question', faq: 'docs', answer: ANSWER[lang], sources: SRC } }],
    ['doc, answer as a side "what"', { intent: 'doc', docs: { address_proof: false }, extra: { intent: 'what', answer: ANSWER[lang], sources: SRC } }],
    ['doc, answer on the turn', { intent: 'doc', docs: { address_proof: false }, answer: ANSWER[lang], sources: SRC }],
    ['doc, nothing else', { intent: 'doc', docs: { address_proof: false } }],
    ['dont_have', { intent: 'dont_have', docs: { address_proof: false }, answer: ANSWER[lang], sources: SRC }],
    ['no', { intent: 'no', docs: { address_proof: false } }],
    ['unknown', { intent: 'unknown', docs: { address_proof: false } }],
  ];

  for (const lang of ['en', 'gu'] as const) {
    for (const [label, i] of shapes(lang)) {
      it(`${lang}: ${label}`, () => {
        const o = model(atDocs('income-certificate', lang), { ...i, text: lang === 'en' ? EN : GU });
        expect(keys(o).filter((k) => k !== 'ack.noted')).toEqual(['need.address_proof', 'kb.address_proof.alt', 'alt.ask']);
        expect(texts(o).match(RATION[lang])).toHaveLength(1);
        expect(o.session.altAsk).toEqual({ doc: 'address_proof' });
        expect(o.session.docs).toEqual({ address_proof: false });
        expect(o.paper).toBe('address_proof');
        expect(o.alts).toBe('address_proof');
      });
    }
  }

  it('offline, as typed or heard, in each language', () => {
    const said: [Lang, string][] = [['en', EN], ['en', "I don't have the electricity bill, anything else?"], ['gu', GU], ['hi', 'मेरे पास बिजली का बिल नहीं है, और क्या चलेगा?']];
    for (const [lang, text] of said) {
      const s = atDocs('income-certificate', lang);
      const o = step(s, prepareTurn(s, text, { source: 'typed' }).local);
      expect(keys(o), text).toEqual(['need.address_proof', 'kb.address_proof.alt', 'alt.ask']);
      expect(o.session.docs, text).toEqual({ address_proof: false });
      expect(o.alts, text).toBe('address_proof');
    }
  });

  it('keeps what else was said about papers, then offers', () => {
    const s = atDocs('income-certificate');
    const o = step(s, prepareTurn(s, "I have the Aadhaar but not the electricity bill, what else?", { source: 'typed' }).local);
    expect(keys(o)).toEqual(['need.address_proof', 'kb.address_proof.alt', 'alt.ask']);
    expect(o.session.docs).toEqual({ aadhaar: true, address_proof: false });
    const model2 = model(atDocs('income-certificate'), { intent: 'doc', docs: { aadhaar: true, address_proof: false }, text: "I have the Aadhaar but not the electricity bill, what else?" });
    expect(model2.session.docs).toEqual({ aadhaar: true, address_proof: false });
    expect(model2.session.altAsk).toEqual({ doc: 'address_proof' });
  });

  it('a paper with nothing in its place: said once, as written, and the step goes on', () => {
    const answer = 'The PAN has no replacement here; nothing else is listed in its place.';
    for (const i of [
      { intent: 'question', faq: 'docs', alt: 'any', docs: { shop_pan: false }, answer, sources: ['kb.shop_pan.alt'] },
      { intent: 'doc', docs: { shop_pan: false }, extra: { intent: 'question', faq: 'docs', answer, sources: ['kb.shop_pan.alt'] } },
    ] as Omit<Interp, 'text'>[]) {
      const o = model(atDocs('shop-establishment-registration'), { ...i, text: "I don't have the PAN card, what else?" });
      expect(keys(o)).toEqual(['need.shop_pan', 'kb.shop_pan.alt', 'doc.where.shop_pan', 'alt.missing', 'docs.rest']);
      expect(o.session.docs).toEqual({ shop_pan: false });
      expect(o.alts).toBeUndefined();
    }
  });

  it('a paper with nothing in its place that a question reads from: said once, as written, and the form stops', () => {
    const answer = 'Aadhaar has no replacement here; nothing else is listed in its place.';
    for (const i of [
      { intent: 'question', faq: 'docs', alt: 'any', docs: { aadhaar: false }, answer, sources: ['kb.aadhaar.alt_welfare'] },
      { intent: 'doc', docs: { aadhaar: false }, extra: { intent: 'question', faq: 'docs', answer, sources: ['kb.aadhaar.alt_welfare'] } },
    ] as Omit<Interp, 'text'>[]) {
      const o = model(atDocs('welfare-schemes'), { ...i, text: "I don't have the Aadhaar, what else?" });
      expect(keys(o)).toEqual(['need.aadhaar_welfare', 'kb.aadhaar.alt_welfare', 'doc.where.aadhaar', 'stop.no_form', 'stop.handoff', 'gate.timer_note']);
      expect(o.session.docs).toEqual({ aadhaar: false });
      expect(o.session.blocked).toBe(true);
    }
  });

  it('still notes "I\'ll bring the ration card instead", and still answers "will a ration card do?" about that one', () => {
    const text = "I don't have the electricity bill, I'll bring the ration card instead";
    const noted = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false }, alt: 'ration_card', text });
    expect(keys(noted)[0]).toBe('alt.noted');
    expect(noted.session.alts).toEqual({ address_proof: 'ration_card' });
    const asked = model(atDocs('income-certificate'), { intent: 'question', faq: 'docs', docs: { address_proof: false }, alt: 'ration_card', text: "I don't have the light bill, will a ration card do?" });
    expect(keys(asked)).toEqual(['alt.listed', 'alt.ask_one']);
    expect(asked.session.altAsk).toEqual({ doc: 'address_proof', hint: 'ration_card' });
    expect(asked.session.docs).toEqual({ address_proof: false });
  });

  it('flags the offer for the screen: made, asked again, moved on to the next paper, or over', () => {
    let s = atDocs('income-certificate');
    const offer = model(s, { intent: 'doc', docs: { address_proof: false } });
    expect([offer.paper, offer.alts]).toEqual(['address_proof', 'address_proof']);
    const why = model(offer.session, { intent: 'why', text: 'why?' });
    expect(keys(why).at(-1)).toBe('alt.ask');
    expect(why.alts).toBe('address_proof');
    const declined = step(why.session, NO);
    expect(declined.session.altAsk).toBeNull();
    expect(declined.alts).toBeUndefined();
    const next = model(declined.session, { intent: 'doc', docs: { income_proof: false } });
    expect([next.paper, next.alts]).toEqual(['income_proof', 'income_proof']);
    s = step(next.session, NO).session;
    expect(s.altAsk).toBeNull();
    const after = step(s, { intent: 'question', faq: 'unknown', alt: 'any', doc: 'address_proof', text: 'any other option for the address proof?' });
    expect(after.alts).toBe('address_proof');
    const fields = step(atDocs('income-certificate'), YES);
    expect(fields.session.step).toBe('FIELDS');
    const atField = step(fields.session, { intent: 'question', faq: 'unknown', alt: 'any', doc: 'address_proof', text: 'any other option for the address proof?' });
    expect([atField.paper, atField.alts]).toEqual(['address_proof', 'address_proof']);
  });
});
