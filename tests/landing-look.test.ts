import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ResultCard from '../components/landing/ResultCard';
import TopBar from '../components/landing/TopBar';
import en from '../i18n/en.json';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import { LANDING_KEYS, NAV_SECTIONS } from '../lib/landing';

/** The calm look: layered soft shadows, pill buttons, white result cards, section links with a progress line. */

const css = readFileSync(join(__dirname, '..', 'app', 'landing.css'), 'utf8');

describe('calm buttons', () => {
  const rule = (sel: string) => css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.]/g, '\\.')} \\{([^}]*)\\}`))?.[1] ?? '';

  it('gives the primary button the layered shadow and no border', () => {
    const r = rule('.lp-btn-1');
    expect(r).toContain('inset 0 1px 0 rgba(255, 255, 255, .18), 0 1px 2px rgba(31, 27, 22, .3), 0 4px 8px rgba(31, 27, 22, .16), 0 12px 24px rgba(31, 27, 22, .14)');
    expect(css).toMatch(/\.lp-btn, [^{]*\{[^}]*border-radius: 999px/);
    expect(css).not.toMatch(/border:\s*[1-9]\d*px[^;]*var\(--lp-ink\)/);
    for (const m of css.matchAll(/\.lp-btn[^{]*\{([^}]*)\}/g)) expect(m[1]).not.toMatch(/(^|[;\s])border:\s*[1-9]/);
  });

  it('keeps no tilt and no hard offset shadow', () => {
    expect(css).not.toMatch(/(^|[;{\s])rotate\s*:/m);
    expect(css).not.toMatch(/\b4px 4px 0\b/);
    expect(css).not.toMatch(/\b5px 5px 0\b/);
  });

  it('has a calm cream panel', () => {
    expect(css).toMatch(/\.lp-panel \{[^}]*border-radius: 18px/);
    expect(css).toMatch(/\.lp-panel \{[^}]*1px solid/);
  });
});

describe('ResultCard', () => {
  it('renders a white card with an aria-hidden icon and the text', () => {
    for (const icon of ['heard', 'ready', 'check', 'token'] as const) {
      const html = renderToStaticMarkup(createElement(ResultCard, { icon, text: 'Form ready.' }));
      expect(html).toContain('class="lp-result');
      expect(html).toMatch(/<svg[^>]*aria-hidden="true"/);
      expect(html).toContain('Form ready.');
    }
    expect(renderToStaticMarkup(createElement(ResultCard, { icon: 'check', text: 'x', tone: 'good' }))).toContain('lp-result-good');
  });
});

describe('top bar', () => {
  const html = renderToStaticMarkup(createElement(TopBar, { lang: 'en', onLang: () => {}, solid: false, current: 'proof' }));
  it('links the three sections and carries the progress line', () => {
    for (const h of ['#inhand', '#proof', '#services']) expect(html).toContain(`href="${h}"`);
    expect(html).toMatch(/class="lp-progress"[^>]*aria-hidden="true"|aria-hidden="true"[^>]*class="lp-progress"/);
    expect(html).toContain('aria-current="true"');
  });
  it('has the nav keys in all three languages', () => {
    expect(NAV_SECTIONS).toEqual(['how', 'proof', 'services']);
    for (const k of ['landing.nav_how', 'landing.nav_privacy', 'landing.nav_services']) {
      expect(LANDING_KEYS).toContain(k);
      for (const d of [en, gu, hi]) expect(typeof (d as Record<string, unknown>)[k]).toBe('string');
    }
  });
});
