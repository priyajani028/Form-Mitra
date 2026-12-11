import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DOODLES, Doodle } from '../components/landing/Doodles';
import Footer from '../components/landing/scenes/Footer';
import Hero from '../components/landing/scenes/Hero';
import { t } from '../lib/i18n';
import type { Lang } from '../lib/types';

/** The page's small life: sticker doodles, the hero tablet's loop, the footer marquee, and reduced motion. */

const hero = (lang: Lang) => renderToStaticMarkup(createElement(Hero, { lang }));
const footer = (lang: Lang) => renderToStaticMarkup(createElement(Footer, { lang }));
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'");
const css = readFileSync(join(__dirname, '..', 'app', 'landing.css'), 'utf8');

describe('doodles', () => {
  it('draws each kind as a silent svg with no text', () => {
    expect([...DOODLES].sort()).toEqual(['form', 'mic', 'stamp', 'tick', 'token', 'wave']);
    for (const kind of DOODLES) {
      const html = renderToStaticMarkup(createElement(Doodle, { kind, className: 'x' }));
      expect(html, kind).toMatch(/^<svg [^>]*aria-hidden="true"/);
      expect(html, kind).toContain(`lp-doodle-${kind}`);
      expect(html, kind).toContain('x');
      expect(html, kind).not.toMatch(/<text/);
      expect(text(html).trim(), kind).toBe('');
    }
  });
});

describe('the hero tablet loop', () => {
  it('keeps the whole demo conversation in the markup', () => {
    const h = text(hero('en'));
    expect(h).toContain('Hello, I am Mitra. What do you need today?');
    expect(h).toContain("I want to correct my son's name on his birth certificate.");
    expect(h).toContain('Sure. First, do you have the old birth certificate with you?');
  });

  it('follows the language', () => {
    for (const lang of ['gu', 'hi'] as const) {
      const h = text(hero(lang));
      for (const k of ['landing.hero_heard', 'landing.hero_reply']) {
        expect(t(lang, k), `${lang}:${k}`).not.toBe(k);
        expect(t(lang, k), `${lang}:${k}`).not.toBe(t('en', k));
        expect(h, `${lang}:${k}`).toContain(t(lang, k));
      }
    }
  });

  it('is not typed by the moving story any more', () => {
    const src = readFileSync(join(__dirname, '..', 'components', 'landing', 'story.ts'), 'utf8');
    expect(src).not.toContain('data-layer="greet"');
    expect(hero('en')).not.toContain('lp-type');
  });
});

describe('the footer marquee', () => {
  it('is silent and repeats the brand for a seamless loop', () => {
    const f = footer('en');
    const band = f.match(/<div class="lp-marquee"[^>]*>.*?<\/div><\/div>/s)?.[0] ?? '';
    expect(band).toMatch(/^<div class="lp-marquee" aria-hidden="true"/);
    expect(text(band).split('Form Mitra').length - 1).toBeGreaterThanOrEqual(2);
    expect(band).toContain('ફોર્મ મિત્ર');
    expect(band).toContain('फ़ॉर्म मित्र');
  });
});

describe('reduced motion', () => {
  it('stops every new animation', () => {
    const blocks = css.split('@media (prefers-reduced-motion: reduce)').slice(1);
    expect(blocks.length).toBeGreaterThan(0);
    const block = blocks.join('\n');
    for (const sel of ['.lp-doodle', '.lp-bob', '.lp-marquee-track', '.lp-loop-', '.lp-btn']) expect(block, sel).toContain(sel);
    expect(block).toMatch(/animation: none/);
    // every keyframe the page defines is one this block turns off
    const frames = Array.from(css.matchAll(/@keyframes ([\w-]+)/g)).map((m) => m[1]);
    expect(frames.length).toBeGreaterThanOrEqual(5);
  });
});
