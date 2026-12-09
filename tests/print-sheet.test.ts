import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PrintSheet from '../components/PrintSheet';
import { getSkill } from '../lib/skills';
import { newSession, pickAlt, step } from '../lib/engine';
import type { Interp, Lang, Session } from '../lib/types';

/** The printed sheet's papers checklist names what is brought in place of a paper, as the review card does. */

const YES: Interp = { intent: 'yes', text: 'yes' };
const NO: Interp = { intent: 'no', text: 'no' };
function atDocs(id: string, lang: Lang): Session {
  let s = step(newSession(lang), { intent: 'service', text: '', value: id }).session;
  s = step(s, YES).session;
  for (const g of getSkill(id)!.gates) s = step(s, g.pass ? YES : NO).session;
  return s;
}
const sheet = (s: Session) => renderToStaticMarkup(createElement(PrintSheet, { s, sk: getSkill(s.skillId)!, qr: '' }));
const items = (html: string) => Array.from(html.matchAll(/<li>(.*?)<\/li>/g)).map((m) => m[1]);

describe('print sheet checklist', () => {
  it('reads "Ration card (instead of address proof)" for a covered paper, in each language', () => {
    for (const [lang, want] of [['en', 'Ration card (instead of'], ['gu', 'રેશન કાર્ડ ('], ['hi', 'राशन कार्ड (']] as [Lang, string][]) {
      const s = step(pickAlt(atDocs('income-certificate', lang), 'address_proof', 'ration_card').session, YES).session;
      const li = items(sheet(s));
      expect(li, lang).toHaveLength(3);
      expect(li[1], lang).toContain('☑');
      expect(li[1], lang).toContain(want);
      expect(li[0], lang).not.toContain('(');
    }
  });

  it('lists a paper with nothing in its place by its own name', () => {
    const s = step(atDocs('income-certificate', 'en'), YES).session;
    const li = items(sheet(s));
    expect(li.every((x) => !x.includes('instead'))).toBe(true);
  });
});
