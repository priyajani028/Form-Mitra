import { describe, expect, it } from 'vitest';
import { localInterpret, matchField, saysOnlyNo, keepsAsIs } from '../lib/intents';
import { changeChoices, currentField, expectsYesNo, nameFix, newSession, offersTyping, skillOf, step } from '../lib/engine';
import { getSkill } from '../lib/skills';
import { correctDate, meansWholeName, mentionsNamePart } from '../lib/corrections';
import { parseText } from '../lib/parsers';
import type { Interp, Lang, Out, Session } from '../lib/types';

/**
 * Changing any detail at any time: during later questions, at another value's read-back, right after confirming, or at the
 * review. Replayed turn by turn through the engine, with the offline rules and with a model's "change" reply (contract C1).
 */

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const keys = (o: Out) => o.say.map((x) => x.key);
const fieldId = (s: Session) => currentField(s)?.id;

const BIRTH = 'birth certificate name change';
const PROPERTY = 'property name transfer';
const INCOME = 'I need an income certificate';
const COPY = 'I need a copy of the birth certificate';

/** Through the request, the rules (each answered the way that passes) and the papers, to the first question. */
function toFields(lang: Lang, request: string): Session {
  let s = run(newSession(lang), request, 'yes');
  for (const g of skillOf(s)!.gates) s = say(s, g.pass ? 'yes' : 'no').session;
  s = say(s, 'yes').session;
  expect(s.step).toBe('FIELDS');
  return s;
}

/** Each line is a value, then a yes: the fields filled in order. */
function fill(s: Session, ...values: string[]): Session {
  return values.reduce((acc, v) => run(acc, v, acc.lang === 'gu' ? 'હા' : acc.lang === 'hi' ? 'हाँ' : 'yes'), s);
}

const YES: Record<Lang, string> = { en: 'yes', gu: 'હા', hi: 'हाँ' };
const RMP: Record<Lang, string> = { en: 'Rudra Mahendrabhai Patel', gu: 'રુદ્ર મહેન્દ્રભાઈ પટેલ', hi: 'रुद्र महेंद्रभाई पटेल' };
const SHAH: Record<Lang, string> = { en: 'Rudra Mahendrabhai Shah', gu: 'રુદ્ર મહેન્દ્રભાઈ શાહ', hi: 'रुद्र महेंद्रभाई शाह' };
/** The birth correction form with the number and the name confirmed: Mitra is asking for the date of birth. */
const atDob = (lang: Lang) => fill(toFields(lang, BIRTH), 'B 2019 04821', RMP[lang]);
/** The property form with the tenement number and both names confirmed: Mitra is asking for the deed date. */
const atDeed = (lang: Lang, seller = 'Mahesh Patel', buyer = 'Ramesh Shah') => fill(toFields(lang, PROPERTY), '12345678', seller, buyer);

