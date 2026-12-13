import { describe, expect, it } from 'vitest';
import { getSkill } from '../lib/skills';
import { newSession, paperStatus, step } from '../lib/engine';
import { docsFromText, localInterpret } from '../lib/intents';
import { kindsHeard, allKinds } from '../lib/papers';
import { buildSystemPrompt } from '../lib/adapters/prompt';
import type { Interp, Lang, Out, Session } from '../lib/types';

/**
 * Papers help must never make the checklist wrong: a paper is marked as had only when the person says they have it, and
 * something brought in its place only when the person names it and that paper takes it.
 */

const keys = (o: Out) => o.say.map((x) => x.key);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const YES: Interp = { intent: 'yes', text: 'yes' };
const NO: Interp = { intent: 'no', text: 'no' };
const model = (s: Session, i: Omit<Interp, 'text'> & { text?: string }): Out => step(s, { text: '', confidence: 0.9, ...i });

function atDocs(id: string, lang: Lang = 'en'): Session {
  let s = step(newSession(lang), { intent: 'service', text: '', value: id }).session;
  s = step(s, YES).session;
  for (const g of getSkill(id)!.gates) s = step(s, g.pass ? YES : NO).session;
  expect(s.step).toBe('DOCS');
  return s;
}
/** Said offline, as typed. */
const said = (s: Session, text: string): Out =>
  step(s, localInterpret(text, { step: s.step, expectYesNo: true, inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: getSkill(s.skillId), nameField: false }));

describe('"I have X instead of Y" with X not on Y\'s list', () => {
  it('never marks Y as had: says X is not on the list, notes Y missing, and offers what is listed', () => {
    for (const [form, lang, text, doc] of [
      ['income-certificate', 'en', 'I have a voter ID instead of the light bill', 'address_proof'],
      ['income-certificate', 'gu', 'લાઇટ બિલના બદલે મતદાર કાર્ડ છે', 'address_proof'],
      ['income-certificate', 'hi', 'बिजली के बिल की जगह वोटर कार्ड है', 'address_proof'],
      ['birth-certificate-copy', 'en', 'I have a pan card instead of aadhaar', 'aadhaar'],
      ['income-certificate', 'en', 'I have a ration card instead of the income proof', 'income_proof'],
    ] as [string, Lang, string, string][]) {
      const o = said(atDocs(form, lang), text);
      expect(keys(o)[0], text).toBe('alt.not_listed');
      expect(o.session.docs, text).toEqual({ [doc]: false });
      expect(o.session.altAsk?.doc, text).toBe(doc);
      expect(o.session.alts ?? {}, text).toEqual({});
      expect(paperStatus(o.session).find((p) => p.id === doc)?.status, text).toBe('missing');
    }
  });

  it('never marks Y as had when the model says it has Y', () => {
    const o = model(atDocs('income-certificate'), { intent: 'doc', alt: 'voter_id', docs: { address_proof: true }, text: 'I have a voter ID instead of the light bill' });
    expect(keys(o)[0]).toBe('alt.not_listed');
    expect(o.session.docs).toEqual({ address_proof: false });
    const kept = model(atDocs('income-certificate'), { intent: 'doc', alt: 'voter_id', docs: { aadhaar: true, address_proof: true }, text: 'I have the aadhaar, and a voter ID instead of the light bill' });
    expect(kept.session.docs).toEqual({ aadhaar: true, address_proof: false });
  });

  it('still covers Y with a kind on its list, named with "instead of"', () => {
    const o = said(atDocs('income-certificate'), 'I have a ration card instead of the light bill');
    expect(keys(o)[0]).toBe('alt.noted');
    expect(o.session.alts).toEqual({ address_proof: 'ration_card' });
    expect(o.session.docs).toEqual({ address_proof: true });
  });

  it('a kind no paper of the form takes, with no paper named: says so and changes nothing', () => {
    const o = said(atDocs('income-certificate'), 'I have a sale deed instead');
    expect(keys(o)).toEqual(['alt.not_taken', 'docs.ask']);
    expect(o.session.docs).toEqual({});
  });

  it('during the details: says it is not on the list, with what is, and changes nothing', () => {
    const s = step(atDocs('income-certificate'), YES).session;
    expect(s.step).toBe('FIELDS');
    const o = said(s, 'I have a voter ID instead of the light bill');
    expect(keys(o).slice(0, 3)).toEqual(['alt.not_listed', 'need.address_proof', 'alt.offer']);
    expect(texts(o)).toMatch(
      /^Voter ID is not on the list for address proof\. The electricity bill is asked for as proof of your address\. In its place, the counter may take a paper that shows the same: ration card, water bill or bank passbook\./,
    );
    expect(o.session.docs).toEqual(s.docs);
    expect(o.session.alts ?? {}).toEqual({});
  });

  it('at an offer, a kind that is not listed is said to be not on the list, and the offer is asked again', () => {
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    const o = said(offer.session, 'I have a PAN card');
    expect(keys(o)[0]).toBe('alt.not_listed');
    expect(keys(o).at(-1)).toBe('alt.ask');
    expect(o.session.altAsk).toEqual({ doc: 'address_proof' });
    expect(o.session.docs).toEqual({ address_proof: false });
  });
});

