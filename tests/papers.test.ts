import { describe, expect, it } from 'vitest';
import { docsFromText, localInterpret } from '../lib/intents';
import { getSkill } from '../lib/skills';
import { faqSays } from '../lib/faq';
import { t } from '../lib/i18n';
import { checklist, expectsYesNo, missingDocs, newSession, skillOf, step, toggleDoc } from '../lib/engine';
import type { Lang, Out, Session } from '../lib/types';

const skill = (id: string) => getSkill(id)!;
const docs = (id: string, text: string) => docsFromText(skill(id), text);

const say = (s: Session, text: string): Out =>
  step(s, localInterpret(text, { step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) }));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const keys = (o: Out) => o.say.map((x) => x.key);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const YES: Record<Lang, string> = { en: 'yes', gu: 'હા', hi: 'हाँ' };
const NO: Record<Lang, string> = { en: 'no', gu: 'ના', hi: 'नहीं' };
/** At the papers step of a form: confirmed, every rule question passed. */
function atDocs(id: string, lang: Lang = 'en'): Session {
  const s = step(newSession(lang), { intent: 'service', text: '', value: id }).session;
  return run(s, YES[lang], ...skill(id).gates.map((g) => (g.pass ? YES[lang] : NO[lang])));
}

describe('paper words people use', () => {
  it('hears light bills and rent agreements for the income address proof, in every script', () => {
    for (const said of ['लाइट बिल नहीं है', 'बिजली का बिल नहीं है', 'किराया करार नहीं है', 'रेंट एग्रीमेंट नहीं है', 'લાઇટ બિલ નથી', 'લાઈટ બિલ નથી', 'વીજળી બિલ નથી', 'ભાડા કરાર નથી', 'no rent agreement', 'bijli ka bill nahi hai']) {
      expect(docs('income-certificate', said), said).toEqual({ address_proof: false });
    }
    // The broken alias mixed two scripts; no paper word may do that.
    for (const sk of ['income-certificate', 'birth-cert-name-correction', 'birth-cert-add-name', 'birth-certificate-copy', 'property-name-transfer']) {
      for (const d of skill(sk).documents) for (const a of d.aliases) expect(/[ऀ-ॿ]/.test(a) && /[઀-૿]/.test(a), `${sk}:${d.id}:${a}`).toBe(false);
    }
  });

  it('hears voter cards and driving licences as papers brought in place of the parent ID, not as the parent ID', () => {
    // Lacking a paper listed in its place says nothing about the parent ID itself (QA-17).
    for (const said of ['ચૂંટણી કાર્ડ નથી', 'મતદાર કાર્ડ નથી', 'ડ્રાઇવિંગ લાઇસન્સ નથી', 'ड्राइविंग लाइसेंस नहीं है', 'मतदाता पहचान पत्र नहीं है']) {
      expect(docs('birth-cert-name-correction', said), said).toEqual({});
      expect(docs('birth-cert-add-name', said), said).toEqual({});
    }
    for (const [said, kind] of [['ચૂંટણી કાર્ડ છે', 'voter_id'], ['ड्राइविंग लाइसेंस है', 'driving_licence'], ['I have my voter ID', 'voter_id']]) {
      for (const form of ['birth-cert-name-correction', 'birth-cert-add-name']) {
        const s = say(atDocs(form), said).session;
        expect(s.alts?.parent_id, `${form}: ${said}`).toBe(kind);
      }
    }
  });

  it('hears the deed words for the sale deed', () => {
    for (const said of ['दस्तावेज नहीं है', 'डीड नहीं है', 'ડીડ નથી', 'સેલ ડીડ નથી']) expect(docs('property-name-transfer', said), said).toEqual({ sale_deed: false });
  });

  it('hears the old certificate by its stems', () => {
    for (const said of ['દાખલા નથી', 'જૂના દાખલા નથી', 'નકલ નથી', 'पुराना प्रमाण पत्र नहीं है', 'purana certificate nahi hai']) {
      expect(docs('birth-cert-name-correction', said), said).toEqual({ old_certificate: false });
    }
    expect(docs('birth-cert-add-name', 'જૂનો દાખલો નથી')).toEqual({ old_certificate: false });
  });
});

