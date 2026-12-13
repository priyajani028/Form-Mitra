import { describe, expect, it } from 'vitest';
import { localInterpret } from '../lib/intents';
import { expectsYesNo, newSession, promptFor, skillOf, step } from '../lib/engine';
import { citableFaq, COUNTER_FAQ, FAQ_IDS, faqSays, matchFaq, saidAsWritten } from '../lib/faq';
import { getSkill } from '../lib/skills';
import { t } from '../lib/i18n';
import { interpretTurn, prepareTurn, type ModelDeps, type ModelReply } from '../lib/turn';
import type { CheckInId, FaqId, Interp, Lang, Out, Session } from '../lib/types';

/**
 * "There can be any question in between; we answer it in the flow." A question at any step is answered, then the question
 * that was waiting is asked again with nothing changed; an answer and a question in one sentence are both handled.
 */

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const keys = (o: Out) => o.say.map((x) => x.key);

const birth = getSkill('birth-cert-name-correction')!;
const passing = (g: { pass: boolean }) => (g.pass ? 'yes' : 'no');
const failing = (g: { pass: boolean }) => (g.pass ? 'no' : 'yes');
const atRequest = (lang: Lang = 'en') => run(newSession(lang), 'birth certificate name change');
const atGate = (k: number, lang: Lang = 'en') => run(atRequest(lang), 'yes', ...birth.gates.slice(0, k).map(passing));
const atDocs = (lang: Lang = 'en') => run(atGate(0, lang), ...birth.gates.map(passing));
const atRegNo = (lang: Lang = 'en') => run(atDocs(lang), 'yes');
const atName = (lang: Lang = 'en') => run(atRegNo(lang), 'B 2019 04821', 'yes');
const atDob = (lang: Lang = 'en') => run(atName(lang), 'Aarav Patel', 'yes');
const atReview = (lang: Lang = 'en') => run(atDob(lang), '15 August 2019', 'yes');
const income = (lang: Lang = 'en') => run(newSession(lang), 'income certificate', 'yes', 'yes', 'yes');
const atAmount = (lang: Lang = 'en') => run(income(lang), 'Meera Shah', 'yes');
const atPurpose = (lang: Lang = 'en') => run(atAmount(lang), 'one lakh', 'yes');

/** Every place a person can be, and what is asked again there after an answer. */
const PLACES: [string, (lang?: Lang) => Session, (s: Session) => string[]][] = [
  ['the start', (l = 'en') => newSession(l), () => ['faq.ask_form']],
  ['the start, with forms offered', (l = 'en') => run(newSession(l), 'birth certificate'), () => ['catalogue.which']],
  ['the form question', atRequest, (s) => keys({ say: promptFor(s) } as Out)],
  ...birth.gates.map((g, k): [string, (lang?: Lang) => Session, (s: Session) => string[]] => [`rule question ${g.id}`, (l) => atGate(k, l), (s) => [s.step === 'GATES' ? birth.gates[k].askKey : '']]),
  ['stopped at a failed rule', (l) => run(atGate(0, l), failing(birth.gates[0])), () => [birth.gates[0].failKey, 'gate.handoff']],
  ['the papers (all)', atDocs, () => ['docs.ask']],
  ['the papers (which)', (l) => run(atDocs(l), 'I have only two'), () => ['docs.which']],
  ['the papers (the rest)', (l) => run(atDocs(l), 'I do not have my ID', 'no'), () => ['docs.rest']],
  // The old certificate first: the form cannot be filled without it, and its question says so.
  ['the papers (one by one)', (l) => run(atDocs(l), 'no', 'no'), () => ['doc.one.ask_must']],
  ['the registration number', atRegNo, () => ['field.reg_no.ask']],
  ['the name', atName, () => ['field.correct_name.ask']],
  ['the date of birth', atDob, () => ['field.dob.ask']],
  ['the amount', atAmount, () => ['field.income.ask']],
  ['the purpose', atPurpose, () => ['field.purpose.ask']],
  ['a number read back', (l) => run(atRegNo(l), 'B 2019 04821'), () => ['readback.regno']],
  ['a name read back', (l) => run(atName(l), 'Rudra Patel'), () => ['readback.person_name']],
  ['a date read back', (l) => run(atDob(l), '15 August 2019'), () => ['readback.date']],
  ['the which-part picker', (l) => run(atName(l), 'Rudra Patel', 'no'), () => ['fix.which']],
  ['the review', atReview, () => ['review.done']],
  ['after printing', (l) => run(atReview(l), 'yes'), () => []],
];

