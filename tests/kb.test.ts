import { describe, expect, it } from 'vitest';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import en from '../i18n/en.json';
import { READY_SKILLS, getSkill } from '../lib/skills';
import { KB_EXTRA, KB_TOPICS, kbAnswer, kbKey, kbMatch, kbSources } from '../lib/kb';
import { localInterpret } from '../lib/intents';
import { t } from '../lib/i18n';
import { currentField, expectsYesNo, newSession, skillOf, step } from '../lib/engine';
import { sourcesFor } from '../lib/adapters/citableTexts';
import { sanitize } from '../lib/adapters/sanitize';
import type { Interp, Lang, Out, Session } from '../lib/types';

const dicts = { gu, hi, en } as unknown as Record<Lang, Record<string, unknown>>;
const LANGS: Lang[] = ['gu', 'hi', 'en'];
const HEDGE: Record<Lang, RegExp> = { en: /counter decides/i, gu: /કાઉન્ટર નક્કી કરશે/, hi: /काउंटर तय करेगा/ };

describe('the papers knowledge base', () => {
  it('has every topic for every paper of every ready form, in Gujarati, Hindi and English', () => {
    for (const sk of READY_SKILLS) {
      for (const d of sk.documents) {
        for (const topic of KB_TOPICS) {
          const key = kbKey(d, topic);
          for (const lang of LANGS) expect(dicts[lang][key], `${lang}:${sk.id}:${d.id}:${topic} (${key})`).toBeTypeOf('string');
        }
      }
    }
  });

  it('keeps every per-form text a skill names, and only known topics', () => {
    for (const sk of READY_SKILLS) {
      for (const d of sk.documents) {
        for (const [topic, key] of Object.entries(d.kb ?? {})) {
          expect(KB_TOPICS, `${sk.id}:${d.id}`).toContain(topic);
          for (const lang of LANGS) expect(dicts[lang][key!], `${lang}:${key}`).toBeTypeOf('string');
        }
      }
    }
  });

  it('says the reason for the old certificate per form', () => {
    const why = (id: string, doc: string) => kbKey(getSkill(id)!.documents.find((d) => d.id === doc)!, 'why');
    expect(new Set([why('birth-cert-name-correction', 'old_certificate'), why('birth-cert-add-name', 'old_certificate'), why('birth-certificate-copy', 'old_copy')]).size).toBe(3);
    expect(why('property-name-transfer', 'aadhaar')).not.toBe(why('income-certificate', 'aadhaar'));
  });

  it('never states a fee, a number or a time, and ends the extra topics with "the counter decides"', () => {
    for (const lang of LANGS) {
      for (const [key, v] of Object.entries(dicts[lang])) {
        if (!key.startsWith('kb.') || typeof v !== 'string') continue;
        expect(v, `${lang}:${key}`).not.toMatch(/\p{Nd}|₹/u);
        if (lang === 'en') expect(v, key).not.toMatch(/\b(fees?|free|rupees?|days?|weeks?|months?|years?|hours?|tomorrow|today)\b/i);
        if (KB_EXTRA.some((x) => key.endsWith(`.${x}`) || key.includes(`.${x}_`))) expect(v, `${lang}:${key}`).toMatch(HEDGE[lang]);
      }
    }
  });

  it('marks its examples as examples', () => {
    for (const sk of READY_SKILLS) {
      for (const d of sk.documents) {
        const alt = String(dicts.en[kbKey(d, 'alt')]);
        expect(alt, d.id).toMatch(/counter decides/i);
      }
    }
  });

  it('gives the model every text for the chosen form, once, and nothing before a form is chosen', () => {
    expect(kbSources(null, 'en')).toEqual([]);
    for (const sk of READY_SKILLS) {
      for (const lang of LANGS) {
        const src = kbSources(sk.id, lang);
        const keys = src.map((x) => x.key);
        expect(new Set(keys).size, sk.id).toBe(keys.length);
        for (const d of sk.documents) for (const topic of KB_TOPICS) expect(keys, `${sk.id}:${lang}`).toContain(kbKey(d, topic));
        for (const x of src) expect(x.text, x.key).toBe(dicts[lang][x.key]);
      }
    }
  });
});

