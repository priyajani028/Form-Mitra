import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getSkill } from '../lib/skills';
import { demoEntries } from '../app/desk-demo/demoData';
import DemoSignIn, { canSignIn } from '../app/desk-demo/DemoSignIn';

const KEYS = ['banner', 'note', 'request', 'show', 'hide', 'user', 'password', 'signin', 'back'].map((k) => `desk.demo_${k}`);

describe('demo desk', () => {
  const entries = demoEntries(new Date('2026-12-11T10:00:00Z'));
  it('has four sample forms, newest first, starting with 4821', () => {
    expect(entries).toHaveLength(4);
    expect(entries[0].token).toBe('4821');
    expect(entries[0].skillId).toBe('birth-cert-name-correction');
    expect(entries[0].lang).toBe('gu');
    expect(entries[0].answers.correct_name).toEqual({ value: 'રુદ્ર મહેન્દ્રભાઈ પટેલ', latin: 'Rudra Mahendrabhai Patel' });
    expect(entries[0].papers.map((p) => p.status).sort()).toEqual(['alt', 'have', 'missing']);
    expect(entries.some((e) => e.skillId === 'income-certificate')).toBe(true);
    const times = entries.map((e) => e.createdAt);
    expect([...times].sort().reverse()).toEqual(times);
    expect(Date.parse(entries[0].expiresAt) - Date.parse('2026-12-11T10:00:00Z')).toBe(24 * 3600_000);
  });
  it('uses real forms and holds no ID or phone numbers', () => {
    for (const e of entries) {
      expect(getSkill(e.skillId)).toBeTruthy();
      for (const a of Object.values(e.answers)) expect(JSON.stringify(a)).not.toMatch(/\d{10}|\d{12}/);
    }
  });
  it('sign-in has a password field and a closed eye button', () => {
    const html = renderToStaticMarkup(createElement(DemoSignIn, { lang: 'en', onIn: () => {} }));
    expect(html).toContain('type="password"');
    expect(html).toContain('aria-pressed="false"');
  });
  it('lets any non-empty name and password in, and nothing else', () => {
    expect(canSignIn('anyone', 'whatever')).toBe(true);
    expect(canSignIn('  x ', 'p')).toBe(true);
    expect(canSignIn('', 'pw')).toBe(false);
    expect(canSignIn('   ', 'pw')).toBe(false);
    expect(canSignIn('name', '')).toBe(false);
  });
  it('the sources make no requests and set no cookies', () => {
    for (const f of readdirSync('app/desk-demo')) {
      const src = readFileSync(`app/desk-demo/${f}`, 'utf8');
      expect(src).not.toContain('fetch(');
      expect(src).not.toContain('document.cookie');
    }
  });
  it('has its texts in all three languages', () => {
    for (const l of ['en', 'gu', 'hi']) {
      const j = JSON.parse(readFileSync(`i18n/desk.${l}.json`, 'utf8'));
      for (const k of KEYS) expect(j[k], `${l} ${k}`).toBeTruthy();
    }
  });
});