describe('a question at any step is answered, then the same question is asked again (offline)', () => {
  for (const [where, at, again] of PLACES) {
    it(`at ${where}`, () => {
      const s = at();
      expect(s.step === 'WELCOME', where).toBe(where.startsWith('the start'));
      for (const [text, faq] of [['is my data safe?', 'faq.privacy'], ['how much is the fee?', 'faq.fees'], ['how long will it take?', 'faq.time']] as const) {
        const o = say(s, text);
        expect(o.session, `${where}: ${text}`).toEqual(s);
        expect(keys(o), `${where}: ${text}`).toEqual([faq, ...again(s)]);
      }
    });
  }

  it('in Gujarati and Hindi too', () => {
    for (const [where, at, again] of PLACES) {
      const gu = at('gu');
      const hi = at('hi');
      expect(keys(say(gu, 'ફી કેટલી છે?')), where).toEqual(['faq.fees', ...again(gu)]);
      expect(say(gu, 'મારો ડેટા સુરક્ષિત છે?').session, where).toEqual(gu);
      expect(keys(say(hi, 'कितने दिन लगेंगे?')), where).toEqual(['faq.time', ...again(hi)]);
      expect(say(hi, 'मेरा डेटा सुरक्षित है?').session, where).toEqual(hi);
    }
  });

  it('a question about the form itself gets its help, and still changes nothing', () => {
    for (const [where, at] of PLACES.filter(([w]) => !w.startsWith('the start') && w !== 'after printing')) {
      const s = at();
      const o = say(s, 'why do you need this?');
      expect(o.session, where).toEqual(s);
      expect(o.say.length, where).toBeGreaterThan(1);
    }
    expect(keys(say(atRequest(), 'what is this?'))).toEqual(['svc.birth_correction.desc', 'request.confirm']);
  });
});

/** A fake /api/interpret answering with `reply`. */
function server(reply: Partial<ModelReply>): ModelDeps {
  const none: ModelReply = { intent: 'unknown', value: '', fields: {}, docs: {}, service: '', choices: [], faq: '', answer: '', sources: [], ack: '', confidence: 0.95 };
  return { enabled: true, timeoutMs: 50, fetch: async () => Response.json({ ...none, ...reply }) };
}
async function viaModel(s: Session, text: string, reply: Partial<ModelReply>): Promise<Out> {
  const p = prepareTurn(s, text, { source: 'voice' });
  const r = await interpretTurn(s, p, server(reply));
  expect(r.via, text).toBe('llm');
  return step(s, r.interp);
}

describe('a question at any step is answered, then the same question is asked again (with a model)', () => {
  const answer = 'Your answers stay only in this browser tab.';
  for (const [where, at, again] of PLACES) {
    it(`at ${where}`, async () => {
      const s = at();
      const prepared = await viaModel(s, 'is my data safe?', { intent: 'question', faq: 'privacy' });
      expect(prepared.session, where).toEqual(s);
      expect(keys(prepared), where).toEqual(['faq.privacy', ...again(s)]);
      const written = await viaModel(s, 'is my data safe?', { intent: 'question', faq: 'privacy', answer, sources: ['faq.privacy'] });
      expect(written.say[0], where).toEqual({ key: 'answer', text: answer, fixed: false });
      expect(keys(written).slice(1), where).toEqual(again(s));
      // Only the counter knows the fee: the prepared line, never the model's words.
      const fee = await viaModel(s, 'how much is the fee?', { intent: 'question', faq: 'fees', answer: 'It is free.', sources: ['faq.next'] });
      expect(keys(fee), where).toEqual(['faq.fees', ...again(s)]);
      expect(fee.session, where).toEqual(s);
    });
  }
});