describe('answering offline: a paper and a topic in the words', () => {
  const cases: [string, Lang, string, string][] = [
    // [form, language, what was said, the text that answers]
    ['income-certificate', 'en', 'what if I lost my aadhaar card?', 'kb.aadhaar.lost'],
    ['income-certificate', 'en', 'can I bring a photocopy of the aadhaar', 'kb.aadhaar.copy'],
    ['income-certificate', 'en', 'is an e-aadhaar okay?', 'kb.aadhaar.copy'],
    ['income-certificate', 'en', 'the light bill is in my landlord\'s name', 'kb.address_proof.match'],
    ['income-certificate', 'en', 'how old can the light bill be?', 'kb.address_proof.recent'],
    ['income-certificate', 'en', 'what else can I bring instead of a salary slip?', 'kb.income_proof.alt'],
    ['income-certificate', 'hi', 'आधार कार्ड खो गया तो क्या करें?', 'kb.aadhaar.lost'],
    ['income-certificate', 'hi', 'आधार की फोटोकॉपी चलेगी?', 'kb.aadhaar.copy'],
    ['income-certificate', 'hi', 'पुराना बिजली का बिल चलेगा?', 'kb.address_proof.recent'],
    ['income-certificate', 'hi', 'वेतन पर्ची के बदले क्या ला सकते हैं?', 'kb.income_proof.alt'],
    ['income-certificate', 'gu', 'આધાર ખોવાઈ ગયું છે તો શું કરવું?', 'kb.aadhaar.lost'],
    // "Will the light bill do?": the light bill is the address proof itself; a ration card is something brought instead.
    ['income-certificate', 'gu', 'લાઇટ બિલ ચાલશે?', 'doc.what.address_proof'],
    ['income-certificate', 'gu', 'રેશન કાર્ડ ચાલશે?', 'kb.address_proof.alt'],
    ['income-certificate', 'hi', 'राशन कार्ड चलेगा?', 'kb.address_proof.alt'],
    ['income-certificate', 'gu', 'લાઇટ બિલ પપ્પાના નામે છે', 'kb.address_proof.match'],
    ['income-certificate', 'gu', 'આવકના પુરાવાની ઝેરોક્ષ ચાલશે?', 'kb.income_proof.copy'],
    ['income-certificate', 'en', 'aadhaar kho gaya to kya karu', 'kb.aadhaar.lost'],
    ['income-certificate', 'en', 'light bill purana chalega kya', 'kb.address_proof.recent'],
    ['birth-cert-name-correction', 'en', 'the name on the aadhaar is different', 'kb.child_aadhaar.match'],
    ['birth-cert-name-correction', 'en', 'does the name on the old certificate have to match?', 'kb.old_certificate.match_correction'],
    ['birth-cert-name-correction', 'gu', 'મારા આધારની ઝેરોક્ષ ચાલશે?', 'kb.parent_id.copy'],
    ['birth-cert-name-correction', 'hi', 'ड्राइविंग लाइसेंस एक्सपायर हो गया है, चलेगा?', 'kb.parent_id.recent'],
    ['birth-cert-name-correction', 'en', 'why do you need the old certificate', 'kb.old_certificate.why_correction'],
    ['birth-cert-add-name', 'en', 'why do you need the old certificate', 'kb.old_certificate.why_add_name'],
    ['birth-cert-name-correction', 'en', 'where can I get a copy of the old certificate', 'doc.where.old_certificate'],
    ['birth-certificate-copy', 'en', 'I lost the old copy, what now?', 'kb.old_copy.lost'],
    ['birth-certificate-copy', 'gu', 'જૂની નકલ ન હોય તો?', 'kb.old_copy.lost'],
    ['birth-certificate-copy', 'en', 'do I need the old copy?', 'doc.why.old_copy'],
    ['property-name-transfer', 'en', 'the sale deed is lost', 'kb.sale_deed.lost'],
    ['property-name-transfer', 'hi', 'बैनामा खो गया है तो क्या करें', 'kb.sale_deed.lost'],
    ['property-name-transfer', 'gu', 'દસ્તાવેજ ખોવાઈ ગયો છે', 'kb.sale_deed.lost'],
    ['property-name-transfer', 'gu', 'વેરા બિલ પર જૂના માલિકનું નામ અલગ છે', 'kb.property_tax_bill.match'],
    ['property-name-transfer', 'en', 'sale deed ki xerox chalegi?', 'kb.sale_deed.copy'],
    ['property-name-transfer', 'en', "does the name on the new owner's aadhaar need to match?", 'kb.aadhaar.match_property'],
  ];
  for (const [form, lang, said, key] of cases) {
    it(`${form} [${lang}] "${said}"`, () => expect(kbAnswer(form, lang, said)).toBe(key));
  }

  it('leaves fees, time and money to the employee', () => {
    for (const said of ['how much does a copy of the sale deed cost?', 'आधार की फोटोकॉपी में कितने पैसे लगेंगे?', 'ઝેરોક્ષની ફી કેટલી છે?', 'how long does it take if the aadhaar is lost?']) {
      expect(kbAnswer('property-name-transfer', 'en', said), said).toBeNull();
    }
  });

  it('needs a paper: the papers in general are the papers question', () => {
    expect(kbAnswer('income-certificate', 'en', 'what if I lose it?')).toBeNull();
    expect(kbAnswer('property-name-transfer', 'hi', 'कौन से दस्तावेज चाहिए?')).toBeNull();
    expect(kbAnswer(null, 'en', 'what if I lost my aadhaar?')).toBeNull();
  });

  it('uses the paper on screen when the words name none', () => {
    const sk = getSkill('birth-cert-name-correction')!;
    expect(kbMatch(sk, 'what if it is lost?', 'old_certificate')?.doc.id).toBe('old_certificate');
    expect(kbMatch(sk, 'what if it is lost?', 'old_certificate')?.topic).toBe('lost');
  });
});

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const keys = (o: Out) => o.say.map((x) => x.key);
const YES: Record<Lang, string> = { en: 'yes', gu: 'હા', hi: 'हाँ' };
const NO: Record<Lang, string> = { en: 'no', gu: 'ના', hi: 'नहीं' };
function atDocs(id: string, lang: Lang = 'en'): Session {
  const s = step(newSession(lang), { intent: 'service', text: '', value: id }).session;
  return run(s, YES[lang], ...getSkill(id)!.gates.map((g) => (g.pass ? YES[lang] : NO[lang])));
}
const model = (s: Session, i: Omit<Interp, 'confidence'>): Out => step(s, { confidence: 0.9, ...i });