describe("a parent's own Aadhaar", () => {
  it('counts as the parent ID, not the child Aadhaar', () => {
    for (const said of ['મારું આધાર છે', 'मेरा आधार है', 'I have my aadhaar', 'पिता का आधार है', 'મમ્મીનું આધાર છે']) {
      expect(docs('birth-cert-name-correction', said), said).toEqual({ parent_id: true });
    }
  });

  it("still counts the child's Aadhaar as the child's", () => {
    for (const said of ['બાળકનું આધાર છે', 'મારા બાળકનું આધાર છે', 'मेरे बच्चे का आधार है', "I have my child's aadhaar", 'aadhaar hai']) {
      expect(docs('birth-cert-name-correction', said), said).toEqual({ child_aadhaar: true });
    }
    expect(docs('birth-cert-name-correction', 'मेरा आधार है लेकिन बच्चे का आधार नहीं है')).toEqual({ parent_id: true, child_aadhaar: false });
  });

  it('is the Aadhaar card brought in place of the parent ID on the add-name form, which has no child Aadhaar', () => {
    expect(docs('birth-cert-add-name', 'આધાર છે')).toEqual({});
    expect(say(atDocs('birth-cert-add-name'), 'આધાર છે').session.alts).toEqual({ parent_id: 'aadhaar_card' });
    // Not having an Aadhaar says nothing about the parent ID: Mitra asks which paper is missing.
    expect(docs('birth-cert-add-name', 'आधार नहीं है')).toEqual({});
    expect(keys(say(atDocs('birth-cert-add-name', 'hi'), 'आधार नहीं है'))).toContain('docs.which');
  });

  it('is still the Aadhaar on forms where the applicant brings their own', () => {
    expect(docs('income-certificate', 'मेरा आधार है')).toEqual({ aadhaar: true });
  });
});

describe('optional papers', () => {
  it('the copy form has its own optional old copy, not the old certificate', () => {
    const d = skill('birth-certificate-copy').documents.find((x) => x.id === 'old_copy');
    expect(d?.required).toBe(false);
    expect(skill('birth-certificate-copy').documents.some((x) => x.id === 'old_certificate')).toBe(false);
  });

  it('never calls an optional paper missing', () => {
    const s0 = atDocs('birth-certificate-copy');
    const o = say(s0, "I don't have an old copy");
    expect(o.session.docs).toEqual({ old_copy: false });
    expect(keys(o)).toEqual(['docs.optional', 'docs.rest']);
    expect(texts(o)).not.toMatch(/Noted|Missing/);
    const done = say(o.session, 'yes');
    expect(done.session.step).toBe('FIELDS');
    expect(keys(done)[0]).toBe('docs.optional_ok');
    expect(done.mood).toBe('happy');
    expect(missingDocs(done.session)).toEqual([]);
  });

  it('still says a needed paper is missing, and only that one', () => {
    const s = run(atDocs('birth-certificate-copy'), 'no');
    expect(s.docMode).toBe('which');
    const o = say(toggleDoc(toggleDoc(s, 'old_copy'), 'aadhaar'), 'yes');
    expect(keys(o)[0]).toBe('docs.missing');
    expect(texts(o)).toMatch(/Missing: Your Aadhaar\./);
    expect(texts(o)).not.toMatch(/Old copy/);
    expect(missingDocs(o.session)).toEqual(['aadhaar']);
  });

  it('asks about an optional paper as "only if you have it"', () => {
    const s = run(atDocs('birth-certificate-copy', 'gu'), 'ના');
    const o = say(s, 'ના');
    expect(o.session.docMode).toBe('each');
    const asked = say(o.session, 'હા');
    expect(keys(asked)).toEqual(['doc.one.ask_optional']);
  });

  it('marks optional papers on the checklist (C5)', () => {
    const s = run(atDocs('birth-certificate-copy'), 'yes');
    expect(checklist(s)).toEqual([
      { id: 'aadhaar', labelKey: 'doc.aadhaar', have: true },
      { id: 'old_copy', labelKey: 'doc.old_copy', have: true, optional: true },
    ]);
    for (const id of ['birth-cert-name-correction', 'income-certificate', 'property-name-transfer', 'birth-cert-add-name']) {
      expect(checklist(run(atDocs(id), 'yes')).some((c) => c.optional), id).toBe(false);
    }
  });

  it('lists the optional paper apart in the papers answer', () => {
    for (const lang of ['en', 'gu', 'hi'] as Lang[]) {
      const [line] = faqSays(lang, skill('birth-certificate-copy'), 'docs');
      expect(line.key).toBe('faq.docs_optional');
      expect(line.text).not.toMatch(/\{|\}/);
    }
    expect(faqSays('en', skill('birth-certificate-copy'), 'docs')[0].text).toBe('For this you need: Your Aadhaar. If you have it, also bring: Old copy of the certificate.');
    expect(faqSays('en', skill('income-certificate'), 'docs')[0].key).toBe('faq.docs');
  });
});