describe('an answer and a question in one sentence: both are handled (offline)', () => {
  it('"yes, but why do you need it?" at a rule question answers the rule and explains it', () => {
    const s = atGate(0);
    const o = say(s, 'yes, but why do you need it?');
    expect(o.session).toEqual(say(s, 'yes').session);
    expect(keys(o)).toEqual(['help.why.gate', birth.gates[1].askKey]);
  });

  it('in Gujarati and Hindi, with or without a comma', () => {
    const gu = atGate(0, 'gu');
    expect(say(gu, 'હા, પણ આ કેમ જોઈએ?').session).toEqual(say(gu, 'હા').session);
    expect(keys(say(gu, 'હા, પણ આ કેમ જોઈએ?'))[0]).toBe('help.why.gate');
    const hi = atGate(0, 'hi');
    expect(keys(say(hi, 'हाँ, लेकिन यह क्यों चाहिए?'))).toEqual(['help.why.gate', birth.gates[1].askKey]);
    const r = atRequest('hi');
    expect(say(r, 'haan kitne din lagenge').session.step).toBe('GATES');
    expect(keys(say(r, 'haan kitne din lagenge'))[0]).toBe('faq.time');
  });

  it('"B 2019 04821 — where is this on the paper?" reads the number back and says where it is', () => {
    const o = say(atRegNo(), 'B 2019 04821 — where is this on the paper?');
    expect(o.session.pending).toBe('B/2019/04821');
    expect(keys(o)).toEqual(['help.where.reg_no', 'readback.regno']);
  });

  it('"Rudra Patel, is my data safe?" reads the name back and answers about the data', () => {
    const o = say(atName(), 'Rudra Patel, is my data safe?');
    expect(o.session.pending).toBe('Rudra Patel');
    expect(keys(o)).toEqual(['faq.privacy', 'readback.person_name']);
    expect(say(atAmount(), '1,20,000, kyon chahiye?').session.pending).toBe('120000');
    expect(say(atPurpose(), 'scholarship, is my data safe?').session.pending).toBe('scholarship');
  });

  it('confirms a read-back and answers about the field just confirmed, before the next question', () => {
    const o = say(run(atName(), 'Rudra Patel'), 'yes, but why do you need it?');
    expect(o.session.answers.correct_name).toMatchObject({ value: 'Rudra Patel', confirmed: true });
    expect(keys(o)).toEqual(['help.why.correct_name', 'field.dob.ask']);
  });

  it('notes a paper and answers about that paper', () => {
    const o = say(atDocs('hi'), 'आधार नहीं है, कहाँ से मिलेगा?');
    expect(o.session.docs).toEqual({ child_aadhaar: false });
    expect(keys(o)[0]).toBe('doc.where.child_aadhaar');
    const both = say(atDocs(), 'I have aadhaar, but where do I get the old certificate?');
    expect(both.session.docs).toEqual({ child_aadhaar: true });
    expect(keys(both)[0]).toBe('doc.where.old_certificate');
  });

  it('chooses a form and answers about it; prints and says what happens next', () => {
    const o = say(newSession('en'), 'I need an income certificate, how long does it take?');
    expect(o.session).toMatchObject({ step: 'REQUEST', skillId: 'income-certificate' });
    expect(keys(o)[0]).toBe('faq.time');
    const p = say(atReview(), 'yes, what happens next?');
    expect(p.session.step).toBe('PRINT');
    expect(keys(p)[0]).toBe('faq.next');
  });

  it('keeps the value in Gujarati, and when a full stop splits the sentence', () => {
    for (const [at, text, value, why] of [
      [() => atName('gu'), 'આરવ પટેલ, પણ આ શા માટે?', 'આરવ પટેલ', 'help.why.correct_name'],
      [() => atName('gu'), 'આરવ પટેલ, આ શા માટે જોઈએ?', 'આરવ પટેલ', 'help.why.correct_name'],
      [() => atName('gu'), 'આરવ પટેલ. આ કેમ જોઈએ?', 'આરવ પટેલ', 'help.why.correct_name'],
      [() => atName(), 'Aarav Patel. Why is it needed?', 'Aarav Patel', 'help.why.correct_name'],
      [() => atDob('gu'), '15 ઓગસ્ટ 2019, પણ આ શા માટે?', '2019-08-15', 'help.why.dob'],
    ] as const) {
      const o = say(at(), text);
      expect(o.session.pending, text).toBe(value);
      expect(keys(o)[0], text).toBe(why);
      expect(keys(o)[1], text).toMatch(/^readback\./);
    }
    // A full stop after an initial or a digit does not split.
    expect(say(atName(), 'R. K. Patel').session.pending).toBe('R. K. Patel');
    expect(localInterpret('R. K. Patel, why?', ctxOf(atName()))).toMatchObject({ intent: 'value', text: 'R. K. Patel', extra: { intent: 'why' } });
  });

  it('does not split what is one answer or one question', () => {
    expect(say(atDocs(), 'I have aadhaar and ID but not the old certificate').session.docs).toEqual({ child_aadhaar: true, parent_id: true, old_certificate: false });
    expect(localInterpret('okay, what is this?', ctxOf(atName())).extra).toBeUndefined();
    expect(localInterpret('આધાર પણ જોઈએ?', ctxOf(atDocs('gu'))).intent).toBe('question');
    expect(say(atAmount(), '1,20,000').session.pending).toBe('120000');
    expect(localInterpret('yes that is what I said', ctxOf(run(atName(), 'Rudra Patel')))).toMatchObject({ intent: 'yes' });
  });
});