describe('change the surname at any time, and come back to where you were', () => {
  const SURNAME: Record<Lang, string[]> = {
    en: ['change the surname to Shah', 'surname galat hai, Shah hai', 'make the surname Shah'],
    gu: ['અટક બદલો, શાહ કરો', 'અટક ખોટી છે, શાહ છે', 'અટક શાહ કરો'],
    hi: ['सरनेम शाह करो', 'उपनाम शाह करो', 'सरनेम गलत है, शाह है'],
  };
  for (const lang of ['en', 'gu', 'hi'] as Lang[]) {
    for (const line of SURNAME[lang]) {
      it(`[${lang}] "${line}" during a later question: read back, a yes, then that question again`, () => {
        const at = atDob(lang);
        expect(fieldId(at)).toBe('dob');
        const o = say(at, line);
        expect(keys(o), line).toEqual(['change.start', 'fix.got', 'readback.person_name.plain']);
        expect(o.session).toMatchObject({ fieldIdx: 1, awaiting: 'confirm', pending: SHAH[lang] });
        // Nothing is kept until the yes: the confirmed name stays as it was.
        expect(o.session.answers.correct_name.value).toBe(RMP[lang]);
        const back = say(o.session, YES[lang]);
        expect(back.session.answers.correct_name).toMatchObject({ value: SHAH[lang], confirmed: true });
        expect(keys(back)).toEqual(['change.back', 'field.dob.ask']);
        expect(back.session).toMatchObject({ step: 'FIELDS', awaiting: 'value', editing: false, edit: null });
        expect(fieldId(back.session)).toBe('dob');
      });
    }
  }

  it('comes back to another value\'s read-back, with that value still waiting for its yes', () => {
    const at = say(atDob('en'), '15 August 2019').session;
    expect(at).toMatchObject({ awaiting: 'confirm', pending: '2019-08-15' });
    let o = say(at, 'change the surname to Shah');
    expect(fieldId(o.session)).toBe('correct_name');
    o = say(o.session, 'yes');
    expect(texts(o)).toBe('Done. Now, back to where we were. 15 August 2019. Correct?');
    expect(o.session).toMatchObject({ awaiting: 'confirm', pending: '2019-08-15' });
    expect(fieldId(o.session)).toBe('dob');
    expect(say(o.session, 'yes').session.answers.dob).toMatchObject({ value: '2019-08-15', confirmed: true });
  });

  it('comes back to the review from the review, and reads the whole form again', () => {
    const review = run(atDob('en'), '15 August 2019', 'yes');
    expect(review.step).toBe('REVIEW');
    let o = say(review, 'change the surname to Shah');
    expect(o.session.edit?.back.step).toBe('REVIEW');
    o = say(o.session, 'yes');
    expect(o.session.step).toBe('REVIEW');
    expect(keys(o)[0]).toBe('review.intro');
    expect(texts(o)).toContain('Rudra Mahendrabhai Shah');
    expect(o.mood).toBe('happy');
  });

  it('never jumps to the review early: unanswered questions are still asked (audit Tier 1 #10)', () => {
    const at = fill(toFields('en', BIRTH), 'B 2019 04821');
    expect(fieldId(at)).toBe('correct_name');
    const o = run(at, 'change the registration number to B 2019 04812', 'yes');
    expect(o.step).toBe('FIELDS');
    expect(fieldId(o)).toBe('correct_name');
    expect(o.answers.reg_no.value).toBe('B/2019/04812');
  });

  it('does not ask again for a later field changed early', () => {
    let s = say(toFields('en', BIRTH), 'change the date of birth to 15 August 2019').session;
    expect(fieldId(s)).toBe('dob');
    s = say(s, 'yes').session;
    expect(fieldId(s)).toBe('reg_no');
    s = fill(s, 'B 2019 04821', 'Rudra Patel');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.dob.value).toBe('2019-08-15');
  });

  it('asks for the part when only the part is named: "change the surname" -> "What should Patel be?"', () => {
    const o = say(atDob('en'), 'change the surname');
    expect(texts(o)).toBe("Let's change this: Child's correct name. What should Patel be?");
    expect(nameFix(o.session)?.chosen).toBe(2);
    const fixed = say(o.session, 'Shah');
    expect(fixed.session.pending).toBe('Rudra Mahendrabhai Shah');
    expect(fieldId(say(fixed.session, 'yes').session)).toBe('dob');
  });

  it('hears "पिता का नाम बदलना है" as the middle part of the only name, and as the parent field where the form has one', () => {
    const o = say(atDob('hi'), 'पिता का नाम बदलना है');
    expect(texts(o)).toBe('चलिए इसे बदलते हैं: बच्चे का सही नाम। महेंद्रभाई की जगह क्या लिखूँ?');
    expect(say(o.session, 'महेश').session.pending).toBe('रुद्र महेश पटेल');
    const copy = getSkill('birth-certificate-copy')!;
    expect(matchField(copy, 'पिता का नाम बदलना है').id).toBe('copy_parent');
    expect(matchField(copy, 'પિતાનું નામ ખોટું છે').id).toBe('copy_parent');
    expect(matchField(copy, "change the father's name").id).toBe('copy_parent');
    expect(matchField(copy, 'change the place of birth').id).toBe('copy_place');
    expect(matchField(copy, 'change the date of birth').id).toBe('copy_dob');
    expect(matchField(copy, "change the child's name").id).toBe('copy_name');
  });

  it('at the question of a name being changed, "the surname is Mehta" still corrects the old name', () => {
    const asked = say(atDeed('en'), "change the buyer's name").session;
    expect(asked.awaiting).toBe('value');
    for (const [line, want] of [['the surname is Mehta', 'Ramesh Mehta'], ['Ramesh with two Es', 'Rameesh Shah'], ['Suresh Mehta', 'Suresh Mehta']] as const) {
      const o = say(asked, line);
      expect(o.session.pending, line).toBe(want);
      expect(o.session.awaiting).toBe('confirm');
    }
    const gu = say(atDeed('gu', 'મહેશ પટેલ', 'રમેશ શાહ'), 'ખરીદનારનું નામ બદલો').session;
    expect(say(gu, 'અટક મહેતા છે').session.pending).toBe('રમેશ મહેતા');
  });

  it('asks the question again for a whole new value, and keeps the old one until the new one is confirmed', () => {
    const o = say(atDob('en'), 'change the name');
    expect(texts(o)).toBe("Let's change this: Child's correct name. Say the child's name");
    expect(o.session.answers.correct_name.value).toBe('Rudra Mahendrabhai Patel');
    const n = run(o.session, 'Aarav Shah', 'yes');
    expect(n.answers.correct_name.value).toBe('Aarav Shah');
    expect(fieldId(n)).toBe('dob');
  });
});

