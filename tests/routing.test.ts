import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CORPUS, routeCase, runRouting, sessionAt } from '../scripts/doctor-routing';
import { stepCode } from '../lib/turn';

/** `npm run doctor -- --routing`: every made-up utterance takes the path it is meant to, offline and with no key. */

describe('doctor --routing', () => {
  it('covers every step in three languages', () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(80);
    expect(new Set(CORPUS.map((c) => c.lang))).toEqual(new Set(['gu', 'hi', 'en']));
    const steps = new Set(CORPUS.map((c) => routeCase(c).step));
    for (const st of ['welcome', 'confirm', 'gate', 'blocked', 'docs', 'docs_which', 'docs_alt', 'regno', 'rb_regno', 'name', 'rb_name', 'which_part', 'date', 'rb_date', 'amount', 'text', 'digits', 'review']) expect(steps, st).toContain(st);
  });
  for (const c of CORPUS) {
    it(`${c.at} [${c.lang}] "${c.said}" -> ${c.expect}`, () => {
      const r = routeCase(c);
      expect(r.via).toBe(c.expect);
    });
  }
  it('prints the table and a summary by step, and reports no surprises', () => {
    const lines: string[] = [];
    expect(runRouting({ log: (l) => lines.push(l) })).toBe(0);
    const out = lines.join('\n');
    expect(out).toMatch(/fast \d+ \(\d+%\), llm \d+ \(\d+%\)/);
    expect(out).toContain('Every utterance took the expected path.');
  });
  it('reaches each step through the engine', () => {
    expect(stepCode(sessionAt('which:correct_name', 'en'))).toBe('which_part');
    expect(stepCode(sessionAt('blocked', 'gu'))).toBe('blocked');
    expect(stepCode(sessionAt('field:annual_income', 'hi', 'income-certificate'))).toBe('amount');
    expect(() => sessionAt('field:nope', 'en')).toThrow();
  });
  it('is reachable from npm run doctor, with no key', () => {
    const doctor = readFileSync(new URL('../scripts/check-keys.mjs', import.meta.url), 'utf8');
    expect(doctor).toContain("process.argv.includes('--routing')");
    expect(doctor).toContain('./doctor-routing.ts');
    // It runs before anything reads a key or calls a vendor.
    expect(doctor.indexOf("'--routing'")).toBeLessThan(doctor.indexOf('await checkSarvam()'));
  });
});
