import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Landing from '../components/landing/Landing';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import en from '../i18n/en.json';
import { LANDING_KEYS, STORY_STEPS, nextStep, stepAt } from '../lib/landing';

/** How it works: six steps drawn from README "The solution", each with its own screen on the tablet. */

const dicts = { gu, hi, en } as unknown as Record<string, Record<string, unknown>>;

describe('the six steps', () => {
  it('are the six app steps, in order', () => {
    expect(STORY_STEPS.length).toBe(6);
    expect([...STORY_STEPS]).toEqual(['need', 'check', 'papers', 'question', 'spell', 'token']);
  });

  it('map progress onto six equal parts', () => {
    expect(stepAt(0)).toBe('need');
    expect(stepAt(0.5)).toBe('question');
    expect(stepAt(1)).toBe('token');
    expect(nextStep('token', 1)).toBe('token');
  });

  it('have a title, a text and (three of them) a result card in all three languages', () => {
    const keys = STORY_STEPS.flatMap((s) => [`landing.how_${s}_title`, `landing.how_${s}_text`]);
    keys.push('landing.how_need_card', 'landing.how_spell_card', 'landing.how_token_card');
    expect(keys).toHaveLength(15);
    for (const k of keys) {
      expect(LANDING_KEYS, k).toContain(k);
      for (const [lang, d] of Object.entries(dicts)) {
        expect(d[k], `${lang}:${k}`).toBeTypeOf('string');
        expect((d[k] as string).trim().length, `${lang}:${k}`).toBeGreaterThan(0);
      }
    }
    expect(en['landing.how_need_card' as keyof typeof en]).toBe('Heard: correct a name on a birth certificate');
    expect(en['landing.how_spell_card' as keyof typeof en]).toBe('Spelled back: R-U-D-R-A');
    expect(en['landing.how_token_card' as keyof typeof en]).toBe('Token 4821');
  });
});

describe('the how-it-works scene', () => {
  const page = renderToStaticMarkup(createElement(Landing, { initialLang: 'en' }));
  const inhand = page.slice(page.indexOf('id="inhand"'), page.indexOf('id="counter"'));

  it('lists six steps, each with its own small screen (plain text until a tablet is there to drive)', () => {
    const list = inhand.match(/<ol class="lp-how-steps">(.*?)<\/ol>/s)![1];
    expect(list.match(/<li data-active=/g)).toHaveLength(6); // the steps (their screens have lists of their own)
    expect(list.match(/<div class="lp-how-step">/g)).toHaveLength(6);
    expect(list).not.toContain('<button');
    expect(list.match(/class="lp-tab lp-tab-/g)).toHaveLength(6);
    expect(list.match(/<li data-active="true"/g)).toHaveLength(1);
  });

  it('shows the read-back and the token, and six dots', () => {
    expect(inhand).toContain('R-U-D-R-A');
    expect(inhand.replace(/<[^>]+>/g, '')).toContain('4821');
    expect(inhand.match(/class="lp-dot"/g)).toHaveLength(6);
  });

  it('draws the check rules with ticks and the question on the paper picture', () => {
    expect(inhand).toContain('data-step="check"');
    expect(inhand.match(/class="lp-rule"/g)?.length).toBeGreaterThanOrEqual(2);
    const q = inhand.slice(inhand.indexOf('data-step="question"'));
    expect(q).toContain('/docs/birth_certificate.svg');
    expect(q).toContain('lp-tab-hl');
  });
});