describe('which field: labels, the pack\'s words, and the kind of field', () => {
  it('tells the buyer from the seller in every language', () => {
    const sk = getSkill('property-name-transfer')!;
    for (const [line, id] of [
      ["change the buyer's name", 'buyer_name'], ["the seller's surname is wrong", 'seller_name'], ['change the new owner name', 'buyer_name'],
      ['change the name on the tax bill', 'seller_name'], ['old owner name galat hai', 'seller_name'],
      ['ખરીદનારનું નામ બદલો', 'buyer_name'], ['નવા માલિકનું નામ ખોટું છે', 'buyer_name'], ['વેચનારની અટક બદલો', 'seller_name'], ['વેરા બિલ પરનું નામ બદલો', 'seller_name'],
      ['खरीदार का नाम बदलो', 'buyer_name'], ['नए मालिक का नाम गलत है', 'buyer_name'], ['पुराने मालिक का नाम बदलना है', 'seller_name'],
      ['change the tenement number', 'tenement_no'], ['ટેનામેન્ટ નંબર બદલો', 'tenement_no'], ['टेनामेंट नंबर बदलना है', 'tenement_no'], ['the number is wrong', 'tenement_no'],
      ['change the deed date', 'deed_date'], ['દસ્તાવેજની તારીખ બદલો', 'deed_date'], ['बैनामे की तारीख गलत है', 'deed_date'], ['change the date', 'deed_date'],
    ] as const) expect(matchField(sk, line).id, line).toBe(id);
    // The kind alone: both names fit.
    expect(matchField(sk, 'change the name')).toMatchObject({ candidates: ['seller_name', 'buyer_name'], byType: true });
    expect(matchField(sk, 'change the surname').id).toBeUndefined();
  });

  it('finds the fields of the other forms, and never takes "surname" or "No." for a type word', () => {
    const birth = getSkill('birth-cert-name-correction')!;
    for (const [line, id] of [
      ['the registration number is wrong', 'reg_no'], ['નોંધણી નંબર ખોટો છે', 'reg_no'], ['पंजीकरण संख्या बदलो', 'reg_no'], ['change the date to 16th', 'dob'],
      ['જન્મ તારીખ બદલો', 'dob'], ['जन्म तारीख गलत है', 'dob'], ["change the child's date", 'dob'], ['change the surname', 'correct_name'], ['અટક બદલો', 'correct_name'],
    ] as const) expect(matchField(birth, line).id, line).toBe(id);
    expect(matchField(birth, 'No. That is wrong').candidates).toEqual([]);
    const income = getSkill('income-certificate')!;
    expect(matchField(income, 'change the purpose to scholarship').id).toBe('purpose');
    expect(matchField(income, 'આવક બદલો').id).toBe('annual_income');
    expect(matchField(income, 'आवेदक का नाम गलत है').id).toBe('applicant_name');
    // A name part says it is about a name.
    expect(mentionsNamePart('change the surname')).toBe(true);
    expect(mentionsNamePart('one second')).toBe(false);
  });

  it('labels change requests offline, and "the correct name is X" as a value', () => {
    const sk = getSkill('property-name-transfer')!;
    const inField = { step: 'FIELDS' as const, expectYesNo: false, inField: true, skill: sk };
    expect(localInterpret("change the buyer's name", inField)).toMatchObject({ intent: 'change', field: 'buyer_name' });
    expect(localInterpret('the deed date is wrong', inField)).toMatchObject({ intent: 'change', field: 'deed_date' });
    expect(localInterpret('विक्रेता का सरनेम शाह करो', inField)).toMatchObject({ intent: 'change', field: 'seller_name' });
    expect(localInterpret('उपनाम शाह करो', inField).intent).toBe('change');
    expect(localInterpret('change the name', inField)).toMatchObject({ intent: 'change' });
    expect(localInterpret('change the name', inField).field).toBeUndefined();
    const birth = { ...inField, skill: getSkill('birth-cert-name-correction') };
    expect(localInterpret('the correct name is Aarav Patel', birth).intent).toBe('value');
    expect(localInterpret('correct the name', birth)).toMatchObject({ intent: 'change', field: 'correct_name' });
    // A value with no word for a detail is never a change.
    expect(localInterpret('Rudra Patel likho', birth).intent).toBe('value');
  });

  it('asks "which detail?" with chips when two fields fit, and a tap or a word picks one', () => {
    for (const [lang, line] of [['en', 'change the name'], ['gu', 'નામ બદલવું છે'], ['hi', 'नाम बदलना है']] as const) {
      const at = atDeed(lang);
      const o = say(at, line);
      expect(keys(o), lang).toEqual(['change.which']);
      expect(changeChoices(o.session).map((c) => c.id), lang).toEqual(['seller_name', 'buyer_name']);
      expect(fieldId(o.session)).toBe('deed_date');
      // "Repeat" asks the same question.
      expect(keys(say(o.session, lang === 'en' ? 'repeat' : lang === 'gu' ? 'ફરીથી' : 'दोबारा'))).toEqual(['change.which']);
      const tap = step(o.session, { intent: 'change', text: '', field: 'buyer_name' });
      expect(fieldId(tap.session)).toBe('buyer_name');
      expect(changeChoices(tap.session)).toEqual([]);
    }
    const o = say(atDeed('en'), 'change the name');
    const seller = say(o.session, 'the seller');
    expect(fieldId(seller.session)).toBe('seller_name');
    expect(seller.session.edit?.back).toMatchObject({ step: 'FIELDS', fieldIdx: 3 });
    // "No" or "leave it" goes back to the question; an answer to that question is taken as one.
    expect(texts(say(o.session, 'no'))).toBe('OK, I kept it as it was. Say the date the sale deed was registered');
    expect(say(o.session, '15 August 2019').session).toMatchObject({ awaiting: 'confirm', pending: '2019-08-15', edit: null });
  });

  it('offers every filled field when nothing is named, and says so when nothing is filled yet', () => {
    const o = say(atDeed('en'), 'I want to change something');
    expect(keys(o)).toEqual(['change.which']);
    expect(changeChoices(o.session).map((c) => c.id)).toEqual(['tenement_no', 'seller_name', 'buyer_name']);
    const first = say(toFields('en', PROPERTY), 'change something');
    expect(keys(first)).toEqual(['change.none', 'field.tenement_no.ask']);
    expect(first.session.edit).toBeFalsy();
  });

  it('changes the buyer and the seller from each other\'s read-back, and comes back to it', () => {
    const at = say(fill(toFields('gu', PROPERTY), '12345678', 'મહેશ પટેલ'), 'રમેશ શાહ').session;
    expect(at).toMatchObject({ awaiting: 'confirm', pending: 'રમેશ શાહ' });
    let o = say(at, 'વેચનારની અટક બદલો, શાહ કરો');
    expect(fieldId(o.session)).toBe('seller_name');
    expect(o.session.pending).toBe('મહેશ શાહ');
    o = say(o.session, 'હા');
    expect(fieldId(o.session)).toBe('buyer_name');
    expect(o.session).toMatchObject({ awaiting: 'confirm', pending: 'રમેશ શાહ' });
    expect(o.session.answers.seller_name.value).toBe('મહેશ શાહ');
    // "The surname" at the buyer's read-back is the buyer's surname: the value read back now.
    const own = say(at, 'અટક બદલો, મહેતા કરો');
    expect(fieldId(own.session)).toBe('buyer_name');
    expect(own.session.pending).toBe('રમેશ મહેતા');
  });

  it('changes the digits field by name, with or without the new number', () => {
    for (const [lang, ask, set] of [
      ['en', 'change the tenement number', 'change the tenement number to 87654321'],
      ['gu', 'ટેનામેન્ટ નંબર બદલો', 'ટેનામેન્ટ નંબર 87654321 કરો'],
      ['hi', 'टेनामेंट नंबर बदलना है', 'टेनामेंट नंबर 87654321 करो'],
    ] as const) {
      const at = atDeed(lang);
      const o = say(at, ask);
      expect(fieldId(o.session), lang).toBe('tenement_no');
      expect(o.session.awaiting, lang).toBe('value');
      expect(o.session.answers.tenement_no.value).toBe('12345678');
      const n = say(at, set);
      expect(n.session, lang).toMatchObject({ awaiting: 'confirm', pending: '87654321' });
      const done = say(n.session, YES[lang]);
      expect(done.session.answers.tenement_no.value).toBe('87654321');
      expect(fieldId(done.session)).toBe('deed_date');
    }
  });

  it('changes the date by its part, the registration number, and the purpose', () => {
    const review = run(atDob('en'), '15 August 2019', 'yes');
    expect(say(review, 'change the date to 16th').session).toMatchObject({ awaiting: 'confirm', pending: '2019-08-16' });
    expect(say(review, 'change the date to sixteenth').session.pending).toBe('2019-08-16');
    const reg = say(review, 'the registration number is wrong');
    expect(fieldId(reg.session)).toBe('reg_no');
    expect(reg.session.awaiting).toBe('value');
    expect(say(reg.session, 'B 2019 04812').session.pending).toBe('B/2019/04812');
    const income = fill(toFields('en', INCOME), 'Meera Shah', '1 lakh', 'school fees');
    expect(income.step).toBe('REVIEW');
    expect(say(income, 'change the purpose to scholarship').session.pending).toBe('scholarship');
    expect(say(income, 'change the income to 2 lakh').session.pending).toBe('200000');
    expect(say(income, 'can I change the purpose?').session.awaiting).toBe('value');
  });

  it('at the review, a detail named on its own is enough: "the name", "નામ", "नाम", after "which detail?" or not', () => {
    for (const lang of ['en', 'gu', 'hi'] as Lang[]) {
      const review = run(atDob(lang), '15 August 2019', YES[lang]);
      expect(review.step).toBe('REVIEW');
      const which = say(review, lang === 'en' ? 'no' : lang === 'gu' ? 'ના' : 'नहीं');
      expect(keys(which)).toEqual(['review.change']);
      const name = say(which.session, lang === 'en' ? 'the name' : lang === 'gu' ? 'નામ' : 'नाम');
      expect(fieldId(name.session), lang).toBe('correct_name');
      expect(name.session.edit?.back.step).toBe('REVIEW');
    }
  });
});