describe('an answer and a question in one sentence: the model\'s extra (contract C6)', () => {
  it('handles the answer and says the question\'s answer first, after the acknowledgement', () => {
    const s = atName();
    const i: Interp = { intent: 'value', text: 'Rudra Patel, is my data safe?', value: 'Rudra Patel', ack: 'got_it', extra: { intent: 'question', faq: 'privacy' } };
    const o = step(s, i);
    expect(o.session.pending).toBe('Rudra Patel');
    expect(keys(o)).toEqual(['ack.got_it', 'faq.privacy', 'readback.person_name']);
  });

  it('uses the model\'s checked answer, except for a question only the counter can answer', () => {
    const s = atGate(0);
    const why = 'This checks that this centre can do the correction.';
    const o = step(s, { intent: 'yes', text: 'yes, but why?', extra: { intent: 'why', answer: why, sources: ['help.why.gate'] } });
    expect(o.say[0]).toEqual({ key: 'answer', text: why, fixed: false });
    expect(o.session.gateIdx).toBe(1);
    const fee = step(s, { intent: 'yes', text: 'yes, is it free?', extra: { intent: 'question', faq: 'fees', answer: 'It is free.', sources: ['faq.next'] } });
    expect(keys(fee)).toEqual(['faq.fees', birth.gates[1].askKey]);
  });

  it('is ignored when the sentence hid a private number, or the main label is already a question', () => {
    const s = atName();
    expect(keys(step(s, { intent: 'value', text: 'x', masked: true, extra: { intent: 'question', faq: 'privacy' } }))).not.toContain('faq.privacy');
    expect(keys(step(s, { intent: 'question', text: 'is it safe?', faq: 'privacy', extra: { intent: 'question', faq: 'privacy' } }))).toEqual(['faq.privacy', 'field.correct_name.ask']);
  });

  it('takes the model\'s question part when its label is used', async () => {
    const o = await viaModel(atGate(0), 'yes, but why do you need it?', { intent: 'yes', extra: { intent: 'why' } } as Partial<ModelReply>);
    expect(keys(o)).toEqual(['help.why.gate', birth.gates[1].askKey]);
  });
});