describe('a question changes no paper', () => {
  it('offline: "is there an alternative to the aadhaar?" answers or offers, and marks nothing', () => {
    const none = said(atDocs('welfare-schemes'), 'is there an alternative to the aadhaar?');
    expect(keys(none)).toEqual(['need.aadhaar_welfare', 'kb.aadhaar.alt_welfare', 'doc.where.aadhaar', 'docs.ask']);
    expect(none.session.docs).toEqual({});
    const offer = said(atDocs('birth-certificate-copy'), 'is there an alternative to the aadhaar?');
    expect(offer.session.altAsk).toEqual({ doc: 'aadhaar' });
    expect(offer.session.docs).toEqual({});
    // "No" to an offer made for a question says nothing about the paper itself.
    const no = step(offer.session, NO);
    expect(no.session.docs).toEqual({});
    expect(no.session.altAsk).toBeNull();
  });

  it('model: paper ids on a question are never kept as had, nor as lacking unless the words say so', () => {
    const s = atDocs('income-certificate');
    const both = model(s, { intent: 'question', faq: 'docs', alt: 'any', docs: { aadhaar: true, address_proof: true }, text: 'is there an alternative to the aadhaar?' });
    expect(both.session.docs).toEqual({});
    const asked = model(s, { intent: 'question', faq: 'docs', alt: 'any', docs: { address_proof: false }, text: 'is there any other option for the light bill?' });
    expect(asked.session.docs).toEqual({});
    expect(asked.session.altAsk).toEqual({ doc: 'address_proof' });
    const why = model(s, { intent: 'why', doc: 'address_proof', docs: { address_proof: true }, text: 'why do you need the light bill?' });
    expect(why.session.docs).toEqual({});
    const what = model(s, { intent: 'what', doc: 'income_proof', docs: { income_proof: true }, text: 'what is the income proof?' });
    expect(what.session.docs).toEqual({});
  });

  it('model: a lack said in the question\'s own words is kept', () => {
    const o = model(atDocs('income-certificate'), { intent: 'question', faq: 'docs', alt: 'any', docs: { address_proof: false, aadhaar: true }, text: "I don't have the light bill, what else?" });
    expect(o.session.docs).toEqual({ address_proof: false });
    expect(o.session.altAsk).toEqual({ doc: 'address_proof' });
  });

  it('the model is told not to set papers on a question', () => {
    const p = buildSystemPrompt({ lang: 'en', skillId: 'income-certificate' });
    expect(p).toContain('Do not set "docs" on questions.');
    expect(p).not.toContain('as true if they name it');
  });
});