describe('a free-text answer that names another detail is the answer, not a change', () => {
  const PURPOSES = [
    'the income on my old certificate was wrong, I need it for a bank loan',
    'स्कूल में दाखिले के लिए, आय प्रमाण जल्दी करो',
    'for my name change at school, write it quickly',
  ];
  const atPurpose = () => fill(toFields('en', INCOME), 'Meera Shah', '1 lakh');

  for (const line of PURPOSES) {
    it(`"${line}" at the purpose question, labelled a value by a model or by the offline rules`, () => {
      const at = atPurpose();
      expect(fieldId(at)).toBe('purpose');
      // The model said "value"; the offline rules' field guess may ride along in "field".
      const guess = localInterpret(line, ctxOf(at)).field;
      for (const i of [{ intent: 'value', text: line }, { intent: 'value', text: line, field: guess ?? 'annual_income' }, localInterpret(line, ctxOf(at))] as Interp[]) {
        const o = step(at, i);
        expect(fieldId(o.session), `${i.intent}:${i.field}`).toBe('purpose');
        expect(o.session.awaiting).toBe('confirm');
        expect(o.session.pending).toBe(parseText(line));
        expect(o.session.edit).toBeFalsy();
        expect(o.session.answers.annual_income.value).toBe('100000');
        expect(o.session.answers.applicant_name.value).toBe('Meera Shah');
      }
    });
  }

  it('still changes another detail from the purpose question when asked plainly', () => {
    const at = atPurpose();
    expect(fieldId(say(at, 'change the income to 2 lakh').session)).toBe('annual_income');
    expect(fieldId(say(at, 'the income is wrong').session)).toBe('annual_income');
    expect(say(at, 'change the applicant name to Meera Ben Shah').session).toMatchObject({ pending: 'Meera Ben Shah', awaiting: 'confirm' });
  });
});

