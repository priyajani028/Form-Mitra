import { describe, expect, it } from 'vitest';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import en from '../i18n/en.json';
import { SKILLS } from '../lib/skills';
import { FAQ_IDS } from '../lib/faq';

const dicts = { gu, hi, en } as unknown as Record<string, Record<string, unknown>>;
const keysOf = (d: Record<string, unknown>) => Object.keys(d).sort();
const placeholders = (v: unknown) => (typeof v === 'string' ? (v.match(/\{\w+\}/g) ?? []).sort().join(',') : '');

describe('translations', () => {
  it('has the same keys in Gujarati, Hindi and English', () => {
    expect(keysOf(dicts.gu)).toEqual(keysOf(dicts.en));
    expect(keysOf(dicts.hi)).toEqual(keysOf(dicts.en));
  });

  it('has no empty strings', () => {
    for (const [lang, d] of Object.entries(dicts)) {
      for (const [k, v] of Object.entries(d)) {
        if (typeof v === 'string') expect(v.trim().length, `${lang}:${k}`).toBeGreaterThan(0);
      }
    }
  });

  it('uses the same {placeholders} in every language', () => {
    for (const k of Object.keys(dicts.en)) {
      expect(placeholders(dicts.gu[k]), `gu:${k}`).toBe(placeholders(dicts.en[k]));
      expect(placeholders(dicts.hi[k]), `hi:${k}`).toBe(placeholders(dicts.en[k]));
    }
  });

  it('has 12 month names per language', () => {
    for (const d of Object.values(dicts)) expect((d.months as string[]).length).toBe(12);
  });

  it('has every text a skill refers to', () => {
    const refs = new Set<string>();
    for (const s of SKILLS) {
      refs.add(s.titleKey);
      refs.add(s.confirmKey);
      refs.add(s.print.titleKey);
      s.gates.forEach((g) => (refs.add(g.askKey), refs.add(g.failKey)));
      s.documents.forEach((d) => [d.labelKey, `doc.what.${d.id}`, `doc.why.${d.id}`, `doc.where.${d.id}`].forEach((k) => refs.add(k)));
      ['help.what.docs', 'help.why.docs', 'help.where.docs'].forEach((k) => refs.add(k));
      s.fields.forEach((f) => [f.labelKey, f.askKey, f.whyKey, f.whatKey, f.whereKey ?? '', f.exampleKey ?? '', `readback.${f.type}`, `invalid.${f.type}`].forEach((k) => refs.add(k)));
    }
    refs.delete('');
    for (const k of refs) for (const [lang, d] of Object.entries(dicts)) expect(d[k], `${lang}:${k}`).toBeTypeOf('string');
  });

  it('has a prepared answer for every question the app can recognise', () => {
    for (const id of FAQ_IDS) {
      const key = id === 'docs' || id === 'eligibility' ? `faq.${id}` : id === 'services' ? 'welcome.options' : `faq.${id}`;
      for (const [lang, d] of Object.entries(dicts)) expect(d[key], `${lang}:${key}`).toBeTypeOf('string');
    }
  });

  it('knows how to ask for every kind of paper and field', () => {
    for (const s of SKILLS) {
      expect(s.documents.length).toBeGreaterThan(0);
      for (const d of s.documents) expect(d.aliases.length, d.id).toBeGreaterThan(2);
    }
  });
});
