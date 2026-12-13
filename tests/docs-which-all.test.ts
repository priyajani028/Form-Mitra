import { describe, expect, it } from 'vitest';
import { sessionAt } from '../scripts/doctor-routing';
import { prepareTurn, type TurnSource } from '../lib/turn';
import { step } from '../lib/engine';
import type { Lang } from '../lib/types';

/**
 * "Which of these papers do you not have?" (docMode 'which'): "all", "sab", "બધા" mean every needed paper is missing, never
 * "You have everything". A bare "yes" names no paper, so the question is asked again. "I have all of them" still means all
 * are there, and at "Do you have these papers?" every "all" means all are there, as before.
 */

const PAPERS = ['old_certificate', 'child_aadhaar', 'parent_id'];
const turn = (at: 'docs' | 'docs_which', lang: Lang, said: string, source: TurnSource = 'voice', skill?: string) => {
  const s = sessionAt(at, lang, skill);
  return step(s, prepareTurn(s, said, { source }).local);
};
const keys = (o: ReturnType<typeof step>) => o.say.map((x) => x.key);

describe('"all" at "which papers do you not have?"', () => {
  const ALL: [Lang, string][] = [
    ['en', 'all'], ['en', 'all of them'], ['en', 'all three'], ['en', 'everything'],
    ['hi', 'sab'], ['hi', 'सब'], ['hi', 'सभी'], ['hi', 'सब के सब'],
    ['gu', 'બધા'], ['gu', 'બધું'], ['gu', 'badha'], ['gu', 'બધાં'],
  ];
  for (const [lang, said] of ALL) {
    for (const source of ['voice', 'typed'] as const) {
      it(`[${lang}] "${said}" (${source}): every needed paper is missing`, () => {
        const o = turn('docs_which', lang, said, source);
        for (const id of PAPERS) expect(o.session.docs[id], id).toBe(false);
        expect(keys(o)).not.toContain('docs.all');
        // Several missing at once: the old certificate, which the number and the date are read from and nothing can replace,
        // stops the form there (paperStop in lib/engine). Its questions are never asked.
        expect(keys(o)).toContain('stop.no_form');
        expect(o.session.step).toBe('DOCS');
        expect(o.session.blocked).toBe(true);
      });
    }
  }
  it('with one needed paper, that paper is missing and what can be brought instead is offered', () => {
    const o = turn('docs_which', 'en', 'all', 'voice', 'property-tax-payment');
    expect(o.session.docs.property_tax_bill).toBe(false);
    expect(keys(o)).not.toContain('docs.all');
    expect(o.session.step).toBe('DOCS');
  });
  it('an optional paper is not marked missing by "all"', () => {
    const o = turn('docs_which', 'en', 'all', 'voice', 'birth-certificate-copy');
    expect(o.session.docs.aadhaar).toBe(false);
    expect(o.session.docs.old_copy).toBeUndefined();
  });
});

describe('a bare yes at "which papers do you not have?"', () => {
  for (const [lang, said] of [['en', 'yes'], ['hi', 'haan'], ['hi', 'हाँ'], ['gu', 'હા'], ['gu', 'ha']] as [Lang, string][]) {
    it(`[${lang}] "${said}" asks again and marks nothing`, () => {
      const o = turn('docs_which', lang, said);
      expect(o.session.docs).toEqual({});
      expect(o.session.step).toBe('DOCS');
      expect(o.session.docMode).toBe('which');
      expect(keys(o)).toEqual(['docs.which']);
    });
  }
});

describe('"I have all of them" still means every paper is there', () => {
  const HAVE: [Lang, string][] = [['en', 'I have all of them'], ['en', 'yes I have all the papers'], ['hi', 'सब है'], ['hi', 'sab hai'], ['gu', 'બધા છે'], ['gu', 'badha che']];
  for (const at of ['docs_which', 'docs'] as const) {
    for (const [lang, said] of HAVE) {
      it(`${at} [${lang}] "${said}"`, () => {
        const o = turn(at, lang, said);
        for (const id of PAPERS) expect(o.session.docs[id], id).toBe(true);
        expect(keys(o)).toContain('docs.all');
      });
    }
  }
  for (const [lang, said] of [['en', 'all'], ['en', 'yes'], ['hi', 'sab'], ['hi', 'हाँ'], ['gu', 'બધા'], ['gu', 'હા']] as [Lang, string][]) {
    it(`docs [${lang}] "${said}": all there, as before`, () => {
      const o = turn('docs', lang, said);
      for (const id of PAPERS) expect(o.session.docs[id], id).toBe(true);
      expect(keys(o)).toContain('docs.all');
    });
  }
});

