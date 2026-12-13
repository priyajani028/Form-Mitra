import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import Landing from '@/components/landing/Landing';
import { SCENES } from '@/lib/landing';
import gu from '@/i18n/gu.json';
import type { Lang } from '@/lib/types';

/** The landing page's server markup is the still story: every scene at its final, meaningful frame. */

const page = (initialLang: Lang) => renderToStaticMarkup(createElement(Landing, { initialLang }));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sources(p) : /\.(tsx?|css)$/.test(f) ? [p] : [];
  });
}

describe('landing page (still story)', () => {
  const en = page('en');

  it('is in still mode with one section per scene, in order', () => {
    expect(en).toContain('data-mode="still"');
    const ids = Array.from(en.matchAll(/<section id="([^"]+)"/g)).map((m) => m[1]);
    expect(ids).toEqual([...SCENES]);
  });

  it('marks the chosen language on the switch', () => {
    const pressed = Array.from(en.matchAll(/<button[^>]*aria-pressed="(true|false)"/g)).map((m) => m[1]);
    expect(pressed).toEqual(['false', 'false', 'true']);
  });

  it('names each language in full, in its own language, for assistive tech', () => {
    const labels = Array.from(en.matchAll(/<button[^>]*aria-label="([^"]+)"[^>]*aria-pressed/g)).map((m) => m[1]);
    expect(labels).toEqual(['ગુજરાતી', 'हिन्दी', 'English']);
  });

  it('opens both doors', () => {
    expect(en).toContain('href="/start?lang=en"');
    expect(en).toContain('href="/desk-demo"');
  });

  it('shows the token at the counter and starts the tablet at its first step', () => {
    expect(en).toContain('4821');
    expect(en).toContain('data-step="need"');
    const inhand = en.slice(en.indexOf('id="inhand"'), en.indexOf('id="counter"'));
    expect(inhand).toContain('R-U-D-R-A'); // with JavaScript off the scene still tells all six steps
    expect(inhand.replace(/<[^>]+>/g, '')).toContain('4821');
  });

  it('resolves every text it renders', () => {
    expect(en).not.toContain('landing.');
    // the app sentences the mock screens borrow resolve too
    expect(en).not.toMatch(/>(doc|paper|field|token|ui|service|svc|readback|request|docs)\.[a-z_.]+</);
  });

  it('follows the chosen language', () => {
    const g = page('gu');
    expect(g).toContain('href="/start?lang=gu"');
    expect(g).toContain((gu as Record<string, unknown>)['landing.hero_title'] as string);
  });

  it('marks one picture per scene frame and keeps the layers silent', () => {
    expect(en.match(/role="img"/g)?.length).toBe(5);
    // every picture is a silent layer of a frame, but the press clipping in the assisted scene, which names its report
    const imgs = en.match(/<img [^>]*>/g) ?? [];
    const clipping = imgs.filter((i) => i.includes('wion-article'));
    expect(clipping).toHaveLength(1);
    expect(clipping[0]).toMatch(/alt="Clipping of WION/);
    for (const img of imgs.filter((i) => !clipping.includes(i))) expect(img).toContain('alt=""');
  });

  it('ends with the links, the dummy-data note and the demo button', () => {
    const foot = en.slice(en.indexOf('id="footer"'));
    expect(foot).toContain('href="https://youtu.be/jXG3mmYQz1Q"');
    expect(foot).toContain('href="https://github.com/priyajani028/Form-Mitra/blob/main/docs/Form-Mitra-Pitch-Deck.pdf"');
    expect(foot).toContain('href="https://github.com/priyajani028/Form-Mitra"');
    expect(foot).toContain('href="/start?lang=en"');
    expect(foot).toContain('Demo with dummy data');
    const button = foot.match(/<button[^>]*class="lp-demo-round"[^>]*>/)?.[0] ?? '';
    expect(button).toContain('aria-label="Demo"');
    expect(button).toContain('aria-haspopup="dialog"');
    // The picker is a closed dialog until the button opens it; each story links to /start in demo mode.
    expect(foot).toMatch(/<dialog[^>]*class="lp-demo"(?![^>]*\bopen\b)/);
    // Every story, in each of the three languages.
    for (const id of ['birth', 'income', 'tax']) for (const l of ['gu', 'hi', 'en']) expect(foot).toContain(`href="/start?lang=${l}&amp;demo=${id}"`);
  });

  it('does not import the desk words', () => {
    const files = sources(join(__dirname, '../../components/landing'));
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/desk\.[a-z.]*json/);
      expect(src, f).not.toContain('app/[desk]');
      expect(src, f).not.toContain("'../[desk]");
    }
  });
});