describe('paper questions in the conversation', () => {
  it('answers at the papers step from the knowledge base, changes nothing, and asks the papers question again', () => {
    for (const [lang, said, answer] of [
      ['gu', 'આધાર ખોવાઈ ગયું છે તો શું કરવું?', ['kb.aadhaar.lost']],
      ['hi', 'आधार की फोटोकॉपी चलेगी?', ['kb.aadhaar.copy']],
      ['en', 'the light bill is in my father\'s name', ['kb.address_proof.match']],
      // "Will the light bill do?": the light bill is the address proof itself.
      ['gu', 'લાઇટ બિલ ચાલશે કે નહીં', ['doc.what.address_proof', 'doc.where.address_proof']],
    ] as [Lang, string, string[]][]) {
      const s = atDocs('income-certificate', lang);
      const o = say(s, said);
      expect(keys(o), said).toEqual([...answer, 'docs.ask']);
      expect(o.session.docs, said).toEqual({});
      expect(o.session.step).toBe('DOCS');
    }
  });

  it('offers what can be brought instead at the papers step, and waits for the answer', () => {
    const o = say(atDocs('income-certificate'), 'what else can I bring instead of a salary slip?');
    expect(keys(o)).toEqual(['need.income_proof', 'kb.income_proof.alt', 'alt.ask']);
    expect(o.session.docs).toEqual({});
    expect(o.session.altAsk).toEqual({ doc: 'income_proof' });
    expect(o.paper).toBe('income_proof');
  });

  it('still takes a plain statement about a paper as an answer', () => {
    expect(say(atDocs('income-certificate', 'gu'), 'આધાર ખોવાઈ ગયું છે').session.docs).toEqual({ aadhaar: false });
    expect(say(atDocs('income-certificate', 'hi'), 'आधार नहीं है').session.docs).toEqual({ aadhaar: false });
  });

  it('answers in the middle of a field and asks the field again', () => {
    const s = run(atDocs('income-certificate'), 'yes');
    expect(currentField(s)?.id).toBe('applicant_name');
    const o = say(s, 'can I bring a photocopy of the light bill?');
    expect(keys(o)).toEqual(['kb.address_proof.copy', 'field.applicant_name.ask']);
    expect(o.session.answers).toEqual({});
  });

  it('answers about the paper the current question is read from when none is named', () => {
    const s = run(atDocs('birth-cert-name-correction'), 'yes');
    expect(currentField(s)?.id).toBe('reg_no');
    expect(keys(say(s, 'what if it is lost?'))[0]).toBe('kb.old_certificate.lost');
    // "Old" here is about the value, not the paper's age: the field's own help.
    const name = run(s, 'B 2019 04821', 'yes');
    expect(currentField(name)?.id).toBe('correct_name');
    expect(keys(say(name, "what's the old name?"))[0]).toBe('help.what.correct_name');
  });

  it('gives the form its own reason for a paper', () => {
    expect(keys(say(atDocs('birth-cert-name-correction'), 'why do you need the old certificate'))[0]).toBe('kb.old_certificate.why_correction');
    expect(keys(say(atDocs('birth-cert-add-name'), 'why do you need the old certificate'))[0]).toBe('kb.old_certificate.why_add_name');
    expect(keys(say(atDocs('property-name-transfer'), 'why do you need the aadhaar'))[0]).toBe('kb.aadhaar.why_property');
  });

  it('never answers a fee question from the knowledge base', () => {
    const o = say(atDocs('property-name-transfer'), 'how much does a copy of the sale deed cost?');
    expect(keys(o)[0]).toBe('faq.fees');
    expect(o.session.docs).toEqual({});
  });

  it('does not take a correction at a read-back for a question', () => {
    const s = run(atDocs('birth-cert-name-correction'), 'yes', 'B 2019 04821', 'yes', 'Aarav Patel');
    expect(s.awaiting).toBe('confirm');
    expect(localInterpret('no, the spelling on the aadhaar is Aarav', ctxOf(s)).intent).not.toBe('what');
  });

  it("falls back to the knowledge base when the model's answer was dropped", () => {
    const s = atDocs('income-certificate');
    // The model called it a question but wrote no answer that passed the guards (or none at all).
    expect(keys(model(s, { intent: 'question', faq: 'docs', text: 'what if I lose my aadhaar card' }))).toEqual(['kb.aadhaar.lost', 'docs.ask']);
    expect(keys(model(s, { intent: 'question', faq: 'unknown', text: 'what if I lose my aadhaar card' }))).toEqual(['kb.aadhaar.lost', 'docs.ask']);
    // A paper question the model labelled "where", about a paper it named.
    expect(keys(model(atDocs('property-name-transfer'), { intent: 'where', doc: 'sale_deed', text: 'it is lost, from where do I get it now' }))[0]).toBe('kb.sale_deed.lost');
    // A question about the papers in general stays the papers answer.
    expect(keys(model(s, { intent: 'question', faq: 'docs', text: 'which papers do I need?' }))[0]).toBe('faq.docs');
  });

  it("uses the model's guarded answer when it wrote one", () => {
    const s = atDocs('income-certificate');
    const o = model(s, { intent: 'question', faq: 'docs', text: 'what if I lose my aadhaar card', answer: 'You can usually download an e-Aadhaar.', sources: ['kb.aadhaar.lost'] });
    expect(o.say[0]).toMatchObject({ key: 'answer', text: 'You can usually download an e-Aadhaar.' });
  });
});