describe('"which papers don\'t you have?"', () => {
  const which = (lang: Lang = 'en') => {
    const s = run(atDocs('birth-cert-name-correction', lang), lang === 'en' ? 'I have only two out of three' : lang === 'gu' ? 'ત્રણમાંથી ફક્ત બે છે' : 'तीन में से सिर्फ दो हैं');
    expect(s.docMode).toBe('which');
    return s;
  };

  it('takes a paper named without a "not" as the one missing, in each language', () => {
    for (const [lang, said] of [['gu', 'આધાર'], ['hi', 'आधार'], ['en', 'the aadhaar'], ['en', 'aadhaar card']] as [Lang, string][]) {
      const o = say(which(lang), said);
      expect(o.session.docs, `${lang}:${said}`).toEqual({ child_aadhaar: false });
      expect(keys(o)).toEqual(['need.child_aadhaar', 'alt.offer', 'alt.ask']);
      // "No" to all of them: the child's name is read from the Aadhaar, so the form stops there.
      const declined = say(o.session, NO[lang]);
      expect(declined.session.blocked).toBe(true);
      expect(keys(declined)).toEqual(['stop.no_form_alt', 'stop.handoff', 'gate.timer_note']);
    }
  });

  it('never ends with "you have everything" after naming the missing paper', () => {
    const which = run(atDocs('income-certificate', 'gu'), 'ત્રણમાંથી ફક્ત બે છે');
    expect(which.docMode).toBe('which');
    const o = say(run(which, 'લાઇટ બિલ', 'ના'), 'હા');
    expect(o.session.step).toBe('FIELDS');
    // Named as missing when it was declined: the closing line does not name it again.
    expect(keys(o)[0]).toBe('docs.go_on');
    expect(keys(o)).not.toContain('docs.all');
    expect(checklist(o.session).find((c) => c.id === 'address_proof')?.have).toBe(false);
  });

  it('keeps a sentence that says which it has and which it lacks as said', () => {
    expect(say(which(), 'I have the aadhaar but not the ID').session.docs).toEqual({ child_aadhaar: true, parent_id: false });
    expect(say(which(), 'old certificate nahi hai').session.docs).toEqual({ old_certificate: false });
  });

  it('applies to the model\'s label too', () => {
    const o = step(which('gu'), { intent: 'doc', text: 'જૂનો દાખલો', docs: { old_certificate: true }, confidence: 0.9 });
    expect(o.session.docs).toEqual({ old_certificate: false });
  });

  it('leaves the first question, "do you have these papers?", as it was', () => {
    expect(say(atDocs('birth-cert-name-correction'), 'aadhaar hai').session.docs).toEqual({ child_aadhaar: true });
  });
});

describe('wording that fits every form', () => {
  it('explains the papers step without naming birth-certificate papers', () => {
    const banned: Record<Lang, RegExp> = { en: /old certificate|child/i, gu: /દાખલો|બાળક/, hi: /प्रमाणपत्र|बच्चे/ };
    for (const lang of ['en', 'gu', 'hi'] as Lang[]) {
      for (const k of ['help.what.docs', 'help.where.docs']) expect(t(lang, k), `${lang}:${k}`).not.toMatch(banned[lang]);
    }
    const o = say(atDocs('income-certificate'), 'what is this?');
    expect(keys(o)).toEqual(['help.what.docs', 'docs.ask']);
  });

  it("doesn't send someone adding a name to an Aadhaar the form never asks for", () => {
    const dob = skill('birth-cert-add-name').fields.find((f) => f.id === 'dob')!;
    for (const lang of ['en', 'gu', 'hi'] as Lang[]) expect(t(lang, dob.whereKey!), lang).not.toMatch(/Aadhaar|આધાર|आधार/);
  });

  it('says honestly what leaves the device', () => {
    for (const lang of ['en', 'gu', 'hi'] as Lang[]) {
      expect(t(lang, 'faq.official'), lang).not.toMatch(/sent anywhere|ક્યાંય મોકલાતું|कहीं नहीं भेजा/);
      expect(t(lang, 'faq.privacy'), lang).toMatch(/speech service|સ્પીચ સેવા|स्पीच सेवा/);
    }
    expect(t('en', 'faq.privacy')).toMatch(/hidden/);
  });
});

describe('"only two" at the papers question', () => {
  it('asks which one is missing, offline and whatever label the model gave', () => {
    for (const [lang, said] of [['gu', 'બે જ છે'], ['gu', 'મારી પાસે બે જ છે'], ['hi', 'दो ही हैं'], ['hi', 'बस दो हैं'], ['en', 'only two'], ['en', 'be j che'], ['en', 'do hi hai']] as [Lang, string][]) {
      const s = atDocs('birth-cert-name-correction', lang);
      expect(say(s, said).session.docMode, said).toBe('which');
      expect(step(s, { intent: 'yes', text: said, confidence: 0.9 }).session.docMode, `model: ${said}`).toBe('which');
      expect(step(s, { intent: 'yes', text: said, confidence: 0.9 }).session.step).toBe('DOCS');
    }
  });

  it('still takes "both" on a two-paper form, and a plain yes, as all', () => {
    expect(say(atDocs('birth-certificate-copy', 'gu'), 'બે જ છે').session.step).toBe('FIELDS');
    expect(say(atDocs('birth-cert-name-correction', 'gu'), 'હા, બધા છે').session.step).toBe('FIELDS');
  });
});
