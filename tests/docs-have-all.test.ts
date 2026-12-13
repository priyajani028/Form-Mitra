import { describe, expect, it } from 'vitest';
import { sessionAt } from '../scripts/doctor-routing';
import { prepareTurn } from '../lib/turn';
import { step } from '../lib/engine';
import { saysHaveAll } from '../lib/intents';
import type { Interp, Lang } from '../lib/types';

/**
 * "Yes, I have all of them" at "Do you have these papers?" means every paper is there, even when the model labels it
 * "partial": it never leads to "Which of these papers do you not have?", and the same answer there does not ask it again.
 */

const PAPERS = ['old_certificate', 'child_aadhaar', 'parent_id'];
const keys = (o: ReturnType<typeof step>) => o.say.map((x) => x.key);
/** One turn at the papers step, with the label the model gave (or the rules' own when none). */
const turn = (at: 'docs' | 'docs_which', lang: Lang, said: string, intent?: Interp['intent']) => {
  const s = sessionAt(at, lang);
  const local = prepareTurn(s, said, { source: 'voice' }).local;
  return step(s, intent ? { ...local, intent } : local);
};

const HAVE_ALL: [Lang, string][] = [
  ['en', 'yes, I have all of them'],
  ['en', 'yes I have all the papers'],
  ['en', 'I have all of them'],
  ['en', 'yes, I have everything'],
  ['hi', 'haan, sab hai'],
  ['hi', 'हाँ, सब हैं'],
  ['hi', 'mere paas sab hai'],
  ['gu', 'હા, બધા છે'],
  ['gu', 'ha, badha che'],
  ['gu', 'મારી પાસે બધું છે'],
];

describe('"I have all of them" at the papers step', () => {
  for (const [lang, said] of HAVE_ALL) {
    for (const intent of ['partial', 'yes', 'unknown'] as const) {
      it(`[${lang}] "${said}" labelled ${intent}: every paper is there, and the details start`, () => {
        const o = turn('docs', lang, said, intent);
        for (const id of PAPERS) expect(o.session.docs[id], id).toBe(true);
        expect(keys(o)).not.toContain('docs.which');
        expect(o.session.step).toBe('FIELDS');
      });
    }
  }
  it('also after "Which of these papers do you not have?", labelled partial, so the question is not asked again', () => {
    const o = turn('docs_which', 'en', 'I have all of them', 'partial');
    for (const id of PAPERS) expect(o.session.docs[id], id).toBe(true);
    expect(o.session.step).toBe('FIELDS');
  });
});

describe('not "all of them"', () => {
  const NOT_ALL: [Lang, string][] = [
    ['en', 'I have only two of them'],
    ['en', 'I have all of them except the Aadhaar'],
    ['en', 'I have all but one'],
    ['en', "I don't have all of them"],
    ['en', 'I have none of them'],
    ['hi', 'sab nahi hai'],
    ['hi', 'आधार के अलावा सब है'],
    ['gu', 'બધા નથી'],
    ['gu', 'આધાર સિવાય બધા છે'],
  ];
  for (const [lang, said] of NOT_ALL) {
    it(`[${lang}] "${said}"`, () => expect(saysHaveAll(said, 3)).toBe(false));
  }
  it('"only two" labelled partial still asks which are missing', () => {
    const o = turn('docs', 'en', 'I have only two of them', 'partial');
    expect(o.session.docMode).toBe('which');
    expect(keys(o)).toEqual(['docs.which']);
  });
  it('"all right" is not "all"', () => expect(saysHaveAll('all right, I have it', 3)).toBe(false));
});