describe('names that sound like "change": Badal, Sudhar', () => {
  it('takes "Badal Patel" as a name at the name question, and "naam badal do" as a change', () => {
    const at = fill(toFields('en', BIRTH), 'B 2019 04821');
    expect(fieldId(at)).toBe('correct_name');
    for (const name of ['Badal Patel', 'Sudhar Shah', 'बादल पटेल']) {
      expect(localInterpret(name, ctxOf(at)).intent, name).toBe('value');
      const o = say(at, name);
      expect(o.session, name).toMatchObject({ awaiting: 'confirm', pending: name });
    }
    const later = say(at, 'Badal Patel').session;
    expect(say(later, 'no, the surname badal do, Shah').session.pending).toBe('Badal Shah');
    const atDate = run(later, 'yes');
    expect(fieldId(atDate)).toBe('dob');
    const asked = say(atDate, 'naam badal do');
    expect(fieldId(asked.session)).toBe('correct_name');
    expect(asked.session.edit?.field).toBe('correct_name');
    // At the review, "naam badal do" / "naam badal dijiye" asks for the name; it never reads back "Badal".
    const review = run(atDob('en'), '15 August 2019', 'yes');
    for (const line of ['naam badal do', 'naam badal dijiye', 'naam badal karo']) {
      const o = say(review, line);
      expect(keys(o), line).toEqual(['change.start', 'field.correct_name.ask']);
      expect(o.session, line).toMatchObject({ awaiting: 'value', pending: null });
      expect(fieldId(o.session)).toBe('correct_name');
    }
    // A respelling to Badal is a name, not a word for "change".
    const badel = say(at, 'Badel Patel').session;
    expect(say(badel, 'no, Badal Patel').session.pending).toBe('Badal Patel');
    expect(say(say(atDob('en'), 'change the name to Badal Patel').session, 'yes').session.answers.correct_name.value).toBe('Badal Patel');
  });
});

