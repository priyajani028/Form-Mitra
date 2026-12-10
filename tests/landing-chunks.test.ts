import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(join(__dirname, '..', 'scripts', 'check-chunks.mjs'), 'utf8');

describe('check-chunks keeps the build honest', () => {
  it('lets the demo desk carry the desk texts, next to the real desk', () => {
    expect(src).toContain("'/desk-demo/page'");
    expect(src).toContain("'/[desk]/page'");
  });

  it('keeps GSAP plugins on the landing page only', () => {
    expect(src).toContain('ScrollTrigger');
    expect(src).toContain('MotionPathPlugin');
    expect(src).toContain("'/page'");
  });
});
