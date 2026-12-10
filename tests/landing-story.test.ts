import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import InHand from '../components/landing/scenes/InHand';
import { nextStep, stepAt, type StoryStep } from '../lib/landing';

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
