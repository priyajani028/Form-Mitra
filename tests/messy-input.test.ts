import { describe, expect, it } from 'vitest';
import { asksInWords } from '../lib/asking';
import { parseAmount, parseDate, parseName } from '../lib/parsers';
import { READY_SKILLS, getSkill } from '../lib/skills';
import type { Lang } from '../lib/types';
import { at, decided, keys, offline, withModel } from './understanding-helpers';

/**
 * QA-15, messy input: "uh hmm the the" was read back as the name "UH HMM"; "R-U-D-R-A Patel" kept its dashes; "नहीं जी,
 * बिल्कुल नहीं" was no answer at all ("जी" counted as a yes); "all three are there" at the papers was a question ("are
 * there"); "15-8-19" was no date. Each is now read as said, or asked again where it cannot be.
 */

describe('QA-15: messy input', () => {
  it('a pause is not a name; letters spelled one by one make one word; initials stay', () => {
    for (const text of ['uh hmm the the', 'umm', 'hmm hmm', 'हम्म', 'अं', 'ઉમ્મ', '15-8-19', '- -']) expect(parseName(text), text).toBeNull();
    expect(parseName('R-U-D-R-A Patel')).toBe('RUDRA Patel');
    expect(parseName('R U D R A Patel')).toBe('RUDRA Patel');
    expect(parseName('Rudra P-A-T-E-L')).toBe('Rudra PATEL');
    expect(parseName('umm Rudra Patel')).toBe('Rudra Patel');
    expect(parseName('R K Patel')).toBe('R K Patel');
    expect(parseName('R. K. Patel')).toBe('R. K. Patel');
    expect(parseName('A A R A V')).toBe('AARAV');
  });

  it('at every name field: "R-U-D-R-A Patel" read back as RUDRA PATEL, "uh hmm the the" asked again, offline or with a model', () => {
    for (const sk of READY_SKILLS) {
      for (const f of sk.fields.filter((x) => x.type === 'person_name')) {
        for (const lang of ['en', 'hi', 'gu'] as Lang[]) {
          const s = at(sk.id, lang, `field:${f.id}`);
          const spelled = offline(s, 'R-U-D-R-A Patel');
          expect(spelled.session.pendingLatin, `${sk.id} ${f.id} ${lang}`).toBe('RUDRA PATEL');
          for (const o of [offline(s, 'uh hmm the the'), withModel(s, 'uh hmm the the', { intent: 'value', value: 'uh hmm' })]) {
            expect(o.session.awaiting, `${sk.id} ${f.id} ${lang}`).toBe('value');
            expect(o.session.pending, `${sk.id} ${f.id} ${lang}`).toBeNull();
          }
        }
      }
    }
  });

  it('"नहीं जी, बिल्कुल नहीं" is a no wherever a yes or no is asked; "जी" alone and "हाँ जी" stay a yes', () => {
    const sk = getSkill('birth-cert-name-correction')!;
    for (const g of sk.gates) {
      const s = at(sk.id, 'hi', `gate:${g.id}`);
      for (const text of ['नहीं जी, बिल्कुल नहीं', 'नहीं जी', 'जी नहीं']) {
        const o = offline(s, text);
        expect(o.label.intent, `${g.id} "${text}"`).toBe('no');
        // A rule that passes on yes fails (blocked); one that passes on no goes on.
        if (g.pass) expect(o.session.blocked, `${g.id} "${text}"`).toBe(true);
        else expect(!o.session.blocked && (o.session.gateIdx > s.gateIdx || o.session.step !== 'GATES'), `${g.id} "${text}"`).toBe(true);
      }
      for (const text of ['जी', 'हाँ जी']) expect(offline(s, text).label.intent, text).toBe('yes');
    }
    const r = at('income-certificate', 'gu', 'review');
    expect(offline(r, 'ના જી').label.intent).toBe('no');
    expect(offline(at('income-certificate', 'hi', 'readback:applicant_name'), 'नहीं जी, बिल्कुल नहीं').label.intent).toBe('no');
  });

  it('"all three are there" at the papers says every paper is there; "is there a fee?" still asks', () => {
    expect(asksInWords('all three are there')).toBe(false);
    expect(asksInWords('is there a fee?')).toBe(true);
    expect(asksInWords('ok, are there other papers')).toBe(true);
    const s = at('income-certificate', 'en', 'docs');
    for (const text of ['all three are there', 'all 3 are there']) {
      const o = offline(s, text);
      expect(Object.values(o.session.docs).every(Boolean), text).toBe(true);
      expect(Object.keys(o.session.docs).length, text).toBe(getSkill('income-certificate')!.documents.length);
    }
    const q = offline(s, 'is there a fee?');
    expect(keys(q)[0]).toBe('faq.fees');
    expect(decided(q.session)).toEqual(decided(s));
  });

  it('a year in two digits: 19 is 2019, unless that is still to come; the last number only', () => {
    expect(parseDate('15-8-19')).toBe('2019-08-15');
    expect(parseDate('15/08/19')).toBe('2019-08-15');
    expect(parseDate('15 aug 19')).toBe('2019-08-15');
    expect(parseDate('Aug 15 19')).toBe('2019-08-15');
    expect(parseDate('1-2-03')).toBe('2003-02-01');
    // Still to come in 20xx: 19xx.
    const next = (new Date().getUTCFullYear() + 1) % 100;
    expect(parseDate(`15-8-${String(next).padStart(2, '0')}`)).toBe(`19${String(next).padStart(2, '0')}-08-15`);
    for (const text of ['15 8 19 20', '15-8', '19 15 aug', '15-8-019']) expect(parseDate(text), text).toBeNull();
    // A date said at an amount question is no amount.
    for (const text of ['15/08/19', '15-12-26', 'Aug 15 19']) expect(parseAmount(text), text).toBeNull();
    const s = at('birth-cert-name-correction', 'hi', 'field:dob');
    const o = offline(s, '15-8-19');
    expect(o.session.pending).toBe('2019-08-15');
  });
});
