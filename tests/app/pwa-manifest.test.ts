import { existsSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import manifest from '@/app/manifest';
import { viewport } from '@/app/layout';
import { t } from '@/lib/i18n';

/** The web app manifest (app/manifest.ts): what browsers read to install the app, and the icons it points to. */
const m = manifest();
const file = (src: string) => new URL(`../../public${src}`, import.meta.url);
const token = (name: string) => readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8').match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i'))?.[1];

describe('manifest', () => {
  it('opens the app, keeps its identity and keeps every applicant page in its window', () => {
    expect(m.id).toBe('/');
    expect(m.start_url).toBe('/start');
    expect(m.scope).toBe('/');
    expect(m.start_url!.startsWith(m.scope!)).toBe(true);
    expect(m.display).toBe('standalone');
  });
  it('does not lock the screen to portrait (tablets at a service desk stand in landscape)', () => {
    expect(m.orientation).toBeUndefined();
  });
  it('has a name that fits under a home-screen icon', () => {
    expect(m.name).toBe('Form Mitra');
    expect(m.short_name!.length).toBeLessThanOrEqual(12);
    expect(m.description).toBeTruthy();
    expect(m.lang).toBe('en');
    expect(m.dir).toBe('ltr');
    expect(m.categories).toContain('government');
  });
  it('uses the palette: the page colour behind the splash, navy for the title bar', () => {
    expect(m.background_color).toBe(token('bg'));
    expect(m.theme_color).toBe(token('brand'));
    expect(viewport.themeColor).toBe(m.theme_color);
  });
  it('opens each language from a shortcut named in that language', () => {
    expect(m.shortcuts!.map((s) => s.url)).toEqual(['/start?lang=gu', '/start?lang=hi', '/start?lang=en']);
    expect(m.shortcuts!.map((s) => s.name)).toEqual([t('gu', 'pwa.shortcut'), t('hi', 'pwa.shortcut'), t('en', 'pwa.shortcut')]);
    for (const s of m.shortcuts!) {
      expect(s.url.startsWith(m.scope!)).toBe(true);
      for (const i of s.icons ?? []) expect(existsSync(file(i.src)), i.src).toBe(true);
    }
  });
});

describe('screenshots', () => {
  type Shot = { src: string; sizes?: string; type?: string; form_factor?: string; label?: string };
  const shots = (m.screenshots ?? []) as Shot[];
  it('has one for a phone (narrow, upright) and one for a laptop (wide), each the size it says', async () => {
    expect(shots.map((s) => s.form_factor).sort()).toEqual(['narrow', 'wide']);
    for (const s of shots) {
      const meta = await sharp(file(s.src).pathname).metadata();
      expect(`${meta.width}x${meta.height}`, s.src).toBe(s.sizes);
      expect(meta.format).toBe('webp');
      expect(s.type).toBe('image/webp');
      expect(s.label).toBeTruthy();
      const [w, h] = [meta.width!, meta.height!];
      expect(s.form_factor === 'wide' ? w > h : h > w, s.src).toBe(true);
      // what Chrome accepts: 320 to 3840 pixels a side, the long side at most 2.3 times the short one
      expect(Math.min(w, h)).toBeGreaterThanOrEqual(320);
      expect(Math.max(w, h)).toBeLessThanOrEqual(3840);
      expect(Math.max(w, h) / Math.min(w, h)).toBeLessThanOrEqual(2.3);
    }
  });
});

describe('icons', () => {
  it('has a 192 and a 512 icon and a maskable 512, each the size it says', async () => {
    const icons = m.icons!;
    expect(icons.some((i) => i.sizes === '192x192' && !i.purpose)).toBe(true);
    expect(icons.some((i) => i.sizes === '512x512' && !i.purpose)).toBe(true);
    expect(icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
    for (const i of icons) {
      const meta = await sharp(file(i.src).pathname).metadata();
      expect(`${meta.width}x${meta.height}`, i.src).toBe(i.sizes);
      expect(meta.format).toBe('png');
    }
  });
  it('has a 180px icon for iOS home screens', async () => {
    const meta = await sharp(file('/icons/apple-touch-icon.png').pathname).metadata();
    expect([meta.width, meta.height]).toEqual([180, 180]);
  });
  it('keeps the maskable icon\'s picture inside the safe zone (the middle circle, 80% across)', async () => {
    const icon = m.icons!.find((i) => i.purpose === 'maskable')!;
    const { data, info } = await sharp(file(icon.src).pathname).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width, height, channels } = info;
    const px = (x: number, y: number) => Array.from(data.subarray((y * width + x) * channels, (y * width + x) * channels + 3));
    const bg = px(0, 0);
    // the whole square is filled (no transparent corners for a launcher to show) ...
    for (const [x, y] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) expect(px(x, y)).toEqual(bg);
    // ... and everything that is not the background lies inside the circle
    const r = 0.4 * width;
    let outside = 0;
    let inside = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const differs = px(x, y).some((c, k) => Math.abs(c - bg[k]) > 24);
        if (!differs) continue;
        if (Math.hypot(x + 0.5 - width / 2, y + 0.5 - height / 2) > r) outside++;
        else inside++;
      }
    }
    expect(inside).toBeGreaterThan(1000); // there is a picture
    expect(outside).toBe(0);
  });
});
