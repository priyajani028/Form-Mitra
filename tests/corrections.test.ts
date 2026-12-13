import { describe, expect, it, vi } from 'vitest';
import { correctDate, correctName, spellWord, type NameCorrection, type CorrectOpts } from '../lib/corrections';
import { nameForms } from '../lib/parsers';

const name = (v: string) => ({ value: v, ...nameForms(v) });
const fix = (v: string, text: string, opts?: CorrectOpts): NameCorrection => correctName(name(v), text, opts);
/** What a correction did, in one line: the new English spelling, "point <word index>" or "unclear". */
const got = (v: string, text: string, opts?: CorrectOpts): string => {
  const r = fix(v, text, opts);
  return r.kind === 'changed' ? r.name.latin : r.kind === 'point' ? `point ${r.spot.at}` : 'unclear';
};
const RMP = 'Rudra Mahendrabhai Patel';

describe('corrections: letter counts', () => {
  it('fixes "with two As" and its many ways of saying it, in every language', () => {
    for (const say of ['No, Rudra with two As', 'no Rudra with two a', "Rudra with 2 A's", 'no, double A in Rudra', 'Rudra with an extra A', 'one more A at the end', 'nahi, Rudra mein do A', 'No, two As']) {
      expect(got(RMP, say), say).toBe('RUDRAA MAHENDRABHAI PATEL');
    }
    expect(got('રુદ્ર મહેન્દ્રભાઈ પટેલ', 'ના, રુદ્રમાં બે A')).toBe('RUDRAA MAHENDRABHAI PATEL');
    expect(got('રુદ્ર મહેન્દ્રભાઈ પટેલ', 'ના, રુદ્ર માં બે એ')).toBe('RUDRAA MAHENDRABHAI PATEL');
    expect(got('रुद्र महेंद्रभाई पटेल', 'नहीं, रुद्र में दो ए')).toBe('RUDRAA MAHENDRABHAI PATEL');
    expect(got('रुद्र महेंद्रभाई पटेल', 'नहीं, रुद्र में दो A')).toBe('RUDRAA MAHENDRABHAI PATEL');
  });

  it('keeps the Gujarati spelling and the spoken script in step with the English one', () => {
    const gu = fix('રુદ્ર મહેન્દ્રભાઈ પટેલ', 'ના, રુદ્રમાં બે A');
    expect(gu).toMatchObject({ kind: 'changed', name: { value: 'રુદ્રા મહેન્દ્રભાઈ પટેલ', local: 'રુદ્રા મહેન્દ્રભાઈ પટેલ' } });
    const hi = fix('रुद्र महेंद्रभाई पटेल', 'नहीं, रुद्र में दो ए');
    expect(hi).toMatchObject({ kind: 'changed', name: { value: 'रुद्रा महेंद्रभाई पटेल', local: 'રુદ્રા મહેન્દ્રભાઈ પટેલ' } });
    const en = fix(RMP, 'No, Rudra with two As');
    expect(en).toMatchObject({ kind: 'changed', name: { value: 'Rudraa Mahendrabhai Patel' }, changed: [{ latin: 'RUDRAA', local: 'રુદ્રા' }] });
    // The words that did not change keep their spelling exactly.
    if (en.kind === 'changed') expect(en.name.local.split(' ').slice(1)).toEqual(nameForms(RMP).local.split(' ').slice(1));
  });

  it('takes a letter away: "one T not two", in either word order', () => {
    expect(got('Aarav Pattel', 'No, one T not two')).toBe('AARAV PATEL');
    expect(got('Aarav Pattel', 'not two Ts, one T')).toBe('AARAV PATEL');
    expect(got('Aarav Pattel', 'दो T नहीं, एक T')).toBe('AARAV PATEL');
    expect(got('Aarav Pattel', 'single T in Patel')).toBe('AARAV PATEL');
    expect(got('Rudhra Patel', 'remove the H')).toBe('RUDRA PATEL');
    expect(got('Rudhra Patel', 'H hatao')).toBe('RUDRA PATEL');
    expect(got('Rudhra Patel', 'H के बिना')).toBe('RUDRA PATEL');
  });

  it('lengthens the right run of letters, and says unclear when nothing would change', () => {
    expect(got('Arav Patel', 'Arav with two As')).toBe('AARAV PATEL');
    expect(got('Aarav Patel', 'Patel with two Ts')).toBe('AARAV PATTEL');
    expect(got('Aarav Patel', 'Aarav with two As')).toBe('unclear');
    expect(got(RMP, 'Rudra with two Zs')).toBe('unclear');
  });
});

