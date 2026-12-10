import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import InHand from '../components/landing/scenes/InHand';
import { startStory } from '../components/landing/story';
import { FULL_MQ, nextStep, stepAt, type StoryStep } from '../lib/landing';

// GSAP failing to load (offline, blocked chunk) must leave the still story in place
vi.mock('gsap', () => { throw new Error('x'); });

const handAll = (step: StoryStep) =>
  renderToStaticMarkup(createElement(InHand, { lang: 'en', step, onStep: () => {} }));
// the interactive tablet only (without the no-JS fallback)
const hand = (step: StoryStep) => handAll(step).replace(/<noscript>.*<\/noscript>/s, '');
const buttons = (html: string) => Array.from(html.matchAll(/<button[^>]*>/g)).map((m) => m[0]);

describe('story steps', () => {
  it('nextStep moves one step and stops at the ends', () => {
    expect(nextStep('need', -1)).toBe('need');
    expect(nextStep('need', 1)).toBe('papers');
    expect(nextStep('papers', -1)).toBe('need');
    expect(nextStep('token', 1)).toBe('token');
  });

  it('stepAt splits the scene into equal quarters', () => {
    expect(stepAt(0)).toBe('need');
    expect(stepAt(0.26)).toBe('papers');
    expect(stepAt(0.6)).toBe('spell');
    expect(stepAt(0.99)).toBe('token');
    expect(stepAt(1)).toBe('token');
    expect(stepAt(-0.1)).toBe('need');
  });
});

describe('the tablet in her hands', () => {
  it('disables Back on the first step', () => {
    const b = buttons(hand('need'));
    expect(b[0]).toContain('disabled');
    expect(b[1]).not.toContain('disabled');
  });

  it('disables Next on the last step and shows the token', () => {
    const html = hand('token');
    const b = buttons(html);
    expect(b[0]).not.toContain('disabled');
    expect(b[1]).toContain('disabled');
    expect(html.replace(/<[^>]+>/g, '')).toContain('4821'); // one span per digit
  });

  it('marks the current dot, shows one caption, links to the app', () => {
    const html = hand('spell');
    expect(html).toContain('R-U-D-R-A');
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html.match(/class="lp-caption"/g)).toHaveLength(1);
    expect(html).toContain('href="/start?lang=en"');
    expect(html).toContain('aria-live="polite"');
  });
});

describe('the no-JS fallback', () => {
  it('shows all four steps in the scene', () => {
    const text = handAll('need').match(/<noscript>(.*)<\/noscript>/s)![1];
    expect(text).toContain('R-U-D-R-A');
    expect(text.replace(/<[^>]+>/g, '')).toContain('4821');
    expect(text.match(/data-step="/g)).toHaveLength(4);
    expect(text.match(/class="lp-caption"/g)).toHaveLength(4);
  });
});

describe('the moving story', () => {
  it('runs only on wide screens with motion allowed', () => {
    expect(FULL_MQ).toBe('(min-width: 900px) and (prefers-reduced-motion: no-preference)');
  });

  it('stays still when GSAP cannot load', async () => {
    const root = { dataset: {} } as unknown as HTMLElement;
    const story = await startStory(root, { onStep: () => {} });
    expect(typeof story.stop).toBe('function');
    expect(typeof story.refresh).toBe('function');
    expect(root.dataset.mode).toBe('still');
    story.refresh();
    story.stop();
    expect(root.dataset.mode).toBe('still');
  });

  it('writes nothing to web storage and hides no text or control from assistive tech', () => {
    const src = readFileSync(join(__dirname, '..', 'components', 'landing', 'story.ts'), 'utf8');
    expect(src).not.toMatch(/sessionStorage|localStorage/);
    // visibility hides from screen readers and Tab: text and controls fade with opacity only
    const textOrControl = ["'.lp-caption'", '(li,', '(ui,', '(monitor,', '(screen,', '(card,', 'lp-desk-'];
    const bad = src.split('\n').filter((l) => l.includes('autoAlpha') && textOrControl.some((t) => l.includes(t)));
    expect(bad).toEqual([]);
    expect(src).not.toContain("visibility: 'hidden'");
  });
});
