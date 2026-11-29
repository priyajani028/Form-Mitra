import { describe, expect, it } from 'vitest';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import en from '../i18n/en.json';
import { READY_SKILLS, getSkill } from '../lib/skills';
import { KB_EXTRA, KB_TOPICS, kbAnswer, kbKey, kbMatch, kbSources } from '../lib/kb';
import type { Lang } from '../lib/types';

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
    ['income-certificate', 'gu', 'લાઇટ બિલ ચાલશે?', 'kb.address_proof.alt'],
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