describe('keep it as it was: nothing confirmed is ever wiped', () => {
  for (const [lang, line] of [
    ['en', "I don't know"], ['en', 'no'], ['en', 'no, no'], ['gu', 'ના'], ['hi', 'नहीं'], ['en', 'keep it'], ['en', "it's fine"], ['en', 'leave it'], ['en', 'never mind'], ['en', 'back'], ['en', 'skip'],
    ['gu', 'રહેવા દો'], ['gu', 'ખબર નથી'], ['gu', 'જેમ હતું તેમ રાખો'], ['gu', 'ચાલશે'],
    ['hi', 'रहने दो'], ['hi', 'पता नहीं है'], ['hi', 'ठीक है'], ['hi', 'जैसा था वैसा रखो'],
  ] as const) {
    it(`[${lang}] "${line}" during a change keeps the old value and goes back`, () => {
      const at = atDob(lang);
      const editing = say(at, lang === 'en' ? 'change the name' : lang === 'gu' ? 'નામ બદલો' : 'नाम बदलो').session;
      expect(fieldId(editing)).toBe('correct_name');
      const o = say(editing, line);
      expect(keys(o)[0], line).toBe('change.kept');
      expect(o.session.answers.correct_name, line).toMatchObject({ value: RMP[lang], confirmed: true });
      expect(fieldId(o.session)).toBe('dob');
      expect(o.session.edit).toBeNull();
    });
  }

  it('"leave it" at the new value\'s read-back also keeps the old one; "back" from the review goes back to the review', () => {
    const editing = say(atDob('en'), 'change the surname to Shah').session;
    expect(editing.awaiting).toBe('confirm');
    const o = say(editing, 'leave it');
    expect(o.session.answers.correct_name.value).toBe('Rudra Mahendrabhai Patel');
    expect(fieldId(o.session)).toBe('dob');
    const review = run(atDob('en'), '15 August 2019', 'yes');
    const back = say(say(review, 'change the date').session, 'back');
    expect(back.session.step).toBe('REVIEW');
    expect(texts(back)).toBe('OK, I kept it as it was. If everything is correct and true, shall I send it to the counter? An employee will verify it.');
  });

  it('"I don\'t know" at a confirmed value asked again after "go back" keeps it', () => {
    const back = say(atDob('en'), 'back').session;
    expect(fieldId(back)).toBe('correct_name');
    const o = say(back, "I don't know");
    expect(o.session.answers.correct_name).toMatchObject({ value: 'Rudra Mahendrabhai Patel', confirmed: true });
    expect(fieldId(o.session)).toBe('dob');
  });
});