describe('a question at a value prompt is never kept as the value', () => {
  it('offline, in every language', () => {
    for (const [at, text] of [[atName, 'kyon chahiye?'], [() => atName('gu'), 'આ શું છે?'], [atName, 'naam kyon chahiye'], [atName, 'is my data safe'], [() => atName('hi'), 'यह क्या है?'], [atPurpose, 'isme kya likhu']] as const) {
      const s = at();
      const o = say(s, text);
      expect(o.session, text).toEqual(s);
      expect(o.session.pending, text).toBeNull();
      expect(o.say.length, text).toBe(2);
    }
  });

  it('even when a model labels it a value', async () => {
    for (const [at, text] of [[atName, 'kyon chahiye?'], [atName, 'આ શું છે?'], [atPurpose, 'ye kya hai'], [atName, 'is my data safe']] as const) {
      const s = at();
      const o = await viaModel(s, text, { intent: 'value', value: text });
      expect(o.session.pending, text).toBeNull();
      expect(o.session, text).toEqual(s);
    }
  });

  it('while names and values that only look like questions are kept', async () => {
    expect(say(atName(), 'Aarav Patel?').session.pending).toBe('Aarav Patel');
    expect(say(atName(), 'Kahaan Patel').session.pending).toBe('Kahaan Patel');
    expect((await viaModel(atName(), 'Kahaan Patel', { intent: 'value', value: 'Kahaan Patel' })).session.pending).toBe('Kahaan Patel');
    expect(say(atDob(), 'May 15 2019').session.pending).toBe('2019-05-15');
  });
});

describe('a question that holds a yes or no is not taken as the answer', () => {
  it('at a rule question, the form question, the papers and a read-back', () => {
    for (const text of ['Can I apply if the name is wrong?', 'what if I say no?', 'what if I make a mistake?']) {
      const s = atGate(0);
      expect(say(s, text).session, text).toEqual(s);
    }
    expect(keys(say(atRequest(), 'is it free?'))).toEqual(['faq.fees', 'request.confirm']);
    expect(say(atDocs(), 'do I need the Aadhaar?').session.docs).toEqual({});
    const rb = run(atRegNo(), 'B 2019 04821');
    expect(say(rb, 'what if it is wrong?').session).toEqual(rb);
    expect(keys(say(rb, 'what if it is wrong?'))[0]).toBe('faq.mistake');
  });

  it('while requests put as questions stay requests', () => {
    expect(say(atReview(), 'can I change the name?').session).toMatchObject({ step: 'FIELDS', edit: { field: expect.any(String) } });
    expect(say(run(atGate(0), failing(birth.gates[0])), 'galat').session.blocked).toBe(false);
  });
});

