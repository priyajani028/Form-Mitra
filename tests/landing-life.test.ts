import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { existsSync, readdirSync } from 'node:fs';
import Footer from '../components/landing/scenes/Footer';
import Hero from '../components/landing/scenes/Hero';
import { t } from '../lib/i18n';
import type { Lang } from '../lib/types';

/** The page's small life: raised buttons, the hero tablet's loop, Mitra's bob, the footer marquee, and reduced motion. Nothing tilts; no doodles. */

const hero = (lang: Lang) => renderToStaticMarkup(createElement(Hero, { lang }));
const footer = (lang: Lang) => renderToStaticMarkup(createElement(Footer, { lang }));
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'");
const css = readFileSync(join(__dirname, '..', 'app', 'landing.css'), 'utf8');

describe('a calm, upright page', () => {
  it('tilts nothing: no rotate property anywhere in the landing styles', () => {
    // only art-matching transforms remain (the bullet diamond, the booth screen and the slip in his hand follow the art)
    expect(css).not.toMatch(/(^|[;{\s])rotate\s*:/m);
    expect(css).not.toContain('--tilt');
  });

  it('keeps calm pill buttons: no outline, lift on hover, settle on press', () => {
    expect(css).toMatch(/\.lp-btn, \.lp \.lp-flip-btn \{[^}]*border: 0[^}]*border-radius: 999px/);
    expect(css).toMatch(/\.lp-btn:hover[^{]*\{[^}]*translateY\(-2px\)/);
    expect(css).toMatch(/\.lp-btn:active[^{]*\{[^}]*translateY\(0\)/);
  });

  it('has no doodles left', () => {
    expect(existsSync(join(__dirname, '..', 'components', 'landing', 'Doodles.tsx'))).toBe(false);
    expect(css).not.toMatch(/lp-doodle|lp-dd-|lp-float|lp-pop/);
    const scenes = join(__dirname, '..', 'components', 'landing', 'scenes');
    for (const f of readdirSync(scenes)) expect(readFileSync(join(scenes, f), 'utf8'), f).not.toContain('Doodle');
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
    for (const sel of ['.lp-bob', '.lp-marquee-track', '.lp-loop-', '.lp-hero-cards', '.lp-btn', '.ink *', '.lp-enter']) expect(block, sel).toContain(sel);
    expect(block).toMatch(/animation: none/);
    // every keyframe the page defines belongs to a piece this block stops (the hero's ink scene: all of `.ink *`)
    const frames = Array.from(css.matchAll(/@keyframes ([\w-]+)/g)).map((m) => m[1]).sort();
    const lp = frames.filter((f) => !f.startsWith('ink-'));
    expect(lp).toEqual(['lp-bob', 'lp-card-a', 'lp-card-b', 'lp-enter', 'lp-loop-a', 'lp-loop-heard', 'lp-loop-reply', 'lp-loop-ring', 'lp-loop-word', 'lp-marquee']);
    expect(frames.filter((f) => f.startsWith('ink-'))).toEqual([
      'ink-beam', 'ink-beep', 'ink-bob', 'ink-draw', 'ink-fall', 'ink-flag', 'ink-flap', 'ink-flicker', 'ink-flock', 'ink-fly',
      'ink-hop', 'ink-idle', 'ink-in', 'ink-kite', 'ink-lift', 'ink-puff', 'ink-ride', 'ink-roll', 'ink-rustle', 'ink-sheet',
      'ink-shudder', 'ink-spin', 'ink-step', 'ink-sway', 'ink-walk-l', 'ink-walk-r', 'ink-wash',
    ]);
  });
});
