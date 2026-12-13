import { describe, expect, it } from 'vitest';
import { detectScript, spellLetters, toLatin } from '../lib/speller';
import { formatDate, parseDate, parseName, parseRegNo } from '../lib/parsers';
import { localInterpret } from '../lib/intents';
import { checklist, expectsYesNo, missingFields, newSession, qrPayload, skillOf, step } from '../lib/engine';
import type { Session } from '../lib/types';

describe('speller', () => {
  it('spells Gujarati and Hindi names in Latin', () => {
    expect(toLatin('રુદ્ર')).toBe('RUDRA');
    expect(toLatin('रुद्र')).toBe('RUDRA');
    expect(toLatin('પ્રિયા')).toBe('PRIYA');
  });
  it('keeps Latin input and detects scripts', () => {
    expect(toLatin('rudra shah')).toBe('RUDRA SHAH');
    expect(detectScript('રુદ્ર')).toBe('gu');
    expect(detectScript('रुद्र')).toBe('hi');
    expect(detectScript('rudra')).toBe('latin');
  });
  it('spells the first word letter by letter', () => {
    expect(spellLetters('RUDRA SHAH')).toEqual(['R', 'U', 'D', 'R', 'A']);
  });
});

describe('parsers', () => {
  it('reads a registration number typed, spoken or keyed', () => {
    expect(parseRegNo('B/2019/04821')).toBe('B/2019/04821');
    expect(parseRegNo('B201904821')).toBe('B/2019/04821');
    expect(parseRegNo('૨૦૧૯૦૪૮૨૧')).toBe('B/2019/04821');
    expect(parseRegNo('2019 048')).toBeNull();
    expect(parseRegNo('B/1800/04821')).toBeNull();
  });
  it('reads dates and refuses impossible or future ones', () => {
    expect(parseDate('15 August 2019')).toBe('2019-08-15');
    expect(parseDate('31/02/2019')).toBeNull();
    expect(parseDate('01/01/2999')).toBeNull();
    expect(formatDate('2019-08-15', 'en')).toContain('2019');
  });
  it('strips filler words from a name', () => {
    expect(parseName('મારું નામ રુદ્ર છે')).toBe('રુદ્ર');
    expect(parseName('x')).toBeNull();
  });
});

describe('intents', () => {
  it('works fully offline', () => {
    const ctx = { step: 'DOCS' as const, expectYesNo: true, inField: false };
    expect(localInterpret('હા', ctx).intent).toBe('yes');
    expect(localInterpret('नहीं', ctx).intent).toBe('no');
    expect(localInterpret('Hindi', ctx).lang).toBe('hi');
  });
});

const say = (s: Session, text: string) =>
  step(s, localInterpret(text, { step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) }));

function toFields(): Session {
  let s = newSession('en');
  s = say(s, 'I want to fix the name on a birth certificate').session;
  for (const t of ['yes', 'yes', 'yes', 'no', 'yes']) s = say(s, t).session;
  return s;
}

describe('engine', () => {
  it('walks the whole conversation to print', () => {
    let s = toFields();
    expect(s.step).toBe('FIELDS');
    s = say(s, 'B 2019 04821').session;
    expect(s.pending).toBe('B/2019/04821');
    s = say(s, 'yes').session;
    s = say(s, 'rudra shah').session;
    expect(s.pendingLatin).toBe('RUDRA SHAH');
    expect(s.pendingLocal).toBe('રુદ્ર શાહ');
    s = say(s, 'yes').session;
    s = say(s, '15 August 2019').session;
    s = say(s, 'yes').session;
    expect(s.step).toBe('REVIEW');
    expect(missingFields(s)).toEqual([]);
    expect(say(s, 'yes').navigate).toBe('submit');
  });

  it('never puts private numbers in the QR payload', () => {
    let s = toFields();
    for (const t of ['B 2019 04821', 'yes', 'rudra shah', 'yes', '15 August 2019', 'yes']) s = say(s, t).session;
    const keys = Object.keys(JSON.parse(qrPayload(s))).sort();
    expect(keys).toEqual(['correct_name', 'dob', 'reg_no', 'sample', 'service']);
  });

  it('blocks when a gate fails and says so', () => {
    let s = newSession('en');
    s = say(s, 'birth certificate name change').session;
    s = say(s, 'yes').session;
    s = say(s, 'no').session;
    expect(s.blocked).toBe(true);
  });

  it('asks for the keypad or buttons after repeated bad input', () => {
    let s = toFields();
    s = say(s, 'banana').session;
    s = say(s, 'banana').session;
    expect(s.retries).toBe(2);
  });

  it('marks a missing document on the checklist', () => {
    let s = newSession('en');
    s = say(s, 'birth certificate name change').session;
    s = say(s, 'yes').session;
    s = say(s, 'yes').session;
    s = say(s, 'yes').session;
    s = say(s, 'no').session;
    // Your ID: no question reads from it, so with none of what may replace it, it goes on the checklist and the form goes on.
    s = say(s, "I don't have my ID").session;
    s = say(s, 'no').session;
    s = say(s, 'yes').session;
    expect(s.step).toBe('FIELDS');
    expect(checklist(s).filter((c) => !c.have).map((c) => c.id)).toEqual(['parent_id']);
  });

  it('lets the person switch language at any step', () => {
    let s = toFields();
    s = say(s, 'ગુજરાતી').session;
    expect(s.lang).toBe('gu');
  });
});
