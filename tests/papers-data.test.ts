import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import en from '../i18n/en.json';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import manifest from '../public/docs/index.json';
import { PAPER_KINDS, SKILLS, getSkill, paperKind } from '../lib/skills';
import { kbKey } from '../lib/kb';
import { papersHeard } from '../lib/heard';
import { altsOf, ownKind } from '../lib/papers';
import type { Lang } from '../lib/types';

/**
 * The paper kinds and what each form's paper may be replaced by. The table below is docs/papers-sources.md, written out:
 * when a source changes, change both. A paper missing from the table has nothing listed in its place. A kind a source lists
 * is left out where it does not show a value the form reads from that paper (the section "Not offered" there).
 */
const EXPECTED: Record<string, Record<string, string[]>> = {
  'birth-cert-name-correction': {
    child_aadhaar: ['school_leaving_certificate', 'passport'],
    parent_id: ['voter_id', 'driving_licence', 'passport', 'aadhaar_card'],
  },
  'birth-cert-add-name': { parent_id: ['voter_id', 'driving_licence', 'passport', 'aadhaar_card'] },
  'birth-certificate-copy': { aadhaar: ['voter_id', 'driving_licence', 'passport'] },
  'death-certificate-copy': { aadhaar: ['voter_id', 'driving_licence', 'passport'] },
  'income-certificate': {
    aadhaar: ['voter_id', 'pan_card', 'passport', 'driving_licence'],
    address_proof: ['ration_card', 'water_bill', 'bank_passbook'],
    income_proof: ['income_tax_return', 'employer_certificate', 'income_self_declaration'],
  },
  'marriage-registration': {
    marriage_ids: ['voter_id', 'driving_licence', 'passport'],
    marriage_age_proof: ['school_leaving_certificate', 'passport'],
    marriage_invitation: ['marriage_affidavit'],
  },
  'non-availability-certificate': { aadhaar: ['voter_id', 'driving_licence', 'passport'] },
  'property-name-transfer': {
    property_tax_bill: ['tax_receipt'],
    sale_deed: ['index_copy', 'city_survey_copy'],
    aadhaar: ['voter_id', 'driving_licence', 'passport'],
  },
  'property-tax-payment': { property_tax_bill: ['tax_receipt'] },
  'shop-establishment-registration': { aadhaar: ['voter_id', 'driving_licence', 'passport'], shop_place: ['property_tax_bill', 'sale_deed', 'electricity_bill'] },
  'water-drainage-connection': { property_tax_bill: ['tax_receipt'], sale_deed: ['index_copy', 'city_survey_copy'] },
  'welfare-schemes': { welfare_age_proof: ['school_leaving_certificate', 'voter_id'], welfare_passbook: ['post_office_passbook'] },
};

const NEW_KINDS = ['voter_id', 'passport', 'ration_card', 'water_bill', 'income_tax_return', 'employer_certificate', 'income_self_declaration', 'hospital_birth_record', 'index_copy', 'city_survey_copy', 'post_office_passbook', 'medical_age_certificate', 'marriage_affidavit'];
const OLD_KINDS = ['aadhaar_card', 'driving_licence', 'pan_card', 'school_leaving_certificate', 'tax_receipt', 'property_tax_bill', 'sale_deed', 'electricity_bill', 'bank_passbook'];

const DICT = { en, gu, hi } as unknown as Record<Lang, Record<string, string>>;
const LANGS: Lang[] = ['en', 'gu', 'hi'];
const text = (lang: Lang, key: string) => DICT[lang][key] ?? '';
/** "Nothing else is listed", said plainly, for a paper with no alternative. */
const SAYS_NONE: Record<Lang, RegExp> = {
  en: /nothing else is listed|no other paper is confirmed|nothing can be brought instead/i,
  gu: /બીજો કોઈ કાગળ (પાકો )?જણાવેલ નથી|તેના બદલે કંઈ લાવી શકાય નહીં/,
  hi: /कोई दूसरा कागज़ (पक्का )?नहीं बताया गया|इसकी जगह कुछ और नहीं लाया जा सकता/,
};
const norm = (s: string) => s.toLowerCase();