describe('corrections: one word, a named part, a whole name', () => {
  it('replaces the one word a single word is closest to', () => {
    expect(got(RMP, 'No, Rudraa')).toBe('RUDRAA MAHENDRABHAI PATEL');
    expect(got(RMP, 'no, Patil')).toBe('RUDRA MAHENDRABHAI PATIL');
    expect(got(RMP, 'No, R-U-D-R-A-A')).toBe('RUDRAA MAHENDRABHAI PATEL');
    expect(got(RMP, 'no R U D R A A')).toBe('RUDRAA MAHENDRABHAI PATEL');
    expect(got(RMP, 'ના, આર યુ ડી આર એ એ')).toBe('RUDRAA MAHENDRABHAI PATEL');
  });

  it('hears a long vowel said in Gujarati even though the speller writes both as RUDRA', () => {
    expect(fix('રુદ્ર મહેન્દ્રભાઈ પટેલ', 'ના, રુદ્રા')).toMatchObject({ kind: 'changed', name: { latin: 'RUDRAA MAHENDRABHAI PATEL', value: 'રુદ્રા મહેન્દ્રભાઈ પટેલ' } });
  });

  it('points at a word said as it is, and is unclear about a word that is in no part of the name', () => {
    expect(got(RMP, 'no, Rudra')).toBe('point 0');
    expect(got(RMP, 'No, Shah')).toBe('unclear');
    expect(got(RMP, 'no no')).toBe('unclear');
  });

  it('changes the part the person names, in every language', () => {
    for (const say of ['surname is Shah', 'No, the last name should be Shah, not Patel', 'Rudra is fine but the surname is Shah', 'Shah is the surname', 'surname Shah not Patel']) {
      expect(got(RMP, say), say).toBe('RUDRA MAHENDRABHAI SHAH');
    }
    expect(got(RMP, 'first name is Rudraa')).toBe('RUDRAA MAHENDRABHAI PATEL');
    expect(got(RMP, "father's name is Mahesh")).toBe('RUDRA MAHESH PATEL');
    expect(got('રુદ્ર મહેન્દ્રભાઈ પટેલ', 'અટક શાહ છે')).toBe('RUDRA MAHENDRABHAI SHAH');
    expect(fix('રુદ્ર મહેન્દ્રભાઈ પટેલ', 'અટક શાહ છે')).toMatchObject({ name: { value: 'રુદ્ર મહેન્દ્રભાઈ શાહ' } });
    expect(got('रुद्र महेंद्रभाई पटेल', 'उपनाम शाह है')).toBe('RUDRA MAHENDRABHAI SHAH');
    expect(fix('रुद्र महेंद्रभाई पटेल', 'पिता का नाम महेश है')).toMatchObject({ name: { latin: 'RUDRA MAHESH PATEL', value: 'रुद्र महेश पटेल' } });
    expect(fix('रुद्र महेंद्रभाई पटेल', "father's name is Rameshbhai")).toMatchObject({ name: { latin: 'RUDRA RAMESHBHAI PATEL', value: 'रुद्र रमेशभाई पटेल', local: 'રુદ્ર રમેશભાઈ પટેલ' } });
    // Said in Gujarati about a name said in English: the read-back stays in English letters.
    expect(fix(RMP, 'અટક શાહ છે')).toMatchObject({ name: { value: 'Rudra Mahendrabhai Shah' } });
  });

  it('never takes "but" or "wrong" words as a name, and reads only the clause about the part', () => {
    for (const say of ['theek hai par surname galat hai', 'ठीक है पर उपनाम गलत है', 'બરાબર પણ અટક ખોટી છે', 'okay but the surname is wrong', 'sab sahi magar surname galat hai']) {
      expect(got(RMP, say), say).toBe('point 2');
    }
    expect(got(RMP, 'Rudra is fine but the surname is Shah')).toBe('RUDRA MAHENDRABHAI SHAH');
    // A part said to be right is not the one corrected; the rest of the sentence still is.
    expect(got(RMP, 'Rudraa magar surname sahi hai')).toBe('RUDRAA MAHENDRABHAI PATEL');
    expect(got(RMP, 'surname theek hai')).toBe('unclear');
  });

  it('adds a part that is missing', () => {
    expect(got('Rudra', 'surname is Patel')).toBe('RUDRA PATEL');
    expect(got('Rudra Patel', "father's name is Mahendrabhai")).toBe('RUDRA MAHENDRABHAI PATEL');
    expect(fix('Rudra', 'the surname is missing')).toEqual({ kind: 'point', spot: { at: 1, insert: true, part: 'last' } });
  });

  it('points at a part named without a new spelling', () => {
    expect(got(RMP, 'the surname is wrong')).toBe('point 2');
    expect(got(RMP, 'no, surname Patel')).toBe('point 2');
    expect(got(RMP, 'the second one')).toBe('point 1');
    expect(got(RMP, 'અટક ખોટી છે')).toBe('point 2');
    expect(got(RMP, 'पहला नाम गलत है')).toBe('point 0');
  });

  it('replaces the whole name only when it clearly is a whole name', () => {
    expect(got('Arav Patel', 'no, it is Aarav Patel')).toBe('AARAV PATEL');
    expect(got(RMP, 'No, it is Aarav Shah')).toBe('AARAV SHAH');
    expect(got(RMP, 'no, Rudra Shah')).toBe('RUDRA SHAH');
    expect(got('Rudra Patel', 'Rudra Mahendrabhai Patel')).toBe('RUDRA MAHENDRABHAI PATEL');
    expect(got('Rudra', 'Aarav')).toBe('AARAV');
    // Chatter around one respelled word changes only that word.
    expect(got(RMP, 'arre woh Rudraa likho na')).toBe('RUDRAA MAHENDRABHAI PATEL');
    // The same name again is not a correction.
    expect(got(RMP, 'no, Rudra Mahendrabhai Patel')).toBe('unclear');
  });

  it('counts an ordinal as a part only when it clearly is one', () => {
    for (const say of ['the second one', 'second word', 'the second', 'दूसरा वाला', 'બીજો શબ્દ']) expect(got(RMP, say), say).toBe('point 1');
    expect(got(RMP, 'the last one')).toBe('point 2');
    // The middle part, said as "the one in the middle".
    for (const say of ['बीच वाला', 'बीच वाला गलत है', 'વચ્ચેનું', 'વચ્ચેનું ખોટું છે', 'beech wala galat hai']) expect(got(RMP, say), say).toBe('point 1');
    expect(got(RMP, 'બીચ')).toBe('unclear');
    expect(got(RMP, 'बीच वाला महेश है')).toBe('RUDRA MAHESH PATEL');
    // "One second" is time, and a bare ordinal is not a part, unless it answers "which part is wrong?".
    expect(fix(RMP, 'one second')).toEqual({ kind: 'unclear', nothing: true });
    expect(fix(RMP, 'just a second')).toEqual({ kind: 'unclear', nothing: true });
    expect(got(RMP, 'second')).toBe('unclear');
    expect(got(RMP, 'second', { choosing: true })).toBe('point 1');
    expect(got(RMP, 'last', { choosing: true })).toBe('point 2');
    expect(got(RMP, 'બીજું', { choosing: true })).toBe('point 1');
    expect(got(RMP, 'one second', { choosing: true })).toBe('unclear');
    // "Vala" is a surname, not "the one".
    expect(got(RMP, 'surname is Vala')).toBe('RUDRA MAHENDRABHAI VALA');
  });

  it('says when a reply has nothing to do with the name, and never makes a name of it', () => {
    for (const say of ['go ahead', 'next', 'wait', 'ok next please', 'thank you', 'chalo aage', 'ચાલો આગળ', 'चलो आगे']) {
      expect(fix(RMP, say), say).toEqual({ kind: 'unclear', nothing: true });
      expect(fix('Rudra', say), say).toEqual({ kind: 'unclear', nothing: true });
    }
    // A name word that fits no part is unclear too; a letter count or a part word is about the name.
    expect(fix(RMP, 'No, Shah')).toEqual({ kind: 'unclear', nothing: true });
    expect(fix(RMP, 'Rudra with two Zs')).toEqual({ kind: 'unclear' });
    expect(got(RMP, 'go ahead with Rudraa')).toBe('RUDRAA MAHENDRABHAI PATEL');
  });

  it('uses whatever is said for the part just asked about', () => {
    expect(got(RMP, 'Shah', { focus: { at: 2 } })).toBe('RUDRA MAHENDRABHAI SHAH');
    expect(got(RMP, 'S H A H', { focus: { at: 2 } })).toBe('RUDRA MAHENDRABHAI SHAH');
    expect(got(RMP, 'with two As', { focus: { at: 1 } })).not.toBe('RUDRAA MAHENDRABHAI PATEL');
    expect(got(RMP, 'Patel', { focus: { at: 2 } })).toBe('unclear');
    expect(got('Rudra', 'Patel', { focus: { at: 1, insert: true, part: 'last' } })).toBe('RUDRA PATEL');
    // Naming another part moves the question there.
    expect(got(RMP, 'no, the first name', { focus: { at: 2 } })).toBe('point 0');
  });

  it('with a yes in the same sentence, accepts only an explicit fix or a clear respelling', () => {
    expect(got(RMP, 'yes, but the surname is Shah', { strict: true })).toBe('RUDRA MAHENDRABHAI SHAH');
    expect(got(RMP, 'haan, surname Patel hai', { strict: true })).toBe('unclear');
    expect(got(RMP, "yes that's right Rudra", { strict: true })).toBe('unclear');
    expect(got(RMP, 'yes it is correct', { strict: true })).toBe('unclear');
    expect(got(RMP, 'haan sahi hai', { strict: true })).toBe('unclear');
    expect(got(RMP, 'yes, Rudra Mahendrabhai Patel', { strict: true })).toBe('unclear');
    // ...or a clear respelling of one word: "yes, the correct spelling is Rudraa".
    expect(got(RMP, 'yes, the correct spelling is Rudraa', { strict: true })).toBe('RUDRAA MAHENDRABHAI PATEL');
    expect(got(RMP, 'हाँ, पर रुद्रा', { strict: true })).toBe('RUDRAA MAHENDRABHAI PATEL');
  });

  it('spells a word with dashes', () => {
    expect(spellWord('RUDRAA')).toBe('R-U-D-R-A-A');
    expect(spellWord('રુદ્ર')).toBe('');
  });
});

describe('corrections: dates', () => {
  it('changes only the day, month or year', () => {
    expect(correctDate('2019-08-15', 'No, the 16th')).toBe('2019-08-16');
    expect(correctDate('2019-08-15', 'No, September')).toBe('2019-09-15');
    expect(correctDate('2019-08-15', 'नहीं, सितंबर')).toBe('2019-09-15');
    expect(correctDate('2019-08-15', 'ના, ૧૬ તારીખ')).toBe('2019-08-16');
    expect(correctDate('2019-08-15', 'no, 2018')).toBe('2018-08-15');
    expect(correctDate('2019-08-15', '16 September')).toBe('2019-09-16');
  });
  it('refuses impossible dates and non-corrections', () => {
    expect(correctDate('2019-02-15', 'the 31st')).toBeNull();
    expect(correctDate('2019-08-15', 'no')).toBeNull();
    expect(correctDate('2019-08-15', 'the 15th')).toBeNull();
    // A correction that lands in the future is refused. The clock is fixed so this holds in December too.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-15T12:00:00'));
    try {
      expect(correctDate('2026-01-01', 'December')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
