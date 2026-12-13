import { describe, expect, it } from 'vitest';
import { localInterpret } from '../lib/intents';
import { checklist, expectsYesNo, newSession, rowDisplay, skillOf, step, toggleDoc } from '../lib/engine';
import { parseAmount, parseName, groupIndian } from '../lib/parsers';
import { matchFaq, saidAsWritten } from '../lib/faq';
import type { Interp, Out, Session } from '../lib/types';

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');

const birthDocs = (lang: 'en' | 'gu' | 'hi' = 'en') => run(newSession(lang), 'birth certificate name change', 'yes', 'yes', 'yes', 'no');
const birthFields = (lang: 'en' | 'gu' | 'hi' = 'en') => run(birthDocs(lang), 'yes');

describe('papers: "I have two of the three"', () => {
  it('asks which one is missing instead of forcing yes or no', () => {
    let s = birthDocs();
    expect(s.step).toBe('DOCS');
    const o = say(s, 'I have only two out of three');
    expect(o.session.docMode).toBe('which');
    expect(texts(o)).toMatch(/not have/i);
    s = o.session;
    const o2 = say(s, 'I do not have the old certificate');
    expect(o2.session.docs).toEqual({ old_certificate: false });
    // The number and the date are read from it and nothing is listed in its place: why it is needed, and the form stops.
    expect(o2.session.blocked).toBe(true);
    expect(texts(o2)).toBe(
      'The old certificate is asked for because it shows the birth record to be corrected. This form needs proof of the birth registration: old certificate. Without it the form cannot be filled. I can call the desk helper for you. If you do have it, say: I have it. In two minutes, this screen goes back to the start by itself.',
    );
  });

  it('understands which papers are missing in one sentence, in each language', () => {
    expect(say(birthDocs(), 'I have aadhaar and ID but not the old certificate').session.docs).toEqual({ child_aadhaar: true, parent_id: true, old_certificate: false });
    expect(say(birthDocs('gu'), 'જૂનું પ્રમાણપત્ર નથી').session.docs).toEqual({ old_certificate: false });
    expect(say(birthDocs('hi'), 'आधार नहीं है').session.docs).toEqual({ child_aadhaar: false });
    expect(say(birthDocs(), "I don't have aadhaar and ID").session.docs).toEqual({ child_aadhaar: false, parent_id: false });
  });

  it('only ticks what the person really has, and never ticks a paper they did not answer for', () => {
    let s = run(birthDocs(), 'I have only two', 'ID nahi hai', 'no');
    expect(checklist(s).map((c) => c.have)).toEqual([false, false, false]); // others still undecided, not ticked
    s = run(s, 'yes');
    expect(s.step).toBe('FIELDS');
    expect(checklist(s).map((c) => [c.id, c.have])).toEqual([['old_certificate', true], ['child_aadhaar', true], ['parent_id', false]]);
  });

  it('lets tapping a tile mark it missing, and the tick button confirms the rest', () => {
    let s = toggleDoc(birthDocs(), 'parent_id');
    expect(s.docs.parent_id).toBe(false);
    s = say(s, 'yes').session;
    expect(s.step).toBe('FIELDS');
    expect(checklist(s).find((c) => c.id === 'parent_id')?.have).toBe(false);
    expect(checklist(s).find((c) => c.id === 'child_aadhaar')?.have).toBe(true);
  });

  it('says yes to everything with a plain "I have all"', () => {
    expect(run(birthDocs(), 'I have all of them').step).toBe('FIELDS');
  });
});