describe('a yes after tiles were tapped at "which papers do you not have?"', () => {
  it('is "that\'s all": the tapped papers are missing and the rest are there, as before', () => {
    const s = sessionAt('docs_which', 'en');
    const tapped = { ...s, docs: { child_aadhaar: false } };
    const o = step(tapped, prepareTurn(tapped, 'yes', { source: 'tap' }).local);
    expect(o.session.docs).toEqual({ child_aadhaar: false, old_certificate: true, parent_id: true });
  });
  it('"all" after a tap keeps its old meaning: only the tapped paper is missing, the rest are there', () => {
    const s = sessionAt('docs_which', 'hi');
    const tapped = { ...s, docs: { child_aadhaar: false } };
    const o = step(tapped, prepareTurn(tapped, 'सब', { source: 'voice' }).local);
    expect(o.session.docs).toEqual({ child_aadhaar: false, old_certificate: true, parent_id: true });
  });
});

describe('closers ("that\'s all", "bas", "બસ આટલું") at "which papers do you not have?"', () => {
  const SHOP = 'shop-establishment-registration';
  const CLOSERS: [Lang, string][] = [
    ['en', "that's all"], ['en', 'that is all'], ['en', 'thats all'], ['en', 'all done'], ['en', 'That’s all.'], ['en', 'yes, that is all'],
    ['hi', 'bas'], ['hi', 'bas itna'], ['hi', 'itna hi'], ['hi', 'बस'], ['hi', 'बस इतना'], ['hi', 'हाँ बस'],
    ['gu', 'બસ'], ['gu', 'બસ આટલું'], ['gu', 'bas aatlu'], ['gu', 'હા બસ આટલું જ'],
    // A thank-you after the closer is still a closer.
    ['en', "that's all thanks"], ['en', "that's all, thank you"], ['en', 'all done thanks'], ['hi', 'बस, धन्यवाद'], ['hi', 'bas shukriya'], ['gu', 'બસ આટલું જ, આભાર'],
    ['en', "that's all thank you so much"], ['en', 'thank you, that is all'], ['en', 'ok that is all for now'],
  ];
  for (const [lang, said] of CLOSERS) {
    for (const source of ['voice', 'typed'] as const) {
      it(`[${lang}] "${said}" (${source}) after Aadhaar was tapped: only the Aadhaar is missing`, () => {
        const s = sessionAt('docs_which', lang, SHOP);
        const tapped = { ...s, docs: { aadhaar: false } };
        const o = step(tapped, prepareTurn(tapped, said, { source }).local);
        expect(o.session.docs).toEqual({ aadhaar: false, shop_pan: true, shop_place: true });
        expect(keys(o)).not.toContain('docs.which');
      });
      it(`[${lang}] "${said}" (${source}) with nothing tapped: asked again, nothing marked`, () => {
        const s = sessionAt('docs_which', lang, SHOP);
        const o = step(s, prepareTurn(s, said, { source }).local);
        expect(o.session.docs).toEqual({});
        expect(o.session.step).toBe('DOCS');
        expect(keys(o)).toEqual(['docs.which']);
      });
    }
  }
  it('a "not" keeps it from being a closer: "that is not all" is not "done"', async () => {
    const { saysDone } = await import('../lib/intents');
    for (const x of ['that is not all', "no that's all wrong", 'all done? no']) expect(saysDone(x), x).toBe(false);
    for (const x of ['thanks', 'ok thanks', 'all thanks', 'all']) expect(saysDone(x), x).toBe(false);
    // "That's all of them" names the papers: not a closer, so with nothing tapped it still means all missing.
    for (const x of ["that's all of them", 'that is all the papers', 'thats all three']) expect(saysDone(x), x).toBe(false);
  });
  it('"all" with nothing tapped still means all missing on this form', () => {
    const s = sessionAt('docs_which', 'en', SHOP);
    const o = step(s, prepareTurn(s, 'all', { source: 'typed' }).local);
    expect(o.session.docs).toEqual({ aadhaar: false, shop_pan: false, shop_place: false });
  });
});