describe('a model\'s "change" reply (contract C1: fields [{id, value}])', () => {
  const model = (s: Session, text: string, extra: Partial<Interp>): Out => step(s, { intent: 'change', text, ...extra } as Interp);

  it('takes the target and the new value it copied out, and still reads back and waits for a yes', () => {
    const at = atDeed('en');
    const o = model(at, 'the old owner surname should be Shah', { fields: { seller_name: 'Shah' } });
    expect(fieldId(o.session)).toBe('seller_name');
    expect(o.session).toMatchObject({ awaiting: 'confirm', pending: 'Mahesh Shah' });
    expect(o.session.answers.seller_name.value).toBe('Mahesh Patel');
    const done = say(o.session, 'yes');
    expect(done.session.answers.seller_name.value).toBe('Mahesh Shah');
    expect(fieldId(done.session)).toBe('deed_date');
  });

  it('works in Gujarati and Hindi, and with a whole new value', () => {
    expect(model(atDeed('gu', 'મહેશ પટેલ', 'રમેશ શાહ'), 'ખરીદનારનું નામ સુરેશ શાહ છે', { fields: { buyer_name: 'સુરેશ શાહ' } }).session.pending).toBe('સુરેશ શાહ');
    expect(model(atDeed('hi'), 'टेनामेंट नंबर 87654321 है', { fields: { tenement_no: '87654321' } }).session.pending).toBe('87654321');
    expect(model(atDob('en'), 'the date should be 16 August 2019', { fields: { dob: '16 August 2019' } }).session.pending).toBe('2019-08-16');
  });

  it('takes a target with no value as "ask for it", and the older contract (the field id in "field")', () => {
    const o = model(atDeed('en'), 'please fix it', { fields: { buyer_name: '' } });
    expect(fieldId(o.session)).toBe('buyer_name');
    expect(o.session.awaiting).toBe('value');
    expect(fieldId(model(atDeed('en'), 'kharidne wale ka naam', { field: 'buyer_name' }).session)).toBe('buyer_name');
  });

  it('asks "Did you say …?" for a new value heard unsurely, and a plain no then asks to say it slowly', () => {
    const review = run(atDob('en'), '15 August 2019', 'yes');
    const o = step(review, { ...localInterpret('change the date to 16 August 2019', ctxOf(review)), confidence: 0.7 });
    expect(keys(o)).toEqual(['change.start', 'readback.unsure']);
    expect(texts(o)).toBe("Let's change this: Date of birth. Did you say 16 August 2019?");
    expect(o.session.unsure).toMatchObject({ field: 'dob', pending: true });
    const slow = say(o.session, 'no');
    expect(slow.slow).toBe(true);
    expect(slow.session.answers.dob.value).toBe('2019-08-15');
    // A name part heard unsurely too, in the model's words.
    const name = step(atDob('en'), { intent: 'change', text: 'change the surname to Shah', fields: { correct_name: 'Shah' }, confidence: 0.6 } as Interp);
    expect(keys(name)).toEqual(['change.start', 'readback.unsure.person_name']);
    expect(name.session.pending).toBe('Rudra Mahendrabhai Shah');
    // Heard surely, it is read back as usual.
    expect(keys(step(review, { ...localInterpret('change the date to 16 August 2019', ctxOf(review)), confidence: 0.95 }))).toEqual(['change.start', 'readback.date']);
  });

  it('never uses a value that was not said', () => {
    const o = model(atDob('en'), 'the date is wrong', { value: '2019-09-09' });
    expect(fieldId(o.session)).toBe('dob');
    expect(o.session).toMatchObject({ awaiting: 'value', pending: null });
  });

  it('a field\'s own words beat the model\'s guess; with no target at all it asks which detail', () => {
    expect(fieldId(model(atDeed('en'), "change the buyer's name", { fields: { seller_name: 'x' } }).session)).toBe('buyer_name');
    expect(keys(model(atDeed('en'), 'can you change it', {}))).toEqual(['change.which']);
  });

  it('jumps on a model "no" that names another detail as wrong, and comes back', () => {
    const at = say(atDob('en'), '15 August 2019').session;
    const o = step(at, { intent: 'no', text: 'no, the registration number is wrong' });
    expect(fieldId(o.session)).toBe('reg_no');
    expect(o.session.edit?.back).toMatchObject({ fieldIdx: 2, awaiting: 'confirm', pending: '2019-08-15' });
  });

  it('reads "the correct name is X" labelled as a change of the question on screen as the answer', () => {
    const at = fill(toFields('en', BIRTH), 'B 2019 04821');
    const o = model(at, 'the correct name is Aarav Patel', { field: 'correct_name' });
    expect(o.session).toMatchObject({ awaiting: 'confirm', pending: 'Aarav Patel' });
    expect(o.session.edit).toBeFalsy();
    expect(fieldId(o.session)).toBe('correct_name');
  });
});

