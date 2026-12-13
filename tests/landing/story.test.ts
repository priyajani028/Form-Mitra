import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import InHand, { HowStep } from '@/components/landing/scenes/InHand';
import { nextScrollState, startStory } from '@/components/landing/story';
import Landing from '@/components/landing/Landing';
import { FULL_MQ, activeStepAt, nextStep, stepAt, stepScrollY, type StoryStep } from '@/lib/landing';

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

describe('the story stage', () => {
  it('activeStepAt picks one of count equal parts, clamped', () => {
    expect(activeStepAt(0, 6)).toBe(0);
    expect(activeStepAt(0.99, 6)).toBe(5);
    expect(activeStepAt(1, 6)).toBe(5);
    expect(activeStepAt(-1, 6)).toBe(0);
    expect(activeStepAt(2, 6)).toBe(5);
    expect(activeStepAt(0.5, 6)).toBe(3);
    expect(activeStepAt(1 / 3, 3)).toBe(1);
  });

  it('stepScrollY lands in the middle of a step, after the zoom share, from the live start and end', () => {
    // start + (end - start) * (zoom + (1 - zoom) * (i + 0.5) / count) = 1000 + 6000 * (0.25 + 0.75 * 0.5 / 6)
    expect(stepScrollY(1000, 7000, 0.25, 0, 6)).toBe(2875);
    expect(stepScrollY(1000, 7000, 0.25, 5, 6)).toBe(1000 + 6000 * (0.25 + (0.75 * 5.5) / 6));
    // the middle of each step reads back as that step
    for (let i = 0; i < 6; i++) {
      const y = stepScrollY(500, 4100, 0.4, i, 6);
      expect(activeStepAt(((y - 500) / 3600 - 0.4) / 0.6, 6)).toBe(i);
    }
  });

  it('keeps problem, solution and how-it-works in order in the still markup, each with its heading', () => {
    const html = renderToStaticMarkup(createElement(Landing, { initialLang: 'en' }));
    const at = ['problem', 'solution', 'inhand'].map((id) => html.indexOf(`<section id="${id}"`));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    for (const id of ['problem', 'solution', 'inhand']) {
      const from = html.indexOf(`<section id="${id}"`);
      const head = html.slice(from, html.indexOf('</section>', from)).match(new RegExp(`<h2 id="${id}-title">([^<]+)</h2>`));
      expect(head?.[1].trim().length, id).toBeGreaterThan(0);
    }
    // one stage holds the three (the moving story pins it); still mode is plain flow
    const stage = html.indexOf('class="lp-stage"');
    expect(stage).toBeGreaterThan(0);
    expect(stage).toBeLessThan(at[0]);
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
    expect(html.match(/<li data-active="true"/g)).toHaveLength(1);
    expect(html.match(/data-on="true"/g)).toHaveLength(1);
    const live = html.match(/<div class="lp-step-card" aria-live="polite">(.*?)<\/div><div class="lp-step-nav"/s)![1];
    expect(live).toContain('Spelled back: R-U-D-R-A');
    expect(html).toContain('href="/start?lang=en"');
  });

  it('shows no result card for a step without one', () => {
    expect(hand('check')).toMatch(/<div class="lp-step-card" aria-live="polite"><\/div>/);
  });

  it('makes the steps buttons only where there is a tablet for them to drive', () => {
    // the still markup (no JavaScript, phones): plain text, so no button that does nothing; only Back / Next
    const b = buttons(hand('need'));
    expect(b).toHaveLength(2);
    expect(hand('need').match(/<div class="lp-how-step">/g)).toHaveLength(6);
    // beside the tablet: a real button, the current one marked
    const on = renderToStaticMarkup(createElement(HowStep, { lang: 'en', step: 'spell', current: true, tablet: true, onStep: () => {} }));
    expect(on).toMatch(/^<button type="button" class="lp-how-step" aria-current="step">/);
    const off = renderToStaticMarkup(createElement(HowStep, { lang: 'en', step: 'spell', current: false, tablet: true, onStep: () => {} }));
    expect(off).not.toContain('aria-current');
    const plain = renderToStaticMarkup(createElement(HowStep, { lang: 'en', step: 'spell', current: true, tablet: false, onStep: () => {} }));
    expect(plain).toMatch(/^<div class="lp-how-step">/);
    expect(plain).not.toContain('aria-current');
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
    const src = readFileSync(join(__dirname, '..', '..', 'components', 'landing', 'story.ts'), 'utf8');
    expect(src).not.toMatch(/sessionStorage|localStorage/);
    // visibility hides from screen readers and Tab: text and controls fade with opacity only
    const textOrControl = ["'.lp-caption'", '(li,', '(ui,', '(monitor,', '(screen,', '(card,', 'lp-desk-'];
    const bad = src.split('\n').filter((l) => l.includes('autoAlpha') && textOrControl.some((t) => l.includes(t)));
    expect(bad).toEqual([]);
    expect(src).not.toContain("visibility: 'hidden'");
  });
});

describe('nextScrollState', () => {
  it('leaves an entry that is not the router\'s alone', () => {
    expect(nextScrollState(null, 120)).toBeNull();
    expect(nextScrollState({ other: 1 }, 120)).toBeNull();
  });
  it('merges the position into the router\'s state and keeps its keys', () => {
    expect(nextScrollState({ __NA: true, tree: [1] }, 120)).toEqual({ __NA: true, tree: [1], lpY: 120 });
  });
});
