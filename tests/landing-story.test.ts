import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import InHand from '../components/landing/scenes/InHand';
import { startStory } from '../components/landing/story';
import { FULL_MQ, nextStep, stepAt, type StoryStep } from '../lib/landing';

// GSAP failing to load (offline, blocked chunk) must leave the still story in place
const gsapLoads = vi.hoisted(() => ({ n: 0 }));
vi.mock('gsap', () => { gsapLoads.n++; throw new Error('x'); });

/** A stand-in for window.matchMedia whose answer the test can flip. */
function fakeMedia(matches: boolean) {
  const subs = new Set<() => void>();
  const mq = {
    matches,
    addEventListener: (_: string, f: () => void) => subs.add(f),
    removeEventListener: (_: string, f: () => void) => subs.delete(f),
  };
  vi.stubGlobal('window', { matchMedia: () => mq });
  return { mq, subs, flip() { mq.matches = true; [...subs].forEach((f) => f()); } };
}

const handAll = (step: StoryStep) =>
  renderToStaticMarkup(createElement(InHand, { lang: 'en', step, onStep: () => {} }));
// the interactive tablet only (without the no-JS fallback)
const hand = (step: StoryStep) => handAll(step).replace(/<noscript>.*<\/noscript>/s, '');
const buttons = (html: string) => Array.from(html.matchAll(/<button[^>]*>/g)).map((m) => m[0]);
// the tablet's Back / Next (after the six step buttons)
const nav = (html: string) => buttons(html).filter((b) => b.includes('lp-btn'));

describe('story steps', () => {
  it('nextStep moves one step and stops at the ends', () => {
    expect(nextStep('need', -1)).toBe('need');
    expect(nextStep('need', 1)).toBe('check');
    expect(nextStep('check', -1)).toBe('need');
    expect(nextStep('token', 1)).toBe('token');
  });

  it('stepAt splits the scene into six equal parts', () => {
    expect(stepAt(0)).toBe('need');
    expect(stepAt(0.17)).toBe('check');
    expect(stepAt(0.34)).toBe('papers');
    expect(stepAt(0.5)).toBe('question');
    expect(stepAt(0.7)).toBe('spell');
    expect(stepAt(0.99)).toBe('token');
    expect(stepAt(1)).toBe('token');
    expect(stepAt(-0.1)).toBe('need');
  });
});

describe('the tablet in her hands', () => {
  it('disables Back on the first step', () => {
    const b = nav(hand('need'));
    expect(b).toHaveLength(2);
    expect(b[0]).toContain('disabled');
    expect(b[1]).not.toContain('disabled');
  });

  it('disables Next on the last step and shows the token', () => {
    const html = hand('token');
    const b = nav(html);
    expect(b[0]).not.toContain('disabled');
    expect(b[1]).toContain('disabled');
    expect(html.replace(/<[^>]+>/g, '')).toContain('4821'); // one span per digit
  });

  it('marks the current step and dot, shows its result card, links to the app', () => {
    const html = hand('spell');
    expect(html).toContain('R-U-D-R-A');
    expect(html.match(/aria-current="step"/g)).toHaveLength(1);
    expect(html.match(/data-on="true"/g)).toHaveLength(1);
    const live = html.match(/<div class="lp-step-card" aria-live="polite">(.*?)<\/div><div class="lp-step-nav"/s)![1];
    expect(live).toContain('Spelled back: R-U-D-R-A');
    expect(html).toContain('href="/start?lang=en"');
  });

  it('shows no result card for a step without one', () => {
    expect(hand('check')).toMatch(/<div class="lp-step-card" aria-live="polite"><\/div>/);
  });

  it('tells the tablet which step a click in the list picks', () => {
    // the list is real buttons, one per step, before the tablet's Back / Next
    const b = buttons(hand('need'));
    expect(b).toHaveLength(6 + 2);
    expect(b.slice(0, 6).every((x) => x.includes('lp-how-step'))).toBe(true);
  });
});

describe('the no-JS fallback', () => {
  it('shows all six steps, each with its own screen, and hides the tablet', () => {
    const html = handAll('need');
    const list = html.match(/<ol class="lp-how-steps">(.*?)<\/ol>/s)![1];
    expect(list).toContain('R-U-D-R-A');
    expect(list.replace(/<[^>]+>/g, '')).toContain('4821');
    expect(list.match(/data-step="/g)).toHaveLength(6);
    // the tablet's Back / Next do nothing without JavaScript: they are hidden, and each step's screen is shown
    const style = html.match(/<noscript>(.*)<\/noscript>/s)![1];
    expect(style).toMatch(/<style>[^<]*\.lp-step\{display:none!important\}[^<]*<\/style>/);
    expect(style).toContain('.lp-how-shot{display:flex!important}');
  });
});

describe('the moving story', () => {
  it('runs only on wide screens with motion allowed', () => {
    expect(FULL_MQ).toBe('(min-width: 900px) and (prefers-reduced-motion: no-preference)');
  });

  it('does not download GSAP where the story would not run, and starts it when the query begins to match', async () => {
    const m = fakeMedia(false);
    gsapLoads.n = 0;
    const root = { dataset: {} } as unknown as HTMLElement;
    const story = await startStory(root, { onStep: () => {} });
    expect(gsapLoads.n).toBe(0);
    expect(root.dataset.mode).toBe('still');
    expect(story.toStep('need')).toBe(false);
    expect(m.subs.size).toBe(1);
    m.flip(); // now wide: GSAP is wanted (here its load fails, which leaves the still story)
    await new Promise((r) => setTimeout(r, 20));
    expect(gsapLoads.n).toBeGreaterThan(0);
    expect(m.subs.size).toBe(0);
    story.stop();
    vi.unstubAllGlobals();
  });

  it('stop() and abort remove the waiting listener', async () => {
    let m = fakeMedia(false);
    const root = { dataset: {} } as unknown as HTMLElement;
    (await startStory(root, { onStep: () => {} })).stop();
    expect(m.subs.size).toBe(0);
    m = fakeMedia(false);
    const off = new AbortController();
    await startStory(root, { onStep: () => {}, signal: off.signal });
    expect(m.subs.size).toBe(1);
    off.abort();
    expect(m.subs.size).toBe(0);
    vi.unstubAllGlobals();
  });

  it('stays still when GSAP cannot load', async () => {
    fakeMedia(true);
    const root = { dataset: {} } as unknown as HTMLElement;
    const story = await startStory(root, { onStep: () => {} });
    expect(typeof story.stop).toBe('function');
    expect(typeof story.refresh).toBe('function');
    expect(root.dataset.mode).toBe('still');
    story.refresh();
    story.stop();
    expect(root.dataset.mode).toBe('still');
    vi.unstubAllGlobals();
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