describe('a plain "no" at a read-back (audit Tier 1 #5) and dates in words', () => {
  const NOES: Record<Lang, string[]> = {
    en: ["No, that's wrong", 'no, wrong number', 'wrong', 'that is not correct', 'no, you got it wrong'],
    gu: ['ના, ખોટું છે', 'ખોટું છે', 'સાચું નથી', 'ના, ખોટો નંબર છે'],
    hi: ['गलत है', 'सही नहीं है', 'नहीं, गलत है', 'नहीं, गलत नंबर'],
  };
  for (const lang of ['en', 'gu', 'hi'] as Lang[]) {
    it(`[${lang}] asks for the value again at a number, date, digits, amount and text read-back`, () => {
      for (const no of NOES[lang]) {
        const reg = say(toFields(lang, BIRTH), 'B 2019 04821').session;
        const o = say(reg, no);
        expect(keys(o), `${no} regno`).toEqual(['field.reg_no.ask']);
        expect(o.session).toMatchObject({ awaiting: 'value', pending: null });
        const date = say(atDob(lang), '15 August 2019').session;
        expect(say(date, no).session.awaiting, `${no} date`).toBe('value');
        const digits = say(toFields(lang, PROPERTY), '12345678').session;
        expect(say(digits, no).session.awaiting, `${no} digits`).toBe('value');
        const income = fill(toFields(lang, INCOME), 'Meera Shah');
        const amount = say(income, '1 lakh').session;
        expect(say(amount, no).session.awaiting, `${no} amount`).toBe('value');
        const text = say(fill(income, '1 lakh'), 'school admission').session;
        expect(say(text, no).session, `${no} text`).toMatchObject({ awaiting: 'value', pending: null });
      }
    });
  }

  it('still takes a new value after the no', () => {
    const text = say(fill(toFields('en', INCOME), 'Meera Shah', '1 lakh'), 'school admission').session;
    expect(say(text, 'no, school fees').session.pending).toBe('school fees');
    expect(say(say(toFields('en', BIRTH), 'B 2019 04821').session, 'no, B 2019 04812').session.pending).toBe('B/2019/04812');
  });

  it('corrects the day said in words: "no, sixteenth", "ના, સોળ તારીખ", "नहीं, सोलह"', () => {
    for (const [lang, no] of [['en', 'no, sixteenth'], ['en', 'no, the sixteenth'], ['gu', 'ના, સોળ તારીખ'], ['hi', 'नहीं, सोलह'], ['hi', 'nahi, solah']] as const) {
      const date = say(atDob(lang), '15 August 2019').session;
      const o = say(date, no);
      expect(o.session.pending, no).toBe('2019-08-16');
      expect(keys(o)).toEqual(['readback.date']);
    }
    expect(correctDate('2019-08-15', 'no, the 16th')).toBe('2019-08-16');
    expect(correctDate('2019-08-15', 'two thousand eighteen')).toBe('2018-08-15');
    expect(correctDate('2019-08-15', 'no idea')).toBeNull();
  });

  it('offers the keypad or typing and the helper after two plain noes to a sure read-back', () => {
    let s = say(toFields('en', BIRTH), 'B 2019 04821').session;
    s = say(s, 'no').session;
    expect(offersTyping(s)).toBe(false);
    s = say(s, 'B 2019 04821').session;
    const o = say(s, "No, that's wrong");
    expect(keys(o)).toEqual(['retry.keypad']);
    expect(offersTyping(o.session)).toBe(true);
    const name = run(fill(toFields('hi', INCOME)), 'मीरा', 'नहीं', 'मीरा');
    const twice = say(name, 'गलत है');
    expect(keys(twice)).toEqual(['retry.type']);
    expect(texts(twice)).toBe(say(name, 'गलत है').say[0].text);
  });

  it('knows which replies carry nothing but a no', () => {
    for (const no of ["No, that's wrong", 'ના, ખોટું છે', 'गलत है', 'सही नहीं है', 'no, wrong number', 'ખોટી તારીખ છે']) expect(saysOnlyNo(no), no).toBe(true);
    for (const v of ['no, school fees', 'no, 16 August', 'yes', 'correct', 'ના, શાહ']) expect(saysOnlyNo(v), v).toBe(false);
  });
});

describe('"which part is wrong?" answered with all of it', () => {
  for (const [lang, whole] of [['en', 'the whole name'], ['en', 'both'], ['gu', 'આખું નામ'], ['gu', 'બંને'], ['hi', 'पूरा नाम'], ['hi', 'पूरा गलत है']] as const) {
    it(`[${lang}] "${whole}" asks for the whole name again`, () => {
      const at = say(fill(toFields(lang, BIRTH), 'B 2019 04821'), RMP[lang]).session;
      const which = say(at, lang === 'en' ? 'no' : lang === 'gu' ? 'ના' : 'नहीं');
      expect(keys(which)).toEqual(['fix.which']);
      const o = say(which.session, whole);
      expect(keys(o), whole).toEqual(['field.correct_name.ask']);
      expect(o.session).toMatchObject({ awaiting: 'value', pending: null, fixing: null });
    });
  }

  it('only when nothing else is said', () => {
    expect(meansWholeName('the whole name')).toBe(true);
    expect(meansWholeName('full name is Aarav Shah')).toBe(false);
    expect(meansWholeName('Shah')).toBe(false);
  });

  it('keeps "never mind" and friends apart from new values', () => {
    for (const k of ['leave it', 'never mind', "don't change it", 'રહેવા દો', 'रहने दो', 'जैसा था']) expect(keepsAsIs(k), k).toBe(true);
    for (const v of ['keep it', 'Aarav Shah', 'yes', '16 August']) expect(keepsAsIs(v), v).toBe(false);
    expect(keepsAsIs('keep it', true)).toBe(true);
    expect(keepsAsIs('yes', true)).toBe(true);
    expect(keepsAsIs('Aarav Shah', true)).toBe(false);
  });
});

describe('a cancel word inside another word', () => {
  it('"રદ" (cancel) is not heard inside a place name such as "સરદાર નગર"', () => {
    expect(keepsAsIs('ઘરે, સરદાર નગર')).toBe(false);
    expect(keepsAsIs('सरदार नगर')).toBe(false);
    expect(keepsAsIs('રદ કરો')).toBe(true);
    expect(keepsAsIs('रद्द करो')).toBe(true);
  });
});
