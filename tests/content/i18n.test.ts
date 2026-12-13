import { describe, expect, it } from 'vitest';
import gu from '@/i18n/gu.json';
import hi from '@/i18n/hi.json';
import en from '@/i18n/en.json';
import { SKILLS } from '@/lib/skills';
import { FAQ_IDS } from '@/lib/faq';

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
      s.fields.forEach((f) => [f.labelKey, f.askKey, f.whyKey, f.whatKey, f.whereKey ?? '', f.exampleKey ?? '', f.where?.askAltKey ?? '', `readback.${f.type}`, `invalid.${f.type}`].forEach((k) => refs.add(k)));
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

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import deskGu from '@/i18n/desk.gu.json';
import deskHi from '@/i18n/desk.hi.json';
import deskEn from '@/i18n/desk.en.json';

/** The counter desk's texts live in their own files, loaded only by the desk's text module (components/desk/text.ts). */
describe('desk translations', () => {
  const desk = { gu: deskGu, hi: deskHi, en: deskEn } as Record<string, Record<string, unknown>>;
  const DESK_DIR = join(__dirname, '..', '..', 'app', '[desk]');
  const DEMO_DIR = join(__dirname, '..', '..', 'app', 'desk-demo');
  const SHARED_DIR = join(__dirname, '..', '..', 'components', 'desk');
  const sources = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? sources(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [readFileSync(join(dir, e.name), 'utf8')] : [],
    );

  it('has the same keys, the same {placeholders} and no empty strings in Gujarati, Hindi and English', () => {
    expect(keysOf(desk.gu)).toEqual(keysOf(desk.en));
    expect(keysOf(desk.hi)).toEqual(keysOf(desk.en));
    for (const k of Object.keys(desk.en)) {
      expect(k.startsWith('desk.'), k).toBe(true);
      for (const lang of ['gu', 'hi', 'en']) {
        expect(desk[lang][k], `${lang}:${k}`).toBeTypeOf('string');
        expect((desk[lang][k] as string).trim().length, `${lang}:${k}`).toBeGreaterThan(0);
        expect(placeholders(desk[lang][k]), `${lang}:${k}`).toBe(placeholders(desk.en[k]));
      }
    }
  });

  it('keeps every desk text out of the applicant files, and no key in both', () => {
    for (const [lang, d] of Object.entries(dicts)) {
      expect(Object.keys(d).filter((k) => k.startsWith('desk.')), lang).toEqual([]);
      expect(Object.keys(desk[lang]).filter((k) => k in d), lang).toEqual([]);
    }
  });

  it('has every desk key the desk uses, and uses every desk key', () => {
    const text = [...sources(DESK_DIR), ...sources(DEMO_DIR), ...sources(SHARED_DIR)].join('\n');
    const expand: Record<string, string[]> = { id: ['aadhaar', 'parent_id'], f: ['new', 'all', 'done'], lang: ['gu', 'hi', 'en'], status: ['new', 'seen', 'done'] };
    const used = new Set<string>();
    for (const m of text.matchAll(/['`](desk\.[a-z_]+)(\$\{[\w.]+\})?['`]/g)) {
      if (!m[2]) used.add(m[1]);
      else {
        const v = m[2].slice(2, -1).split('.').pop()!;
        const values = expand[v === 'f' ? 'f' : v];
        expect(values, `${m[0]}: unknown template`).toBeDefined();
        for (const x of values) used.add(m[1] + x);
      }
    }
    expect(used.size).toBeGreaterThan(30);
    for (const k of used) expect(desk.en[k], `missing ${k}`).toBeTypeOf('string');
    for (const k of Object.keys(desk.en)) expect(used.has(k), `unused ${k}`).toBe(true);
  });

  it('is imported only under the desk route and by components/desk/text.ts', () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) {
          if (!['node_modules', '.next', '.git', 'tests', '[desk]'].includes(e.name)) walk(p);
        } else if (/\.(tsx?|mjs)$/.test(e.name) && /i18n\/desk\./.test(readFileSync(p, 'utf8'))) offenders.push(p);
      }
    };
    walk(join(__dirname, '..', '..'));
    expect(offenders.filter((p) => !p.endsWith('check-chunks.mjs') && p !== join(SHARED_DIR, 'text.ts'))).toEqual([]);
  });
});