describe('the model may cite the knowledge base', () => {
  it('is given every knowledge-base text of the chosen form', () => {
    const src = sourcesFor('income-certificate', 'hi');
    for (const k of ['kb.aadhaar.lost', 'kb.address_proof.recent', 'kb.income_proof.alt', 'doc.where.aadhaar']) expect(src[k], k).toBe(t('hi', k));
    expect(sourcesFor('property-name-transfer', 'en')).toHaveProperty(['kb.aadhaar.why_property']);
    expect(sourcesFor('birth-certificate-copy', 'en')).toHaveProperty(['kb.old_copy.lost']);
    expect(sourcesFor(null, 'en')).not.toHaveProperty(['kb.aadhaar.lost']);
  });

  it('keeps an answer that rewords a knowledge-base text, and drops one that adds a fee or a time', () => {
    const ctx = { skillId: 'income-certificate', lang: 'en' as Lang };
    const ok = sanitize({ intent: 'question', faq: 'docs', answer: 'If the card is lost, an e-Aadhaar can usually be downloaded with the linked mobile number. The counter decides.', sources: ['kb.aadhaar.lost'], confidence: 0.9 }, ctx);
    expect(ok?.answer).toMatch(/e-Aadhaar/);
    expect(ok?.sources).toEqual(['kb.aadhaar.lost']);
    const fee = sanitize({ intent: 'question', faq: 'docs', answer: 'If the card is lost, download the e-Aadhaar for free in two days.', sources: ['kb.aadhaar.lost'], confidence: 0.9 }, ctx);
    expect(fee?.answer).toBe('');
    const gu = sanitize({ intent: 'question', faq: 'docs', answer: 'કાર્ડ ખોવાઈ ગયું હોય તો જોડાયેલા મોબાઇલ નંબરથી સામાન્ય રીતે ઈ-આધાર ડાઉનલોડ થઈ શકે. કાઉન્ટર નક્કી કરશે.', sources: ['kb.aadhaar.lost'], confidence: 0.9 }, { ...ctx, lang: 'gu' });
    expect(gu?.answer).toMatch(/ઈ-આધાર/);
  });
});