describe('the prepared answers for what people ask at a civic centre', () => {
  const asked: Record<Exclude<FaqId, 'unknown' | 'services' | CheckInId>, string[]> = {
    fees: ['how much is the fee?', 'kitna paisa lagega?', 'ફી કેટલી છે?', 'इसकी फीस कितनी है?', 'is it free?'],
    time: ['how long will it take?', 'kitne din lagenge', 'કેટલા દિવસ લાગશે?', 'कब तक मिलेगा?', 'certificate kab milega'],
    hours: ['what are the office timings?', 'is it open on sunday?', 'ઓફિસ ક્યારે ખુલે છે?', 'दफ्तर कितने बजे खुलता है?'],
    place: ['where do I go?', 'which office should I go to?', 'ક્યાં જવાનું છે?', 'कहाँ जमा करना है?', 'office ka address kya hai'],
    status: ['what is the status of my application?', 'how do I track it?', 'મારી અરજીનું શું થયું?', 'मेरे आवेदन का क्या हुआ?'],
    online: ['can I do this online?', 'ઓનલાઇન થઈ શકે?', 'क्या घर से कर सकते हैं?', 'website par ho jayega?'],
    proxy: ['can someone else come for me?', 'मेरी जगह कोई और आ सकता है?', 'મારા બદલે બીજું કોઈ આવી શકે?', 'can a family member submit it?'],
    mistake: ['what if I make a mistake?', 'गलती हो गई तो?', 'ભૂલ થાય તો શું?', 'galat bol diya to kya hoga'],
    how: ['how do I fill this?', 'kaise bharna hai?', 'આ કેવી રીતે ભરવું?', 'यह कैसे भरें?'],
    privacy: ['is my data safe?', 'मेरा डेटा सुरक्षित है?', 'મારો ડેટા સુરક્ષિત છે?', 'who will see my details?'],
    official: ['is this an official form?', 'क्या यह असली फॉर्म है?', 'આ સત્તાવાર ફોર્મ છે?'],
    capability: ['who are you?', 'आप कौन हैं?', 'તમે કોણ છો?', 'are you a robot?'],
    eligibility: ['who can apply?', 'can I apply?', 'शर्त क्या है?', 'કોણ કરી શકે?'],
    next: ['what happens next?', 'after printing what do I do?', 'आगे क्या होगा?', 'પછી શું કરવાનું?'],
    docs: ['which papers do I need?', 'क्या लाना है?', 'કયા કાગળ જોઈએ?', 'what documents to bring'],
    off_topic: ['what is the weather today?', 'tell me a joke', 'आज मौसम कैसा है?', 'प्रधानमंत्री कौन है?', 'ક્રિકેટનો સ્કોર શું છે?', 'આજે હવામાન કેવું છે?'],
  };

  it('picks the right one in Gujarati, Hindi, English and Hinglish', () => {
    for (const [id, lines] of Object.entries(asked)) for (const line of lines) expect(matchFaq(line), line).toBe(id);
    // A question about nothing prepared, but not off the forms: for the employee.
    expect(matchFaq('what is the capital of France?')).toBe('unknown');
    expect(matchFaq('Aarav Patel')).toBeNull();
  });

  it('never invents a fee, a time, hours or a rule: those are said as written and send the person to the employee', () => {
    const counter: Record<Lang, RegExp> = { en: /employee|counter/i, gu: /કર્મચારી|કાઉન્ટર/, hi: /कर्मचारी|काउंटर/ };
    for (const lang of ['gu', 'hi', 'en'] as Lang[]) {
      for (const id of COUNTER_FAQ) {
        expect(saidAsWritten(id)).toBe(true);
        for (const line of faqSays(lang, birth, id)) {
          expect(line.text, `${lang}:${id}`).toMatch(counter[lang]);
          expect(line.text, `${lang}:${id}`).not.toMatch(/[0-9૦-૯०-९]/);
        }
      }
      // The privacy answer says "5 minutes"; the rule questions listed by the eligibility answer may hold an age.
      for (const id of FAQ_IDS.filter((x) => x !== 'privacy' && x !== 'eligibility')) for (const line of faqSays(lang, birth, id)) expect(line.text, `${lang}:${id}`).not.toMatch(/[0-9૦-૯०-९]/);
    }
  });

  it('names the office that handles the chosen form, and asks which form when there is none', () => {
    expect(faqSays('en', getSkill('income-certificate'), 'place')[0].text).toContain(t('en', 'office.jan_seva_kendra'));
    expect(faqSays('en', birth, 'place')[0].text).toContain(t('en', 'office.civic_centre'));
    expect(keys(say(newSession('en'), 'where do I go?'))).toEqual(['faq.place.none']);
  });

  it('offers a model only the answers about the form and the app, filled in', () => {
    const cited = citableFaq('en', birth).map((x) => x.key);
    expect(cited).toEqual(expect.arrayContaining(['faq.docs', 'faq.eligibility', 'faq.next', 'faq.privacy', 'faq.official', 'faq.capability', 'faq.how', 'faq.mistake']));
    for (const id of COUNTER_FAQ) expect(cited).not.toContain(`faq.${id}`);
    expect(citableFaq('en', null).map((x) => x.key)).not.toContain('faq.docs');
    expect(citableFaq('en', birth).find((x) => x.key === 'faq.docs')!.text).toContain(t('en', 'doc.child_aadhaar'));
  });

  it('speaks for Mitra without a gendered first person in Hindi and Gujarati', () => {
    for (const id of FAQ_IDS) {
      for (const line of faqSays('hi', birth, id).filter((x) => x.key.startsWith('faq.'))) expect(line.text, id).not.toMatch(/(?:ता|ती) (?:हूँ|हूं)|ूँगा|ूँगी|ूंगा|ूंगी|रहा हूँ|रही हूँ/);
      for (const line of faqSays('gu', birth, id).filter((x) => x.key.startsWith('faq.'))) expect(line.text, id).not.toMatch(/પૂછતો|પૂછતી|રહ્યો છું|રહી છું|ગયો છું|ગઈ છું|શકતો|શકતી/);
    }
  });
});