describe('paper kinds (skills/papers.json)', () => {
  it('has exactly the agreed kinds, each once, with the picture named like the kind', () => {
    const ids = PAPER_KINDS.map((k) => k.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual([...NEW_KINDS, ...OLD_KINDS].sort());
    for (const k of PAPER_KINDS) {
      expect(k.picture, k.id).toBe(k.id);
      expect(k.labelKey, k.id).toBe(`paper.${k.id}`);
      expect(k.whatKey, k.id).toBe(`paper.what.${k.id}`);
      expect(k.whereKey, k.id).toBe(`paper.where.${k.id}`);
    }
  });

  it('has a name, what it is and where to get it in all three languages, without fees, days or web addresses', () => {
    for (const k of PAPER_KINDS) {
      for (const lang of LANGS) {
        for (const key of [k.labelKey, k.whatKey, k.whereKey]) {
          const s = text(lang, key);
          expect(s, `${lang}:${key}`).not.toBe('');
          expect(s, `${lang}:${key}`).not.toMatch(/₹|https?:|www\.|\.gov|\.in\b/);
          if (key !== k.labelKey) expect(s, `${lang}:${key}`).not.toMatch(/[0-9०-९૦-૯]/);
        }
      }
      expect(text('en', k.whereKey), k.id).not.toMatch(/\b(fee|fees|rupees?|days?|weeks?|hours?)\b/i);
    }
  });

  it('is heard in Gujarati, in Devanagari and in Latin letters', () => {
    for (const k of PAPER_KINDS) {
      expect(k.aliases.some((a) => /[઀-૿]/.test(a)), `${k.id}: Gujarati`).toBe(true);
      expect(k.aliases.some((a) => /[ऀ-ॿ]/.test(a)), `${k.id}: Devanagari`).toBe(true);
      expect(k.aliases.some((a) => /^[a-z0-9 '().-]+$/.test(a)), `${k.id}: Latin`).toBe(true);
      for (const a of k.aliases) {
        expect(a, k.id).toBe(a.trim());
        expect(/[ऀ-ॿ]/.test(a) && /[઀-૿]/.test(a), `${k.id}:${a} mixes scripts`).toBe(false);
        if (/[a-z]/i.test(a)) expect(a, `${k.id}:${a} is lower case`).toBe(a.toLowerCase());
      }
    }
  });

  // Strict on purpose: the pictures are drawn on another branch, so this fails until that branch is merged.
  it('has a picture in public/docs for every kind', () => {
    const pics = manifest as Record<string, { file: string }>;
    for (const k of PAPER_KINDS) {
      expect(pics[k.picture], `picture "${k.picture}" is not in public/docs/index.json`).toBeDefined();
      if (pics[k.picture]) expect(existsSync(join(__dirname, '..', 'public', 'docs', pics[k.picture].file)), k.picture).toBe(true);
    }
  });
});

describe('what each form takes instead (docs/papers-sources.md)', () => {
  it('lists exactly the sourced alternatives, and nothing for every other paper', () => {
    for (const sk of SKILLS) {
      const want = EXPECTED[sk.id] ?? {};
      for (const d of sk.documents) expect(altsOf(d), `${sk.id}:${d.id}`).toEqual(want[d.id] ?? []);
      for (const id of Object.keys(want)) expect(sk.documents.some((d) => d.id === id), `${sk.id}:${id} is not a paper of the form`).toBe(true);
    }
    for (const id of Object.keys(EXPECTED)) expect(getSkill(id), id).not.toBeNull();
  });

  it('uses known kinds, never the paper itself, never twice, and nothing for optional papers', () => {
    for (const sk of SKILLS) {
      for (const d of sk.documents) {
        const alts = altsOf(d);
        expect(new Set(alts).size, `${sk.id}:${d.id}`).toBe(alts.length);
        for (const a of alts) {
          expect(paperKind(a), `${sk.id}:${d.id}: unknown kind "${a}"`).not.toBeNull();
          expect(a, `${sk.id}:${d.id} lists its own kind`).not.toBe(ownKind(d));
        }
        if (!d.required) expect(alts, `${sk.id}:${d.id} is optional`).toEqual([]);
      }
    }
  });

  it('says every alternative by name, in every language, in the answer to "what can I bring instead?"', () => {
    for (const sk of SKILLS) {
      for (const d of sk.documents.filter((x) => x.required)) {
        const key = kbKey(d, 'alt');
        for (const lang of LANGS) {
          const said = norm(text(lang, key));
          expect(said, `${sk.id}:${d.id}:${lang}:${key}`).not.toBe('');
          for (const a of altsOf(d)) expect(said, `${sk.id}:${d.id}:${lang}: "${text(lang, `paper.${a}`)}"`).toContain(norm(text(lang, `paper.${a}`)));
        }
      }
    }
  });

  it('says plainly that nothing else is listed when there is no alternative', () => {
    for (const sk of SKILLS) {
      for (const d of sk.documents.filter((x) => x.required && altsOf(x).length === 0)) {
        const key = kbKey(d, 'alt');
        for (const lang of LANGS) expect(text(lang, key), `${sk.id}:${d.id}:${lang}:${key}`).toMatch(SAYS_NONE[lang]);
      }
    }
  });

  it("never hears a paper in the name of a paper listed in its place, and never gives a paper an alternative's name (QA-17)", () => {
    for (const sk of SKILLS) {
      for (const d of sk.documents) {
        for (const id of d.alternatives ?? []) {
          for (const a of paperKind(id)!.aliases) {
            expect(papersHeard(sk, a).map((h) => h.doc.id), `${sk.id}:${d.id} is heard in "${a}" (${id})`).not.toContain(d.id);
            expect(d.aliases.map(norm), `${sk.id}:${d.id} has the words "${a}" of ${id}`).not.toContain(norm(a));
          }
        }
      }
    }
  });

  it('names no kind of paper the form does not take in its place', () => {
    for (const sk of SKILLS) {
      for (const d of sk.documents.filter((x) => x.required)) {
        const allowed = new Set([...altsOf(d), ownKind(d)]);
        const said = norm(text('en', kbKey(d, 'alt')));
        for (const k of PAPER_KINDS) {
          if (allowed.has(k.id)) continue;
          expect(said.includes(norm(text('en', k.labelKey))), `${sk.id}:${d.id} names "${text('en', k.labelKey)}"`).toBe(false);
        }
      }
    }
  });
});
