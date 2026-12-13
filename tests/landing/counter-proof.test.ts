import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import DeskWindow from '@/components/landing/DeskWindow';
import Landing from '@/components/landing/Landing';
import Counter from '@/components/landing/scenes/Counter';
import Proof from '@/components/landing/scenes/Proof';
import { SAMPLE_TOKEN } from '@/lib/landing';

/** Beats 5–6: the token flies to a browser-window mock-up of the counter desk; then the proof and its screens. */

describe('the desk window', () => {
  const html = renderToStaticMarkup(createElement(DeskWindow, { lang: 'en' }));

  it('shows the token typed into its search box and the 4821 row current', () => {
    expect(html).toMatch(/<input[^>]*value="4821"/);
    expect(html).toMatch(/<li[^>]*aria-current="true"[^>]*>(?:(?!<\/li>).)*4821/s);
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
  });

  it('has a window bar with three dots and the desk title, three waiting tokens and three papers', () => {
    expect(html).toContain('Counter desk');
    expect(html.match(/class="lp-dw-dot"/g)).toHaveLength(3);
    const text = html.replace(/<[^>]+>/g, ' ');
    for (const t of ['4821', '4817', '4809', 'Has it', 'Bringing another', 'Missing']) expect(text).toContain(t);
    expect(html.indexOf('4821')).toBeLessThan(html.indexOf('4817'));
    expect(html).toMatch(/<div class="lp-dw-btns" aria-hidden="true">/);
  });

  it('marks no row while the token is still being typed', () => {
    const part = renderToStaticMarkup(createElement(DeskWindow, { lang: 'en', typed: '48' }));
    expect(part).toMatch(/<input[^>]*value="48"/);
    expect(part).not.toContain('aria-current');
  });

  it('uses the landing words only, never the desk app', () => {
    const src = readFileSync(join(__dirname, '..', '..', 'components', 'landing', 'DeskWindow.tsx'), 'utf8');
    const imports = src.split('\n').filter((l) => /^import |from '/.test(l));
    expect(imports.length).toBeGreaterThan(0);
    for (const l of imports) expect(l).not.toMatch(/app\/\[desk\]|i18n\/desk\.|desk\.(en|gu|hi)\.json|lib\/counter/);
  });
});

describe('the counter', () => {
  const html = renderToStaticMarkup(createElement(Counter, { lang: 'en' }));

  it('floats the desk window over the art instead of pasting the desk on the drawn monitor', () => {
    expect(html).not.toContain('lp-monitor');
    expect(html).not.toContain('lp-desk-');
    expect(html).toContain('class="lp-dw"');
    expect(html).toContain('data-layer="desk"');
  });

  it('has the token card that flies, and one that rests in the clerk\'s hand', () => {
    expect(html).toContain('data-layer="fly"');
    expect(html).toContain('data-layer="card"');
  });
});

describe('the proof', () => {
  const html = renderToStaticMarkup(createElement(Proof, { lang: 'en' }));

  it('gives the services strip the top bar\'s #services, working services first', () => {
    expect(html).toMatch(/<div[^>]*id="services"/);
    const chips = html.slice(html.indexOf('id="services"'));
    expect(chips.indexOf('class="on"')).toBeLessThan(chips.indexOf('<li style'));
  });

  it('has three cards at full strength in the still markup', () => {
    expect(html.match(/class="lp-card"/g)).toHaveLength(3);
    expect(html).not.toContain('data-rise="wait"');
  });

  it('ends in a row of four screens: question, read-back, token and the desk', () => {
    const row = html.slice(html.indexOf('class="lp-screens'));
    expect(html).toMatch(/<div class="lp-screens[ "]/);
    expect(row.match(/<li class="lp-screen"/g)).toHaveLength(4);
    for (const s of ['question', 'spell', 'token']) expect(row).toContain(`data-step="${s}"`);
    expect(row).toContain('class="lp-dw"');
  });

  it('keeps the row a tab stop in the still markup, where a phone scrolls it sideways (it drops out once it fits)', () => {
    expect(html).toMatch(/<div class="lp-screens[^"]*"[^>]*role="region" tabindex="0"/);
  });
});

describe('the page', () => {
  it('keeps the counter on the story stage, straight after how it works', () => {
    const html = renderToStaticMarkup(createElement(Landing, { initialLang: 'en' }));
    const stage = html.indexOf('class="lp-stage"');
    const inhand = html.indexOf('<section id="inhand"');
    const counter = html.indexOf('<section id="counter"');
    const next = html.indexOf('<section id="assisted"');
    expect(stage).toBeLessThan(inhand);
    expect(inhand).toBeLessThan(counter);
    // the counter closes the stage: its section ends right where the stage does, and the next scene is outside it
    expect(html.slice(counter, next)).toMatch(/<\/section><\/div>$/);
    expect(html).toContain(SAMPLE_TOKEN);
  });

  it('has no desk on a monitor in the moving story', () => {
    const story = readFileSync(join(__dirname, '..', '..', 'components', 'landing', 'story.ts'), 'utf8');
    expect(story).not.toContain('counter-monitor');
    expect(story).not.toMatch(/function proof\(/);
  });
});
