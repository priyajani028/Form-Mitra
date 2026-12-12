import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import CountUp from '../components/landing/CountUp';
import Hero from '../components/landing/scenes/Hero';
import Problem from '../components/landing/scenes/Problem';
import en from '../i18n/en.json';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import { LANDING_KEYS } from '../lib/landing';

const css = readFileSync(join(__dirname, '..', 'app', 'landing.css'), 'utf8');
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe('hero result cards', () => {
  it('renders the heard and ready cards beside the tablet', () => {
    const h = html(createElement(Hero, { lang: 'en' }));
    expect(h.match(/class="lp-result[ "]/g)?.length).toBe(2);
    expect(h).toContain('I want to correct my son&#x27;s name on his birth certificate.');
    expect(h).toContain('Birth certificate name correction: form ready.');
  });

  it('has both keys in every language and in the list', () => {
    for (const k of ['landing.hero_card_heard', 'landing.hero_card_ready']) {
      expect(LANDING_KEYS).toContain(k);
      for (const d of [en, gu, hi] as Record<string, unknown>[]) expect(typeof d[k], k).toBe('string');
    }
  });

  it('builds the card stagger into keyframes, not an infinite animation-delay', () => {
    expect(css).toMatch(/@keyframes lp-card-a/);
    expect(css).toMatch(/\.lp-hero-cards > div \{[^}]*animation: lp-card-a var\(--loop\)/);
    expect(css).not.toMatch(/\.lp-tab-loop \{[^}]*--loop:/);
    expect(css).toMatch(/\.lp-device-wrap \{[^}]*--loop: 12s/);
    expect(css).toMatch(/\.lp-loop-a \{[^}]*var\(--loop\)/);
    expect(css).toMatch(/@keyframes lp-card-b/);
    for (const m of css.matchAll(/\.lp-card-[ab][^{]*\{([^}]*)\}/g)) expect(m[1]).not.toMatch(/animation-delay/);
  });
});

describe('problem facts', () => {
  it('shows the final numbers in the server markup', () => {
    const p = html(createElement(Problem, { lang: 'en' }));
    expect(p).toContain('10,000');
    expect(p).toContain('12,000');
    expect(p).toContain('31%');
    expect(p).not.toMatch(/>0(%|<)/);
  });

  it('renders an ordered list of steps with the first active', () => {
    const p = html(createElement(Problem, { lang: 'en' }));
    expect(p).toContain('<ol class="lp-steps"');
    const items = p.match(/<li[^>]*data-active="(true|false)"/g) ?? [];
    expect(items).toHaveLength(3);
    expect(items[0]).toContain('data-active="true"');
    expect(items[1]).toContain('data-active="false"');
  });

  it('keeps every language readable with the same numbers', () => {
    for (const lang of ['gu', 'hi'] as const) {
      const p = html(createElement(Problem, { lang }));
      expect(p).toContain('10,000');
      expect(p).toContain('31%');
    }
  });
});

describe('CountUp', () => {
  it('renders the final formatted value on the server', () => {
    expect(html(createElement(CountUp, { to: 10000, lang: 'en' }))).toContain('>10,000<');
    expect(html(createElement(CountUp, { to: 31, suffix: '%', lang: 'gu' }))).toContain('>31%<');
  });

  it('exposes the final value to assistive tech and hides the moving digits', () => {
    const m = html(createElement(CountUp, { to: 31, suffix: '%', lang: 'en' }));
    expect(m).toContain('<span class="lp-count-final">31%</span>');
    expect(m).toContain('<span aria-hidden="true">31%</span>');
    expect(css).toMatch(/\.lp-count-final \{[^}]*clip-path/);
  });

  it('never dims steps under reduced motion', () => {
    expect(css).not.toMatch(/data-io="true"\] li\[data-active="false"\][^{]*\{[^}]*(opacity|filter)/);
  });

  it('uses tabular digits', () => {
    expect(css).toMatch(/\.lp-count \{[^}]*tabular-nums/);
  });
});
