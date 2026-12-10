import { describe, expect, it } from 'vitest';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import en from '../i18n/en.json';
import { LANDING_KEYS } from '../lib/landing';

const dicts = { gu, hi, en } as unknown as Record<string, Record<string, unknown>>;

/** Gujarati ૦–૯ and Devanagari ०–९ to 0–9, then only the digits. */
const digits = (s: string) =>
  s
    .replace(/[૦-૯]/g, (c) => String(c.charCodeAt(0) - 0x0ae6))
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x0966))
    .replace(/\D/g, '');

describe('landing page text', () => {
  it('has every landing key in three languages', () => {
    expect(LANDING_KEYS.length).toBeGreaterThan(50);
    for (const k of LANDING_KEYS) {
      expect(k.startsWith('landing.'), k).toBe(true);
      const ref = dicts.en[k];
      expect(ref, `en:${k}`).toBeDefined();
      for (const [lang, d] of Object.entries(dicts)) {
        const v = d[k];
        if (Array.isArray(ref)) {
          expect(Array.isArray(v), `${lang}:${k}`).toBe(true);
          expect((v as unknown[]).length, `${lang}:${k}`).toBe(ref.length);
          for (const s of v as unknown[]) expect(typeof s === 'string' && s.trim().length > 0, `${lang}:${k}`).toBe(true);
        } else {
          expect(v, `${lang}:${k}`).toBeTypeOf('string');
        }
      }
    }
    // the lists the page lays out by count
    const counts: Record<string, number> = {
      'landing.hero_points': 3, 'landing.solution_points': 3, 'landing.counter_points': 4,
      'landing.proof_citizen': 3, 'landing.proof_centre': 4, 'landing.proof_privacy': 3,
    };
    for (const [k, n] of Object.entries(counts)) expect((dicts.en[k] as unknown[]).length, k).toBe(n);
    // and no landing key outside the list
    for (const k of Object.keys(dicts.en).filter((x) => x.startsWith('landing.'))) expect(LANDING_KEYS, k).toContain(k);
  });

  it('keeps the numbers the same in every language', () => {
    for (const k of ['landing.fact_visitors', 'landing.fact_digital']) {
      const want = digits(dicts.en[k] as string);
      expect(want.length, k).toBeGreaterThan(0);
      expect(digits(dicts.gu[k] as string), `gu:${k}`).toBe(want);
      expect(digits(dicts.hi[k] as string), `hi:${k}`).toBe(want);
    }
  });
});