describe('names: just say the name', () => {
  it('drops filler words in every language', () => {
    expect(parseName('the name is Aarav')).toBe('Aarav');
    expect(parseName("my son's name is Aarav Patel")).toBe('Aarav Patel');
    expect(parseName('બાળકનું નામ આરવ પટેલ છે')).toBe('આરવ પટેલ');
    expect(parseName('मेरे बेटे का नाम आरव है')).toBe('आरव');
    expect(parseName('Aarav Patel born 15 August 2019')).toBe('Aarav Patel');
    expect(parseName('A A R A V')).toBe('AARAV');
  });

  it('keeps both spellings, Gujarati and English, whichever the person spoke', () => {
    let s = run(birthFields(), 'B 2019 04821', 'yes', 'the name is Aarav Patel');
    expect(s.pending).toBe('Aarav Patel');
    expect(s.pendingLatin).toBe('AARAV PATEL');
    expect(s.pendingLocal).toBe('આરવ પટેલ');
    s = run(s, 'yes');
    expect(s.answers.correct_name).toMatchObject({ latin: 'AARAV PATEL', local: 'આરવ પટેલ', confirmed: true });
    const gu = run(birthFields(), 'B 2019 04821', 'yes', 'આરવ પટેલ');
    expect(gu.pendingLatin).toBe('AARAV PATEL');
    expect(gu.pendingLocal).toBe('આરવ પટેલ');
  });

  it('spells only the first name in the read-back, and every word when asked', () => {
    const o = say(run(birthFields(), 'B 2019 04821', 'yes'), 'Aarav Patel');
    expect(texts(o)).toBe('I heard A-A-R-A-V, Aarav Patel. Correct?');
    expect(texts(o)).not.toMatch(/A, A, R/);
    const o2 = say(o.session, 'spell it');
    expect(texts(o2)).toMatch(/A, A, R, A, V/);
    expect(o2.session.pending).toBe('Aarav Patel');
  });

  it('takes a correction at the read-back: "no, it is ...", a bare new name, or the edit boxes', () => {
    const at = run(birthFields(), 'B 2019 04821', 'yes', 'Arav Patel');
    expect(say(at, 'no, it is Aarav Patel').session.pending).toBe('it is Aarav Patel'.replace('it is ', ''));
    expect(say(at, 'Aarav Patel').session.pending).toBe('Aarav Patel');
    expect(say(at, 'no').session.awaiting).toBe('confirm'); // "Which part is wrong?": the name is kept
    expect(run(at, 'no', 'no').awaiting).toBe('value'); // a second no asks for the whole name again
    const set = step(at, { intent: 'set', text: '', local: 'આરવ પટેલ', latin: 'AARAV PATEL' } as Interp).session;
    expect(set.awaiting).toBe('confirm');
    expect(set.pendingLocal).toBe('આરવ પટેલ');
    expect(set.pendingLatin).toBe('AARAV PATEL');
  });

  it('shows both spellings in the summary row', () => {
    const s = run(birthFields(), 'B 2019 04821', 'yes', 'Aarav Patel', 'yes');
    const f = skillOf(s)!.fields[1];
    expect(rowDisplay(s, f)).toBe('આરવ પટેલ · AARAV PATEL');
  });
});

