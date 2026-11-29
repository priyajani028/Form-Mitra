import { describe, expect, it } from 'vitest';
import phrases from './phrases.json';
import { localInterpret, type IntentCtx } from '../lib/intents';
import { nameForms, parseByType } from '../lib/parsers';
import { correctDate, correctName } from '../lib/corrections';
import { getSkill } from '../lib/skills';
import type { FieldType } from '../lib/types';

/**
 * The phrase set: what people might say in Gujarati, Hindi and English, and what the app should understand.
 * Every change to intents, parsers or the speller is judged against it, and it must pass at least 90%.
 * Run it with `npm run eval` to see each miss.
 */
interface Case {
  kind: 'intent' | 'field' | 'correction';
  lang: string;
  ctx?: IntentCtx;
  /** For intents: the form being filled in (a skill id), so "change the buyer's name" can be matched to its field and its papers named. */
  skill?: string;
  type?: FieldType;
  /** For corrections: the value read back before the person corrected it. */
  pending?: string;
  say: string;
  expect: { intent?: string; value?: string; lang?: string; field?: string; doc?: string; docs?: Record<string, boolean>; latin?: string; part?: number; unclear?: boolean };
}

/** A spoken correction at a read-back: the new English spelling or date, the word pointed at, or unclear. */
function runCorrection(c: Case): { ok: boolean; got: string } {
  let got: string;
  if (c.type === 'date') got = JSON.stringify({ value: correctDate(c.pending!, c.say) ?? '' });
  else {
    const r = correctName({ value: c.pending!, ...nameForms(c.pending!) }, c.say);
    got = JSON.stringify(r.kind === 'changed' ? { latin: r.name.latin } : r.kind === 'point' ? { part: r.spot.at } : { unclear: true });
  }
  const want = JSON.stringify(c.expect);
  return { ok: got === want, got: `${got} want ${want}` };
}

function run(c: Case): { ok: boolean; got: string } {
  if (c.kind === 'correction') return runCorrection(c);
  if (c.kind === 'intent') {
    const r = localInterpret(c.say, c.skill ? { ...c.ctx!, skill: getSkill(c.skill) } : c.ctx!);
    const got = JSON.stringify({ intent: r.intent, ...(c.expect.value !== undefined ? { value: r.value ?? '' } : {}), ...(c.expect.lang ? { lang: r.lang } : {}), ...(c.expect.field ? { field: r.field } : {}), ...(c.expect.doc ? { doc: r.doc } : {}), ...(c.expect.docs ? { docs: r.docs } : {}) });
    const want = JSON.stringify({ intent: c.expect.intent, ...(c.expect.value !== undefined ? { value: c.expect.value } : {}), ...(c.expect.lang ? { lang: c.expect.lang } : {}), ...(c.expect.field ? { field: c.expect.field } : {}), ...(c.expect.doc ? { doc: c.expect.doc } : {}), ...(c.expect.docs ? { docs: c.expect.docs } : {}) });
    return { ok: got === want, got: `${got} want ${want}` };
  }
  const r = parseByType(c.type!, c.say);
  const got = JSON.stringify({ value: r?.value ?? '', ...(c.expect.latin ? { latin: r?.latin } : {}) });
  const want = JSON.stringify({ value: c.expect.value ?? '', ...(c.expect.latin ? { latin: c.expect.latin } : {}) });
  return { ok: got === want, got: `${got} want ${want}` };
}

describe('phrase set', () => {
  const cases = phrases as unknown as Case[];
  const results = cases.map((c) => ({ c, ...run(c) }));
  const passed = results.filter((r) => r.ok).length;

  it(`understands at least 90% of ${cases.length} phrases`, () => {
    const misses = results.filter((r) => !r.ok).map((r) => `[${r.c.lang}] "${r.c.say}" -> ${r.got}`);
    console.info(`phrase set: ${passed}/${cases.length} understood${misses.length ? `\n  ${misses.join('\n  ')}` : ''}`);
    expect(passed / cases.length).toBeGreaterThanOrEqual(0.9);
  });

  for (const lang of ['gu', 'hi', 'en']) {
    it(`covers ${lang}`, () => {
      expect(cases.filter((c) => c.lang === lang).length).toBeGreaterThanOrEqual(8);
    });
  }
});