describe('the model\'s kind of paper is checked against the words', () => {
  it('"is there an alternative to the aadhaar?" with the paper\'s own kind from the model asks for what else, and changes nothing', () => {
    const o = model(atDocs('welfare-schemes'), { intent: 'question', alt: 'aadhaar_card', faq: 'unknown', text: 'is there an alternative to the aadhaar?' });
    expect(keys(o)).toEqual(['need.aadhaar_welfare', 'kb.aadhaar.alt_welfare', 'doc.where.aadhaar', 'docs.ask']);
    expect(o.session.docs).toEqual({});
    // Named alone ("will the Aadhaar card do?"), the paper's own kind is that paper: what it is.
    const own = model(atDocs('welfare-schemes'), { intent: 'question', alt: 'aadhaar_card', faq: 'unknown', text: 'will the aadhaar card do?' });
    expect(keys(own)[0]).toBe('doc.what.aadhaar');
  });

  it('a plain "haan ji" never covers the paper with a kind nobody mentioned', () => {
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    const o = model(offer.session, { intent: 'yes', alt: 'bank_passbook', text: 'haan ji' });
    expect(keys(o)).toEqual(['alt.which']);
    expect(o.session.alts ?? {}).toEqual({});
    expect(o.session.docs).toEqual({ address_proof: false });
  });

  it('a plain "yes" takes the only alternative when there is exactly one', () => {
    const offer = model(atDocs('welfare-schemes'), { intent: 'doc', docs: { welfare_passbook: false } });
    const o = model(offer.session, { intent: 'yes', alt: 'bank_passbook', text: 'haan' });
    expect(o.session.alts).toEqual({ welfare_passbook: 'post_office_passbook' });
  });

  it('keeps the kind when its words are said, or when it is the one just asked about', () => {
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    expect(model(offer.session, { intent: 'yes', alt: 'water_bill', text: 'haan, pani nu bill che' }).session.alts).toEqual({ address_proof: 'water_bill' });
    const one = model(atDocs('income-certificate'), { intent: 'question', alt: 'ration_card', faq: 'unknown', text: 'will a ration card do?' });
    expect(one.session.altAsk?.hint).toBe('ration_card');
    expect(model(one.session, { intent: 'yes', alt: 'ration_card', text: 'haan ji' }).session.alts).toEqual({ address_proof: 'ration_card' });
  });

  it('a statement or a question with a kind not in its words brings nothing in', () => {
    const s = atDocs('income-certificate');
    const st = model(s, { intent: 'doc', alt: 'ration_card', docs: { address_proof: false }, text: "I don't have the light bill" });
    expect(st.session.alts ?? {}).toEqual({});
    expect(keys(st)[0]).not.toBe('alt.noted');
    const q = model(s, { intent: 'question', faq: 'unknown', alt: 'ration_card', text: 'is there any other option?' });
    expect(keys(q)[0]).not.toBe('alt.listed');
  });
});

describe('generic words do not name a kind of paper, and "not" is decided per paper', () => {
  it('"I\'m leaving my passbook at home, I don\'t have it" is a missing passbook, not a school leaving certificate', () => {
    const o = said(atDocs('welfare-schemes'), "I'm leaving my passbook at home, I don't have it");
    expect(keys(o)).not.toContain('alt.noted');
    expect(o.session.alts ?? {}).toEqual({});
    expect(o.session.docs).toEqual({ welfare_passbook: false });
  });

  it('bare words such as "index", "driving", "receipt", "declaration" or "registry" bring nothing in', () => {
    for (const [form, text, doc] of [
      ['property-name-transfer', "I don't have the sale deed, please check the index", 'sale_deed'],
      ['property-name-transfer', "I don't have the aadhaar, I am driving to the office", 'aadhaar'],
      ['water-drainage-connection', "I don't have the property tax bill, the receipt is with my brother", 'property_tax_bill'],
      ['income-certificate', "I don't have the salary slip, I can sign a declaration", 'income_proof'],
      ['water-drainage-connection', "I don't have the sale deed, it is at the registry", 'sale_deed'],
    ] as [string, string, string][]) {
      const o = said(atDocs(form), text);
      expect(keys(o), text).not.toContain('alt.noted');
      expect(o.session.alts ?? {}, text).toEqual({});
      expect(o.session.docs[doc], text).toBe(false);
    }
  });

  it('keeps the multi-word names', () => {
    const heard = (t: string) => kindsHeard(t, allKinds()).map((h) => h.kind.id);
    expect(heard('I have the school leaving certificate')).toContain('school_leaving_certificate');
    expect(heard('leaving certificate')).toContain('school_leaving_certificate');
    expect(heard('a driving licence')).toContain('driving_licence');
    expect(heard('my voter id')).toContain('voter_id');
    expect(heard('ration card')).toContain('ration_card');
    expect(heard('pan card')).toContain('pan_card');
    expect(heard('the index copy')).toContain('index_copy');
    for (const t of ['I am leaving', 'driving', 'the index', 'a receipt', 'a declaration', 'post office', 'the registry', 'deed', 'voter', 'ration', 'pan', 'dl', 'lc', 'tc', 'electricity', 'discharge']) expect(heard(t), t).toEqual([]);
  });

  it('a lack said for one paper is not undone by words heard elsewhere in the sentence', () => {
    const sk = getSkill('income-certificate')!;
    expect(docsFromText(sk, "I don't have the light bill, will a ration card do?")).toEqual({ address_proof: false });
    expect(docsFromText(sk, "I don't have the light bill, but rent agreement maybe")).toEqual({ address_proof: false });
    expect(docsFromText(getSkill('welfare-schemes')!, "I'm leaving my passbook at home, I don't have it")).toEqual({ welfare_passbook: false });
  });
});

