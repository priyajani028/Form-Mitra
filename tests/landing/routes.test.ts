import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { langFromSearch, parseLang } from '@/lib/i18n';
import { pickLang, startHref } from '@/lib/landing';
import manifest from '@/app/manifest';

const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

describe('landing language helpers', () => {
  it('parses only the three languages', () => {
    expect(parseLang('hi')).toBe('hi');
    expect(parseLang('xx')).toBeNull();
    expect(parseLang(null)).toBeNull();
  });
  it('reads lang from a query string', () => {
    expect(langFromSearch('?lang=gu')).toBe('gu');
    expect(langFromSearch('?lang=<script>')).toBeNull();
    expect(langFromSearch('')).toBeNull();
  });
  it('picks a language from saved choice, then browser, then English', () => {
    expect(pickLang('hi', ['en-US'])).toBe('hi');
    expect(pickLang('junk', ['gu-IN'])).toBe('gu');
    expect(pickLang(null, ['hi'])).toBe('hi');
    expect(pickLang(null, ['fr'])).toBe('en');
  });
  it('builds the start link', () => {
    expect(startHref('gu')).toBe('/start?lang=gu');
  });
});

describe('routes', () => {
  it('sends people back to the app, not the landing page', () => {
    for (const p of ['app/token/page.tsx', 'app/print/page.tsx']) {
      const s = src(p);
      expect(s).not.toContain("replace('/')");
      expect(s).toContain("replace('/start')");
    }
  });
  it('installs as the app', () => {
    expect(manifest().start_url).toBe('/start');
    expect(manifest().id).toBe('/'); // existing installs keep their identity
  });
});
