import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = readFileSync(join(__dirname, '..', '..', 'scripts', 'check-chunks.mjs'), 'utf8');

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

  it('finds the GSAP chunk itself, so the check cannot pass by looking nowhere', () => {
    // the landing page loads GSAP by dynamic import: an async chunk no manifest lists, so every chunk on disk is read
    expect(src).toContain("join(next, 'static', 'chunks')");
    expect(src).toContain("no built chunk carries GSAP's ScrollTrigger code");
    // GSAP's own code, not the bare name: the landing page's chunk names the ScrollTrigger property as well
    expect(src).toContain("'Please gsap.registerPlugin(ScrollTrigger)'");
    expect(src).toMatch(/\.includes\(GSAP_NEEDLE\)/);
    // and no route but the landing page may list one of those chunks among its files
    expect(src).toMatch(/gsapChunks\.has\(file\)/);
  });
});