describe('the offer, with "all", "both" and a kind no paper takes', () => {
  it('"yes, I have all the papers" during an offer: the other papers are there, and the offer stays open', () => {
    for (const [lang, text] of [['en', 'yes I have all the papers'], ['gu', 'હા, બધા છે'], ['hi', 'हाँ, सब हैं']] as [Lang, string][]) {
      const offer = model(atDocs('income-certificate', lang), { intent: 'doc', docs: { address_proof: false } });
      const o = said(offer.session, text);
      expect(keys(o), text).toEqual(['alt.rest_noted', 'alt.ask']);
      expect(o.session.docs, text).toEqual({ aadhaar: true, address_proof: false, income_proof: true });
      expect(o.session.altAsk, text).toEqual({ doc: 'address_proof' });
    }
    // With nothing else left to answer, the offer is said again.
    const s = model(atDocs('income-certificate'), { intent: 'doc', docs: { aadhaar: true, income_proof: true, address_proof: false } });
    expect(s.session.altAsk).toEqual({ doc: 'address_proof' });
    expect(keys(said(s.session, 'yes I have all of them'))).toEqual(['alt.offer', 'alt.ask']);
    // "All right" is not every paper.
    expect(keys(said(s.session, 'yes all right'))).toEqual(['alt.which']);
  });

  it('a model\'s "every paper is there" does not mark the offered paper as had unless the words name it', () => {
    const offer = model(atDocs('income-certificate'), { intent: 'doc', docs: { address_proof: false } });
    const all = model(offer.session, { intent: 'yes', docs: { aadhaar: true, address_proof: true, income_proof: true }, text: 'yes I have all the papers' });
    expect(all.session.docs.address_proof).toBe(false);
    expect(all.session.altAsk).toEqual({ doc: 'address_proof' });
    const found = model(offer.session, { intent: 'doc', docs: { address_proof: true }, text: 'actually I found the light bill' });
    expect(found.session.docs.address_proof).toBe(true);
    expect(found.session.altAsk).toBeNull();
  });

  it('"पासबुक चलेगी?" with no paper meant, for a form none of whose papers takes it: says so and changes nothing', () => {
    for (const [lang, text] of [['hi', 'पासबुक चलेगी?'], ['en', 'will a bank passbook do?'], ['gu', 'પાસબુક ચાલશે?']] as [Lang, string][]) {
      const s = atDocs('marriage-registration', lang);
      const o = said(s, text);
      expect(keys(o), text).toEqual(['alt.not_taken', 'docs.ask']);
      expect(o.session.docs, text).toEqual({});
      expect(o.session.docMode, text).toBe(s.docMode);
    }
  });

  it('a kind brought for one paper is asked about once for another that takes it, and "both" covers both', () => {
    const atEach = () => said(said(atDocs('marriage-registration'), 'no').session, 'no').session; // which? -> one by one
    let s = said(atEach(), 'no').session; // the ID: no -> offer
    s = said(s, 'yes the passport').session;
    expect(s.alts).toEqual({ marriage_ids: 'passport' });
    const age = said(s, 'no'); // the age proof: no
    expect(keys(age)).toEqual(['alt.also']);
    expect(texts(age)).toBe('The passport can also be brought instead of age proof of both. Note it for that one too?');
    expect(age.session.altAsk).toEqual({ doc: 'marriage_age_proof', hint: 'passport', also: true });
    const yes = said(age.session, 'yes');
    expect(yes.session.alts).toEqual({ marriage_ids: 'passport', marriage_age_proof: 'passport' });
    // "No": why that paper is needed, and its other alternatives.
    expect(keys(said(age.session, 'no'))).toEqual(['need.marriage_age_proof', 'alt.offer', 'alt.ask']);
    // "Both" at the first offer covers every paper that takes it.
    const both = said(said(atEach(), 'no').session, 'the passport, for both');
    expect(keys(both).slice(0, 2)).toEqual(['alt.noted', 'alt.noted']);
    expect(both.session.alts).toEqual({ marriage_ids: 'passport', marriage_age_proof: 'passport' });
    // Both said missing at once, then the passport for one: asked once about the other.
    const two = model(atDocs('marriage-registration'), { intent: 'doc', docs: { marriage_ids: false, marriage_age_proof: false } });
    const asked = model(two.session, { intent: 'question', alt: 'any', doc: 'marriage_ids', text: 'what else for the ID?' });
    const picked = said(asked.session, 'passport');
    expect(keys(picked)).toEqual(['alt.noted', 'alt.also']);
    expect(picked.paper).toBe('marriage_age_proof');
  });
});
