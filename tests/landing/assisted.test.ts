import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Landing from '@/components/landing/Landing';
import Assisted from '@/components/landing/scenes/Assisted';
import { t, tl } from '@/lib/i18n';
import { SCENES } from '@/lib/landing';
import type { Lang } from '@/lib/types';

/** Assisted use: the railway clip and WION's report, after the story stage and before the proof. */

const scene = (lang: Lang) => renderToStaticMarkup(createElement(Assisted, { lang }));
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const WION = 'https://www.wionews.com/india-news/india-viral-video-shows-railway-employee-churning-out-4-tickets-in-10-seconds-495062';

describe('the assisted scene', () => {
  it('sits after the story stage, outside it, and before the proof', () => {
    expect(SCENES.indexOf('assisted')).toBe(SCENES.indexOf('counter') + 1);
    expect(SCENES.indexOf('proof')).toBe(SCENES.indexOf('assisted') + 1);
    const html = renderToStaticMarkup(createElement(Landing, { initialLang: 'en' }));
    const stage = html.slice(html.indexOf('class="lp-stage"'), html.indexOf('<section id="assisted"'));
    expect(stage).toMatch(/<\/section><\/div>$/);
    expect(html).toContain('<section id="assisted" class="lp-scene lp-assisted" aria-labelledby="assisted-title">');
    const story = readFileSync(join(__dirname, '..', '..', 'components', 'landing', 'story.ts'), 'utf8');
    expect(story).not.toContain('assisted');
  });

  it('plays its clip from our own origin: muted, looping, inline, as a poster first with a play button', () => {
    const html = scene('en');
    const video = html.match(/<video [^>]*>/)?.[0] ?? '';
    for (const a of ['muted=""', 'loop=""', 'playsinline=""', 'preload="none"', 'poster="/landing/media/railway-poster.webp"']) expect(video).toContain(a);
    expect(video).not.toContain('autoplay');
    expect(html).toContain('src="/landing/media/railway.webm" type="video/webm"');
    expect(html).toContain('src="/landing/media/railway.mp4" type="video/mp4"');
    expect(html).not.toMatch(/youtube\.com|youtu\.be|<iframe/i);
    expect(html).toMatch(/<button type="button" class="lp-clip-btn" aria-label="Play video">/);
    expect(html).not.toContain('data-playing');
    for (const f of ['railway.mp4', 'railway.webm', 'railway-poster.webp', 'wion-article.webp']) {
      expect(existsSync(join(__dirname, '..', '..', 'public', 'landing', 'media', f)), f).toBe(true);
    }
  });

  it('links the clipping to WION and keeps the credit and the honest reference line', () => {
    const html = scene('en');
    expect(html).toContain(`<a class="lp-cutting" href="${WION}">`);
    const words = text(html);
    expect(words).toContain('Video: Railwiki on YouTube · Report: WION, 6 July 2022');
    expect(words).toContain('A real-world reference from a railway station, not a Form Mitra deployment.');
  });

  it('says it all in the chosen language, with no chapter number', () => {
    for (const lang of ['gu', 'hi', 'en'] as const) {
      const words = text(scene(lang));
      for (const k of ['landing.assisted_title', 'landing.assisted_lead', 'landing.assisted_caption', 'landing.assisted_clip_link',
        'landing.assisted_insight_title', 'landing.assisted_fit', 'landing.assisted_credit', 'landing.assisted_reference']) {
        expect(t(lang, k), `${lang}:${k}`).not.toBe(k);
        if (lang !== 'en') expect(t(lang, k), `${lang}:${k}`).not.toBe(t('en', k));
        expect(words, `${lang}:${k}`).toContain(t(lang, k));
      }
      for (const p of tl(lang, 'landing.assisted_insight')) expect(words).toContain(p);
      expect(tl(lang, 'landing.assisted_insight')).toHaveLength(2);
      expect(words).not.toMatch(/Chapter|અધ્યાય|પ્રકરણ|अध्याय/);
    }
  });
});
