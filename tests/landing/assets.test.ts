import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const manifest = JSON.parse(
  readFileSync(path.join(root, 'design/illustrations/landing-images.json'), 'utf8'),
) as {
  outputs: { name: string; width: number; smWidth: number; kind: 'backdrop' | 'cutout';
    screen?: number[];
    sourceScreen?: number[];
    diffWith?: string;
    trim?: { left: number; top: number; width: number; height: number };
  }[];
};
const file = (n: string) => path.join(root, 'public/landing', n);

describe('landing assets', () => {
  it('has every manifest output in two widths', () => {
    for (const o of manifest.outputs) {
      expect(existsSync(file(`${o.name}.webp`)), `${o.name}.webp`).toBe(true);
      expect(existsSync(file(`${o.name}-sm.webp`)), `${o.name}-sm.webp`).toBe(true);
    }
  });

  it('keeps within the size budget', () => {
    for (const o of manifest.outputs) {
      const big = statSync(file(`${o.name}.webp`)).size;
      const sm = statSync(file(`${o.name}-sm.webp`)).size;
      if (o.kind === 'backdrop') {
        // the wide hall is the pan canvas: 2400 px wide, so it gets a larger budget
        expect(big, o.name).toBeLessThanOrEqual(o.name === 'bg-hall-wide' ? 320_000 : 250_000);
        expect(sm, `${o.name}-sm`).toBeLessThanOrEqual(90_000);
      } else {
        expect(big, o.name).toBeLessThanOrEqual(120_000);
        expect(sm, `${o.name}-sm`).toBeLessThanOrEqual(120_000);
      }
    }
  });

  it('has the wide hall, cropped of its border, at 2400 and 1200 px', () => {
    const o = manifest.outputs.find((x) => x.name === 'bg-hall-wide') as (typeof manifest.outputs)[number] & { crop?: string };
    expect(o?.kind).toBe('backdrop');
    expect(o?.crop).toBe('border');
    expect(o?.width).toBe(2400);
    expect(o?.smWidth).toBe(1200);
  });

  it('records the tablet screen box, re-mapped to the trimmed output', () => {
    const t = manifest.outputs.find((o) => o.name === 'cut-hands-tablet');
    expect(t?.screen).toHaveLength(4);
    for (const v of t!.screen!) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    const [x0, y0, x1, y1] = t!.screen!;
    expect(x1).toBeGreaterThan(x0);
    expect(y1).toBeGreaterThan(y0);
    const trimmed = t!.trim && (t!.trim.left > 0 || t!.trim.top > 0 || t!.trim.width < 1 || t!.trim.height < 1);
    if (trimmed) expect(t!.screen).not.toEqual(t!.sourceScreen);
    else expect(t!.screen).toEqual(t!.sourceScreen);
  });

  it('records trim offsets for every cut-out that is trimmed', () => {
    for (const o of manifest.outputs.filter((x) => x.kind === 'cutout' && !x.diffWith)) {
      expect(o.trim, o.name).toBeDefined();
    }
  });
});