describe('ask anything, any time', () => {
  it('answers a question about the papers in the middle of a field and then asks the field again', () => {
    const s = birthFields();
    const o = say(s, 'what documents do I need to bring?');
    expect(texts(o)).toMatch(/old certificate/i);
    expect(texts(o)).toMatch(/Say the child's name|registration|number/i);
    expect(o.session.fieldIdx).toBe(s.fieldIdx);
    expect(o.session.step).toBe('FIELDS');
  });

  it('never invents an answer: fees, time and addresses go to the employee', () => {
    for (const q of ['how much is the fee?', 'how many days will it take?', 'kitna paisa lagega?', 'ફી કેટલી છે?', 'कितने दिन लगेंगे?']) {
      expect(saidAsWritten(matchFaq(q) ?? ''), q).toBe(true);
      expect(texts(say(birthFields(), q)), q).toMatch(/ask the employee|કર્મચારીને પૂછો|कर्मचारी से पूछें/i);
    }
    expect(texts(say(birthFields(), 'where is the office?'))).toMatch(/ask the employee/i);
  });

  it('answers privacy and "is this real" questions', () => {
    expect(texts(say(birthFields(), 'is my data safe?'))).toMatch(/counter staff alone, and deleted within 24 hours/i);
    expect(texts(say(birthFields(), 'is this an official form?'))).toMatch(/demo/i);
  });

  it('answers in the chosen language', () => {
    const o = say(run(newSession('gu'), 'જન્મ પ્રમાણપત્રમાં નામ સુધારો', 'હા', 'હા', 'હા', 'ના', 'હા'), 'ફી કેટલી છે?');
    expect(o.say[0].text).toMatch(/કર્મચારી/);
    const hi = say(run(newSession('hi'), 'birth certificate name change', 'yes', 'yes', 'yes', 'no', 'yes'), 'कितना खर्च होगा');
    expect(hi.say[0].text).toMatch(/कर्मचारी/);
  });

  it('can be asked before choosing any service, and names the service it was asked about', () => {
    const o = say(newSession('en'), 'what documents are needed for an income certificate?');
    expect(texts(o)).toMatch(/Address proof/);
    expect(o.session.step).toBe('WELCOME');
  });

  it('does not treat a name as a question', () => {
    const s = run(birthFields(), 'B 2019 04821', 'yes');
    expect(say(s, 'Rudra Shah').session.pending).toBe('Rudra Shah');
  });
});

describe('services', () => {
  it('lists what it can help with instead of forcing the first service', () => {
    const o = say(newSession('en'), 'I want a driving licence');
    expect(o.session.step).toBe('WELCOME');
    expect(o.session.skillId).toBeNull();
    expect(texts(o)).toMatch(/Birth certificate/);
    expect(texts(o)).toMatch(/Income certificate/);
  });

  it('runs a second service end to end', () => {
    let s = run(newSession('en'), 'I need an income certificate', 'yes', 'yes');
    expect(s.step).toBe('DOCS');
    s = run(s, 'yes');
    expect(s.step).toBe('FIELDS');
    s = run(s, 'Meera Shah', 'yes', 'one lakh twenty thousand', 'yes', 'for scholarship', 'yes');
    expect(s.step).toBe('REVIEW');
    expect(s.answers.annual_income.value).toBe('120000');
    expect(s.answers.purpose.value).toBe('scholarship');
    expect(skillOf(s)!.id).toBe('income-certificate');
  });

  it('reads amounts in Indian ways', () => {
    expect(parseAmount('1,20,000')).toBe('120000');
    expect(parseAmount('1.2 lakh')).toBe('120000');
    expect(parseAmount('50 hazaar')).toBe('50000');
    expect(parseAmount('બે લાખ')).toBe('200000');
    expect(parseAmount('दो लाख पचास हज़ार')).toBe('250000');
    expect(parseAmount('no idea')).toBeNull();
    expect(groupIndian('120000')).toBe('1,20,000');
  });
});

describe('values given early', () => {
  it('remembers a date said with the name, and reads it back when its turn comes', () => {
    let s = run(birthFields(), 'B 2019 04821', 'yes');
    const o = say(s, 'Aarav Patel born 15 August 2019');
    expect(o.session.pending).toBe('Aarav Patel');
    expect(o.session.prefill.dob?.value).toBe('2019-08-15');
    s = say(o.session, 'yes').session;
    expect(s.fieldIdx).toBe(2);
    expect(s.awaiting).toBe('confirm');
    expect(s.pending).toBe('2019-08-15');
    s = say(s, 'yes').session;
    expect(s.step).toBe('REVIEW');
  });

  it('uses values a model found in the same sentence, after checking them with the parsers', () => {
    const s = birthFields();
    const o = step(s, { intent: 'value', text: 'B 2019 04821 and born 15 August 2019', value: 'B 2019 04821', fields: { dob: '15 August 2019', correct_name: 'Aarav Patel' } });
    expect(o.session.pending).toBe('B/2019/04821');
    expect(o.session.prefill.dob?.value).toBe('2019-08-15');
    expect(o.session.prefill.correct_name?.value).toBe('Aarav Patel');
    const bad = step(s, { intent: 'value', text: 'B 2019 04821', value: 'B 2019 04821', fields: { dob: '31 February 2019' } });
    expect(bad.session.prefill.dob).toBeUndefined();
  });
});

describe('questions about a field or a paper are answered, in every step and language', () => {
  const incomeDocs = (lang: 'en' | 'gu' | 'hi' = 'en') => run(newSession(lang), 'income certificate', 'yes', 'yes');

  it('explains a paper in the papers step, and changes nothing', () => {
    const s = birthDocs();
    for (const q of ['where do I get the old certificate', 'purana certificate kahan se milega', 'why do you need aadhaar', 'parent id kya hota hai']) {
      const o = say(s, q);
      expect(texts(o), q).not.toMatch(/verified information|ask the employee at the counter\.$/i);
      expect(o.session.docs, q).toEqual({});
      expect(o.session.step, q).toBe('DOCS');
      expect(o.say.length, q).toBeGreaterThan(1); // the answer, then the papers question again
    }
    expect(texts(say(s, 'where do I get the old certificate'))).toMatch(/registered/);
    expect(texts(say(s, 'why do you need aadhaar'))).toMatch(/spelling/);
  });

  it('explains the field on screen, with Hinglish and Devanagari wording', () => {
    const s = birthFields();
    expect(s.step).toBe('FIELDS');
    for (const q of ['kya hota hai', 'yeh kya hai', 'what is this']) expect(texts(say(s, q)), q).toMatch(/registration number/i);
    expect(texts(say(s, 'why do you need this'))).toMatch(/old record/);
    expect(texts(say(s, 'registration number kahan dikhega'))).toMatch(/top of the old certificate/);
    expect(texts(say(birthFields('hi'), 'ye number kahan milega'))).toMatch(/B\/2019\/04821/);
    expect(say(s, 'kya hota hai').session.answers).toEqual({});
  });

  it('answers about another field or a paper while a different field is asked', () => {
    const s = birthFields();
    expect(texts(say(s, 'name kahan milega'))).toMatch(/Aadhaar/);
    expect(texts(say(s, 'where do I get aadhaar'))).toMatch(/Aadhaar/);
    expect(say(s, 'name kahan milega').session.fieldIdx).toBe(s.fieldIdx);
  });

  it('works for the second service and in Gujarati and Hindi', () => {
    expect(texts(say(incomeDocs(), 'why do you need address proof'))).toMatch(/live in the area/);
    expect(texts(say(incomeDocs('hi'), 'आय का प्रमाण कहाँ से मिलेगा'))).toMatch(/वेतन पर्ची/);
    expect(texts(say(incomeDocs('gu'), 'આવકનો પુરાવો ક્યાંથી મળશે'))).toMatch(/પગાર સ્લિપ/);
    expect(texts(say(birthFields('hi'), 'यह क्या है'))).toMatch(/पंजीकरण/);
  });

  it('does not mistake answers for questions', () => {
    expect(say(birthDocs(), 'I have aadhaar and ID but not the old certificate').session.docs).toEqual({ child_aadhaar: true, parent_id: true, old_certificate: false });
    expect(say(birthFields(), 'B/2019/04821').session.awaiting).toBe('confirm');
  });
});
