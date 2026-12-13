import { describe, expect, it } from 'vitest';
import { localInterpret } from '../lib/intents';
import { askedAgain, currentField, expectsYesNo, newSession, promptFor, skillOf, step } from '../lib/engine';
import { aboutHearing, checkIn, notUnderstood, waitOpener } from '../lib/checkin';
import { CHECKIN_FAQ, FAQ_IDS, citableFaq, matchFaq, saidAsWritten } from '../lib/faq';
import { getSkill } from '../lib/skills';
import { t } from '../lib/i18n';
import { buildSystemPrompt } from '../lib/adapters/prompt';
import { sanitize } from '../lib/adapters/sanitize';
import { sourcesFor } from '../lib/adapters/citableTexts';
import { interpretTurn, prepareTurn, type ModelDeps, type ModelReply } from '../lib/turn';
import { afterSpeech } from '../lib/typing';
import { openPaper, paperAfterTurn } from '../components/PaperPanel';
import { parseByType } from '../lib/parsers';
import type { CheckInId, Lang, Out, Session } from '../lib/types';

/**
 * Check-ins said to Mitra herself (lib/checkin.ts): "can you hear me?", "are you there?", "samjha?", "thank you", "what is
 * your name?", "how are you?", "I can't hear you", "ek minute". At every step: a short prepared line, then the question
 * that was waiting, with nothing changed. "Wait" says only its line, and Mitra stops listening until the mic is tapped.
 */

const ctxOf = (s: Session) => ({
  step: s.step,
  expectYesNo: expectsYesNo(s),
  inField: s.step === 'FIELDS' && s.awaiting === 'value',
  skill: skillOf(s),
  nameField: s.step === 'FIELDS' && currentField(s)?.type === 'person_name',
});
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const keys = (o: Out) => o.say.map((x) => x.key);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');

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
/** The papers step of the income certificate, with what may be brought instead of the address proof on offer. */
const atAltOffer = (lang: Lang = 'en'): Session => {
  let s = step(newSession(lang), { intent: 'service', text: '', value: 'income-certificate' }).session;
  s = step(s, { intent: 'yes', text: 'yes' }).session;
  for (const g of getSkill('income-certificate')!.gates) s = step(s, { intent: g.pass ? 'yes' : 'no', text: '' }).session;
  return step(s, { intent: 'doc', text: '', docs: { address_proof: false } }).session;
};

/** Every place a person can be. */
const PLACES: [string, (lang?: Lang) => Session][] = [
  ['the start', (l = 'en') => newSession(l)],
  ['the start, with forms offered', (l = 'en') => run(newSession(l), 'birth certificate')],
  ['the form question', atRequest],
  ['a rule question', (l) => atGate(1, l)],
  ['stopped at a failed rule', (l) => run(atGate(0, l), failing(birth.gates[0]))],
  ['the papers', atDocs],
  ['the papers (which)', (l) => run(atDocs(l), 'I have only two')],
  ['the papers, alternatives on offer', atAltOffer],
  ['the registration number', atRegNo],
  ['the name', atName],
  ['the date of birth', atDob],
  ['the amount', atAmount],
  ['the purpose (free text)', atPurpose],
  ['a number read back', (l) => run(atRegNo(l), 'B 2019 04821')],
  ['a name read back', (l) => run(atName(l), 'Rudra Patel')],
  ['the which-part picker', (l) => run(atName(l), 'Rudra Patel', 'no')],
  ['the review', atReview],
];

/** One way to say each check-in in each language (Latin-script Hindi and Gujarati included). */
const SAID: Record<CheckInId, string[]> = {
  hear_me: ['can you hear me?', 'meri awaaz aa rahi hai kya?', 'aap mujhe sun rahe ho?', 'mari avaj aave che?', 'tame mane sambhlo cho?', 'is my voice coming?', 'awaaz aa rahi hai?', 'मेरी आवाज़ आ रही है क्या?', 'મારો અવાજ આવે છે?'],
  cant_hear: ["I can't hear you", 'speak louder', 'awaaz kam hai', 'zor se bolo', 'आवाज़ कम है', 'અવાજ ઓછો છે', 'kai sambhlatu nathi'],
  are_you_there: ['hello?', 'are you there?', 'Mitra?', 'kya aap wahan ho?', 'koi hai?', 'તમે છો?', 'kahan gaye?'],
  hello: ['namaste', 'नमस्ते', 'નમસ્તે', 'good morning'],
  understood: ['samjha?', 'samajh aaya?', 'did you get that?', 'સમજાયું?', 'समझे?'],
  thanks: ['thank you', 'dhanyavad', 'shukriya', 'aabhar', 'धन्यवाद', 'આભાર'],
  your_name: ['what is your name?', 'tamaru naam shu che?', 'आपका नाम क्या है?', 'તમારું નામ શું છે?'],
  how_are_you: ['how are you?', 'kem cho', 'aap kaise ho?', 'કેમ છો?', 'आप कैसे हैं?'],
  wait: ['ek minute', 'ruko', 'wait', 'one second', 'hold on', 'एक मिनट', 'થોભો', 'એક મિનિટ', 'thoda ruko'],
};

describe('the words of a check-in', () => {
  it('knows each kind in Gujarati, Hindi and English, in their own scripts and in Latin letters', () => {
    for (const [id, lines] of Object.entries(SAID)) for (const line of lines) expect(checkIn(line), line).toBe(id);
  });

  it('is only ever the whole sentence: any other word makes it something else', () => {
    // "Ek vaar fari bolo" is "say it once more", not "wait a while" ("thodi vaar"): the repeat command, as before.
    expect(checkIn('ek vaar fari bolo')).toBeNull();
    expect(localInterpret('ek vaar fari bolo', ctxOf(atGate(0))).intent).toBe('repeat');
    expect(checkIn('thodi vaar')).toBe('wait');
    expect(checkIn('thodi der ruko')).toBe('wait');
    for (const line of ['Rudra Patel', 'Ananya Mitra', 'सुनील पटेल', 'school admission', 'is it free?', 'where do I go?', 'talk to someone', 'can I do this online?', 'do hi hain', 'second', 'second word', 'yes', 'no', 'ok', 'got it', "thank you, that is all"]) {
      expect(checkIn(line), line).toBeNull();
    }
  });

  it('a yes or no with thanks or a greeting is the answer; with any other check-in it is not taken', () => {
    for (const line of ['yes, thank you', 'haan ji, dhanyavad', 'no thanks', 'ના, આભાર', 'hello, yes']) expect(checkIn(line), line).toBeNull();
    expect(checkIn('haan, sun rahe ho?')).toBe('hear_me');
    expect(checkIn('ok wait')).toBe('wait');
    expect(checkIn('no, I can\'t hear you')).toBe('cant_hear');
  });

  it('"Mitra" alone is a check-in, except where a name is asked or read back', () => {
    expect(checkIn('Mitra')).toBe('are_you_there');
    expect(checkIn('Mitra', { nameField: true })).toBeNull();
    expect(checkIn('Mitra, can you hear me?', { nameField: true })).toBe('hear_me');
  });

  it('"I didn\'t understand" is the person not following, which repeats; asked of Mitra it is a check-in', () => {
    for (const line of ['samajh nahi aaya', "I don't understand", 'સમજાયું નહીં', 'समझ नहीं आया', "didn't get that"]) expect(notUnderstood(line), line).toBe(true);
    expect(notUnderstood('aapko samajh nahi aaya?')).toBe(false);
    expect(checkIn('aapko samajh nahi aaya?')).toBe('understood');
    expect(matchFaq('can you hear me?')).toBe('hear_me');
  });
});

describe('a check-in at any step is answered, then the waiting question is asked again, with nothing changed', () => {
  for (const [where, at] of PLACES) {
    it(`at ${where}`, () => {
      const s = at();
      const again = askedAgain(s);
      expect(again.length, where).toBeGreaterThan(0);
      // "Mitra" alone where a name is asked or read back may be the name itself (tested below).
      const atAName = ctxOf(s).nameField;
      for (const [id, lines] of Object.entries(SAID) as [CheckInId, string[]][]) {
        for (const line of lines.filter((l) => !(atAName && l === 'Mitra?'))) {
          const o = say(s, line);
          expect(o.session, `${where}: ${line}`).toEqual(s);
          if (id === 'wait') {
            expect(keys(o), `${where}: ${line}`).toEqual(['faq.wait']);
            expect(o.pause, `${where}: ${line}`).toBe(true);
          } else {
            expect(keys(o), `${where}: ${line}`).toEqual([`faq.${id}`, ...again.map((x) => x.key)]);
            expect(o.pause, `${where}: ${line}`).toBeUndefined();
          }
        }
      }
    });
  }

  it('in Gujarati and Hindi sessions, in their own language', () => {
    for (const [where, at] of PLACES) {
      const gu = at('gu');
      const o = say(gu, 'મારો અવાજ આવે છે?');
      expect(o.session, where).toEqual(gu);
      expect(o.say[0].text, where).toBe('હા, તમારો અવાજ બરાબર સંભળાય છે.');
      const hi = at('hi');
      const h = say(hi, 'ek minute');
      expect(h.session, where).toEqual(hi);
      expect(texts(h), where).toBe(t('hi', 'faq.wait'));
    }
  });

  it('asks again what was waiting: the rule, the paper offer, the read-back, the last line of the review', () => {
    expect(keys(say(atGate(1), 'can you hear me?'))).toEqual(['faq.hear_me', birth.gates[1].askKey]);
    expect(keys(say(atName(), 'meri awaaz aa rahi hai kya?'))).toEqual(['faq.hear_me', 'field.correct_name.ask']);
    expect(keys(say(run(atName(), 'Rudra Patel'), 'hello?'))).toEqual(['faq.are_you_there', 'readback.person_name']);
    expect(keys(say(atReview(), 'thank you'))).toEqual(['faq.thanks', 'review.done']);
    expect(keys(say(newSession('en'), 'namaste'))).toEqual(['faq.hello', 'faq.ask_form']);
    const offer = atAltOffer();
    expect(offer.altAsk).toEqual({ doc: 'address_proof' });
    expect(say(offer, 'samjha?').session.altAsk).toEqual({ doc: 'address_proof' });
    expect(keys(say(offer, 'samjha?'))).toEqual(['faq.understood', ...askedAgain(offer).map((x) => x.key)]);
    // The volume hint, then the question again: the same question a repeat says.
    expect(keys(say(atDob(), 'awaaz kam hai'))).toEqual(['faq.cant_hear', ...keys({ say: promptFor(atDob()) } as Out)]);
  });

  it('opens no paper panel and keeps the one open', () => {
    expect(say(atDocs(), 'can you hear me?').paper).toBeUndefined();
    expect(say(atAltOffer(), 'thank you').paper).toBeUndefined();
    // A panel opened from a tile's "?" at the papers question stays open through a check-in; a real answer closes it.
    const s = atDocs();
    const open = openPaper('child_aadhaar', false, true);
    for (const line of ['thank you', 'can you hear me?', 'samjha?', 'awaaz kam hai']) expect(paperAfterTurn(open, say(s, line), false, s), line).toBe(open);
    expect(paperAfterTurn(open, say(s, 'yes'), false, s)).toBeNull();
    // An answer with a check-in beside it moves on: the panel follows the answer as usual.
    expect(paperAfterTurn(open, say(s, 'sab hai, sun rahe ho?'), false, s)).toBeNull();
  });
});

describe('a check-in is never a value, and a real answer still wins', () => {
  it('is never kept as a name or a free-text answer', () => {
    for (const line of ['meri awaaz aa rahi hai kya', 'hello', 'Mitra?', 'thank you', 'ek minute', 'mari avaj aave che', 'tame mane sambhlo cho']) {
      // "Mitra" alone at a name may be the name ("Mitra" is a first name): the usual read-back follows, and a no undoes it.
      for (const at of line === 'Mitra?' ? [atPurpose()] : [atName(), atPurpose()]) {
        const o = say(at, line);
        expect(o.session.pending, line).toBeNull();
        expect(o.session.awaiting, line).toBe('value');
      }
    }
  });

  it('is never kept as a value even when a model labels it one', () => {
    const at = atName();
    const o = step(at, { intent: 'value', text: 'meri awaaz aa rahi hai kya', value: 'meri awaaz aa rahi hai kya', confidence: 0.9 });
    expect(o.session.pending).toBeNull();
    expect(keys(o)).toEqual(['faq.hear_me', 'field.correct_name.ask']);
    const text = step(atPurpose(), { intent: 'value', text: 'hello?', value: 'hello?', confidence: 0.9 });
    expect(text.session.pending).toBeNull();
  });

  it('"yes" stays yes, a name stays a name, and thanks with an answer is just the answer', () => {
    expect(say(atGate(0), 'yes').session.gateIdx).toBe(1);
    expect(say(atGate(0), 'yes, thank you').session.gateIdx).toBe(1);
    expect(say(atGate(0), 'haan ji, dhanyavad').session.gateIdx).toBe(1);
    expect(say(atName(), 'Rudra Patel').session.pending).toBe('Rudra Patel');
    expect(say(atName(), 'Rudra Patel, thank you').session.pending).toBe('Rudra Patel');
    expect(say(atName(), 'Mitra').session.pending).toBe('Mitra');
    expect(say(atName(), 'Ananya Mitra').session.pending).toBe('Ananya Mitra');
    expect(parseByType('text', 'school admission, thank you')?.value).toBe('school admission');
    const confirmed = say(run(atName(), 'Rudra Patel'), 'yes, thank you').session;
    expect(confirmed.answers.correct_name?.confirmed).toBe(true);
  });

  it('a yes or no said with a check-in is not taken: the check-in is answered and the same question asked again', () => {
    for (const [at, line] of [
      [atGate(0), 'haan, sun rahe ho?'],
      [atDocs(), 'yes, can you hear me?'],
      [run(atName(), 'Rudra Patel'), 'haan, meri awaaz aa rahi hai?'],
      [atReview(), 'ok wait'],
      [atReview(), 'haan, sun rahe ho?'],
    ] as [Session, string][]) {
      const o = say(at, line);
      expect(o.session, line).toEqual(at);
      expect(o.say[0].key, line).toMatch(/^faq\./);
      expect(o.navigate, line).toBeUndefined();
    }
  });

  it('an answer and a check-in in one sentence: the answer as usual, and the check-in answered', () => {
    const o = say(atName(), 'Aarav Patel, can you hear me?');
    expect(o.session.pending).toBe('Aarav Patel');
    expect(keys(o)).toEqual(['faq.hear_me', 'readback.person_name']);
    const w = say(atName(), 'Rudra Patel, ek minute');
    expect(w.session.pending).toBe('Rudra Patel');
    expect(keys(w)).toEqual(['readback.person_name', 'faq.wait']);
    expect(w.pause).toBe(true);
    // Words that answer nothing here, with a check-in: the check-in alone.
    const g = say(atGate(0), 'this is Pooja, can you hear me?');
    expect(g.session).toEqual(atGate(0));
    expect(keys(g)).toEqual(['faq.hear_me', birth.gates[0].askKey]);
  });

  it('"I didn\'t understand" says the question again, never a no that fails a rule', () => {
    const at = atGate(0);
    for (const line of ['samajh nahi aaya', 'સમજાયું નહીં', "I don't understand"]) {
      const o = say(at, line);
      expect(o.session, line).toEqual(at);
      expect(o.session.blocked, line).toBeFalsy();
      expect(keys(o), line).toEqual([birth.gates[0].askKey]);
    }
  });

  it('keeps "who are you?" and "are you a robot?" as the capability answer', () => {
    for (const line of ['who are you?', 'are you a robot?', 'आप कौन हैं?', 'તમે કોણ છો?']) {
      const o = say(atName(), line);
      expect(keys(o)[0], line).toBe('faq.capability');
      expect(o.session, line).toEqual(atName());
    }
  });
});

describe('"is my voice coming?" is never "I have them" or a yes', () => {
  // Found on main: at "Do you have these papers?" the offline rules read "meri awaaz aa rahi hai?" as "I have everything"
  // (its "hai" is a have-word) and the papers step moved on. Same for "mic chal raha hai?"; "aap ho na?" was a no.
  const PAPERS: [string, (lang?: Lang) => Session][] = [
    ['the papers', atDocs],
    ['the papers, alternatives on offer', atAltOffer],
  ];

  it('at the papers question and while alternatives are offered: answered, the step does not move, the papers stay unanswered', () => {
    for (const [where, at] of PAPERS) {
      for (const lang of ['en', 'hi', 'gu'] as Lang[]) {
        const s = at(lang);
        for (const line of ['meri awaaz aa rahi hai?', 'meri awaaz aa rahi hai', 'मेरी आवाज़ आ रही है?', 'mari avaj aave che?', 'મારો અવાજ આવે છે?']) {
          const o = say(s, line);
          expect(o.session, `${where} ${lang}: ${line}`).toEqual(s);
          expect(o.session.step).toBe('DOCS');
          expect(o.session.docs, `${where} ${lang}: ${line}`).toEqual(s.docs);
          expect(o.session.altAsk).toEqual(s.altAsk);
          expect(keys(o), `${where} ${lang}: ${line}`).toEqual(['faq.hear_me', ...askedAgain(s).map((x) => x.key)]);
        }
      }
    }
    expect(atDocs().docs).toEqual({});
    expect(atAltOffer().altAsk).toEqual({ doc: 'address_proof' });
  });

  it('nor anywhere a yes, a no or a paper is asked: rules, papers, read-backs, the review', () => {
    const asking: [string, Session][] = [
      ['a rule question', atGate(1)],
      ['the papers', atDocs()],
      ['the papers, alternatives on offer', atAltOffer()],
      ['a number read back', run(atRegNo(), 'B 2019 04821')],
      ['a name read back', run(atName(), 'Rudra Patel')],
      ['the review', atReview()],
    ];
    const lines: [string, CheckInId][] = [
      ['meri awaaz aa rahi hai?', 'hear_me'],
      ['awaaz aa rahi hai na?', 'hear_me'],
      ['awaaz aa rahi hai ki nahi?', 'hear_me'],
      ['avaj aave che ke nahi?', 'hear_me'],
      ['avaj aave che ne?', 'hear_me'],
      ['aap sun pa rahe ho?', 'hear_me'],
      ['sun sakte ho?', 'hear_me'],
      ['suna aapne?', 'hear_me'],
      ['mari avaj tamne pahonchi?', 'hear_me'],
      ['mic chal raha hai?', 'hear_me'],
      ['is the mic working?', 'hear_me'],
      ['testing testing', 'hear_me'],
      ['are you able to hear me?', 'hear_me'],
      ['aap ho na?', 'are_you_there'],
      ['aap ho na ji?', 'are_you_there'],
    ];
    for (const [where, s] of asking) {
      for (const [line, id] of lines) {
        const o = say(s, line);
        expect(o.session, `${where}: ${line}`).toEqual(s);
        expect(keys(o)[0], `${where}: ${line}`).toBe(`faq.${id}`);
      }
    }
  });

  it('a sentence about hearing or the mic that the check-in words miss is still no answer, and never a name or a text', () => {
    // Words the check-in list does not hold ("phone", "problem", "network"): not a check-in, so the model is asked, or
    // offline "I didn't catch that" (or a question's answer). Never the "hai" of "I have them", never a yes or a no.
    const missed = ['meri awaaz phone se aa rahi hai?', 'mic mein kuch problem hai?', 'network ki wajah se awaaz kat rahi hai', 'haan, meri awaaz phone se aa rahi hai?'];
    for (const line of missed) expect(checkIn(line), line).toBeNull();
    for (const s of [atGate(1), atDocs(), atAltOffer(), run(atRegNo(), 'B 2019 04821'), run(atName(), 'Rudra Patel'), atReview()]) {
      for (const line of missed) {
        expect(['unknown', 'question'], line).toContain(localInterpret(line, ctxOf(s)).intent);
        const o = say(s, line);
        expect(o.session.step, line).toBe(s.step);
        expect(o.session.docs, line).toEqual(s.docs);
        expect(o.session.answers, line).toEqual(s.answers);
        expect(o.session.gateIdx, line).toBe(s.gateIdx);
      }
    }
    for (const s of [atName(), atPurpose()]) {
      for (const line of missed) {
        const o = say(s, line);
        expect(o.session, line).toEqual(s);
        expect(keys(o)[0], line).toMatch(/^faq\./);
        // A model that labels it a value changes nothing either: said, so heard.
        const m = step(s, { intent: 'value', text: line, value: line, confidence: 0.9 });
        expect(m.session, line).toEqual(s);
        expect(keys(m)[0], line).toBe('faq.hear_me');
      }
    }
    // An answer with words of its own said with one is still the answer: "sab hai" is "I have them all".
    expect(say(atDocs(), 'sab hai, awaaz aa rahi hai?').session.docs).not.toEqual({});
    // "Sunie" ("listen") opens a sentence: "sunie, sab hai" is "I have them all".
    expect(say(atDocs(), 'sunie, sab hai').session.docs).not.toEqual({});
  });

  it('a "na" that asks "right?" is not a no: a rule is not failed nor a value refused on it', () => {
    for (const line of ['theek hai na?', 'sahi hai na?', 'hai na?', 'theek hai ki nahi?']) {
      for (const s of [atGate(1), run(atRegNo(), 'B 2019 04821'), run(atName(), 'Rudra Patel')]) {
        expect(localInterpret(line, ctxOf(s)).intent, line).not.toBe('no');
        const o = say(s, line);
        expect(o.session.step, line).toBe(s.step);
        expect(o.session.gateIdx, line).toBe(s.gateIdx);
        expect(o.session.answers, line).toEqual(s.answers);
      }
    }
    // A no said with the tag keeps its no.
    for (const line of ['nahi na', 'nahi hai na?', 'no', 'sahi nahi hai na?']) expect(localInterpret(line, ctxOf(atGate(1))).intent, line).toBe('no');
  });
});

describe('a wait or "Mitra" that opens a longer sentence is how it begins: the rest is read, with no pause', () => {
  // Found in review: "wait, change the name" was answered "take your time" and Mitra stopped listening, the change lost.
  const OPENED: [string, () => Session, string, string][] = [
    ['the purpose', atPurpose, 'wait, change the name', 'change the name'],
    ['the review', atReview, 'wait, change the name', 'change the name'],
    ['the name', atName, 'ek minute, naam galat hai', 'naam galat hai'],
    ['the name', atName, 'ek minute naam galat hai', 'naam galat hai'],
    ['the registration number', atRegNo, 'hold on, the spelling is wrong', 'the spelling is wrong'],
    ['the date of birth', atDob, 'hold on, the spelling is wrong', 'the spelling is wrong'],
    ['a name read back', () => run(atName(), 'Rudra Patel'), 'one second, it is Rudra', 'it is Rudra'],
    ['the papers', atDocs, 'ek minute, aadhaar nahi hai', 'aadhaar nahi hai'],
    ['the papers', atDocs, 'wait, I don\'t have the aadhaar', 'I don\'t have the aadhaar'],
    ['the papers', atDocs, 'ok wait, I don\'t have the aadhaar', 'I don\'t have the aadhaar'],
    ['the papers', atDocs, 'Mitra, aadhaar nahi hai', 'aadhaar nahi hai'],
    ['the review', atReview, 'Mitra, naam Rudra Patel hai', 'naam Rudra Patel hai'],
    ['the review', atReview, 'haan ruko, naam galat hai', 'naam galat hai'],
  ];

  it('reads the rest as if said alone: no "take your time", no pause, no "I\'m here"', () => {
    for (const [where, at, line, rest] of OPENED) {
      expect(waitOpener(line), line).toBe(rest);
      const s = at();
      const o = say(s, line);
      const alone = say(s, rest);
      expect(o.pause, `${where}: ${line}`).toBeUndefined();
      expect(keys(o), `${where}: ${line}`).not.toContain('faq.wait');
      expect(keys(o), `${where}: ${line}`).not.toContain('faq.are_you_there');
      expect(keys(o), `${where}: ${line}`).toEqual(keys(alone));
      expect(o.session, `${where}: ${line}`).toEqual(alone.session);
      expect(prepareTurn(s, line, { source: 'voice' }).reason, `${where}: ${line}`).not.toBe('checkin');
    }
    // The change goes ahead: at the review, "wait, change the name" asks for the name.
    expect(keys(say(atReview(), 'wait, change the name'))).toContain('change.start');
    expect(say(atDocs(), 'ek minute, aadhaar nahi hai').session.docs).toEqual({ child_aadhaar: false });
  });

  it('a wait alone, or after an answer, is still a wait', () => {
    for (const line of ['wait', 'ek minute', 'hold on', 'wait, wait', 'sorry, one minute', 'ok wait']) {
      expect(waitOpener(line), line).toBeNull();
      const o = say(atName(), line);
      expect(keys(o), line).toEqual(['faq.wait']);
      expect(o.pause, line).toBe(true);
    }
    const o = say(atName(), 'Rudra Patel, ek minute');
    expect(keys(o)).toEqual(['readback.person_name', 'faq.wait']);
    expect(o.pause).toBe(true);
    // "Mitra" first where a name is asked may be the name: not an opener there.
    expect(waitOpener('Mitra Patel', { nameField: true })).toBeNull();
    expect(waitOpener('Mitra, Rudra Patel', { nameField: true })).toBeNull();
  });

  it('a check-in beside words that say something here is not answered alone: the whole sentence is read', () => {
    // "This is Pooja, can you hear me?" at a rule: "this is Pooja" says nothing there, so the check-in alone.
    expect(keys(say(atGate(1), 'this is Pooja, can you hear me?'))).toEqual(['faq.hear_me', birth.gates[1].askKey]);
    // "Naam galat hai, ek minute" at a name says the name is wrong: not dropped for the wait.
    const local = localInterpret('aadhaar nahi hai, ek minute', ctxOf(atDocs()));
    expect(local.intent).toBe('doc');
  });

  it('a model that labels an opener a wait, or puts one beside the answer, is not followed', async () => {
    const none: ModelReply = { intent: 'unknown', value: '', fields: {}, docs: {}, service: '', choices: [], faq: '', answer: '', sources: [], ack: '', confidence: 0.95 };
    const server = (reply: Partial<ModelReply>): ModelDeps => ({ enabled: true, timeoutMs: 50, fetch: async () => Response.json({ ...none, ...reply }) });
    const s = atPurpose();
    const p = prepareTurn(s, 'wait, change the name', { source: 'voice' });
    const r = await interpretTurn(s, p, server({ intent: 'question', faq: 'wait' }));
    const o = step(s, r.interp);
    expect(o.pause).toBeUndefined();
    expect(keys(o)).toContain('change.start');
    const d = atDocs();
    const pd = prepareTurn(d, 'wait, I don\'t have the aadhaar', { source: 'voice' });
    const rd = await interpretTurn(d, pd, server({ intent: 'doc', docs: { child_aadhaar: false }, extra: { intent: 'question', faq: 'wait' } }));
    const od = step(d, rd.interp);
    expect(od.pause).toBeUndefined();
    expect(keys(od)).not.toContain('faq.wait');
    expect(od.session.docs).toEqual({ child_aadhaar: false });
    // After an answer, a model's wait stands: "Rudra Patel, ek minute".
    const n = atName();
    const pn = prepareTurn(n, 'Rudra Patel, ek minute', { source: 'voice' });
    const rn = await interpretTurn(n, pn, server({ intent: 'value', value: 'Rudra Patel', extra: { intent: 'question', faq: 'wait' } }));
    expect(step(n, rn.interp).pause).toBe(true);
  });
});

describe('"no wait" where a value is read back or at the review is the no', () => {
  const NO_WAITS = ['no wait', 'wait no', 'nahi ruko', 'no, wait', 'ना, रुको', 'ek minute, no', 'one second, no', 'two minutes, no', 'ek minute no', 'one second, no no', 'ek minute, no nahi'];
  it('asks which part is wrong, or what should change, with no pause', () => {
    for (const s of [run(atName(), 'Rudra Patel'), run(atRegNo(), 'B 2019 04821'), atReview()]) {
      const no = say(s, 'no');
      for (const line of NO_WAITS) {
        const o = say(s, line);
        expect(o.pause, line).toBeUndefined();
        expect(keys(o), line).toEqual(keys(no));
        expect(o.session, line).toEqual(no.session);
      }
    }
  });

  it('elsewhere it is the wait: a rule is not failed, a paper not marked missing', () => {
    for (const s of [atGate(1), atDocs(), atAltOffer(), atName(), atPurpose()]) {
      for (const line of NO_WAITS) {
        const o = say(s, line);
        expect(o.session, line).toEqual(s);
        expect(keys(o), line).toEqual(['faq.wait']);
        expect(o.pause, line).toBe(true);
      }
    }
  });

  it('a model\'s wait for it is not followed there', async () => {
    const none: ModelReply = { intent: 'unknown', value: '', fields: {}, docs: {}, service: '', choices: [], faq: '', answer: '', sources: [], ack: '', confidence: 0.95 };
    const server = (reply: Partial<ModelReply>): ModelDeps => ({ enabled: true, timeoutMs: 50, fetch: async () => Response.json({ ...none, ...reply }) });
    const s = atReview();
    const p = prepareTurn(s, 'no, wait', { source: 'voice' });
    const r = await interpretTurn(s, p, server({ intent: 'question', faq: 'wait' }));
    const o = step(s, r.interp);
    expect(o.pause).toBeUndefined();
    expect(keys(o)).toEqual(keys(say(s, 'no')));
  });

  it('a "na" that softens the wait is no no: "ruko na" is a wait at a read-back and the review too', () => {
    const SOFT = ['ruko na', 'ek minute na', 'thoda ruko na bhai', 'रुको ना', 'થોભો ના', 'ek minute, sahi hai na?', 'ek minute haan na'];
    for (const s of [run(atName(), 'Rudra Patel'), run(atRegNo(), 'B 2019 04821'), atReview(), atGate(1), atDocs()]) {
      for (const line of SOFT) {
        const o = say(s, line);
        expect(o.session, line).toEqual(s);
        expect(keys(o), line).toEqual(['faq.wait']);
        expect(o.pause, line).toBe(true);
      }
    }
    // "Not at all" keeps its no: "bilkul na", "बिल्कुल ना".
    for (const line of ['bilkul na', 'बिल्कुल ना']) expect(localInterpret(line, ctxOf(atGate(1))).intent, line).toBe('no');
  });

  it('"ruko na" is the wait on the fast path; a model\'s wait at the review is followed where no "no" was said', async () => {
    const s = atReview();
    for (const line of ['ruko na bhai, ek second', 'ruko na yaar', 'ek minute na']) {
      const p = prepareTurn(s, line, { source: 'voice' });
      expect(p.local.intent, line).toBe('question');
      expect(p.local.faq, line).toBe('wait');
      expect(p.reason, line).toBe('checkin');
    }
    const none: ModelReply = { intent: 'unknown', value: '', fields: {}, docs: {}, service: '', choices: [], faq: '', answer: '', sources: [], ack: '', confidence: 0.95 };
    const server = (reply: Partial<ModelReply>): ModelDeps => ({ enabled: true, timeoutMs: 50, fetch: async () => Response.json({ ...none, ...reply }) });
    const p = prepareTurn(s, 'let me find my papers first', { source: 'voice' });
    expect(p.fast).toBe(false);
    const r = await interpretTurn(s, p, server({ intent: 'question', faq: 'wait' }));
    const o = step(s, r.interp);
    expect(o.pause).toBe(true);
    expect(o.session).toEqual(s);
  });

  it('the softening "na" right after an opening wait belongs to it: "ruko na, naam galat hai" fails no rule', () => {
    expect(waitOpener('ruko na, naam galat hai')).toBe('naam galat hai');
    expect(waitOpener('ek minute na bhai, aadhaar nahi hai')).toBe('aadhaar nahi hai');
    const g = atGate(1);
    const o = say(g, 'ruko na, naam galat hai');
    expect(o.session.gateIdx).toBe(g.gateIdx);
    expect(o.session.blocked).toBe(g.blocked);
    expect(keys(o)).not.toContain('faq.wait');
    // After a pause the "na" is the no of what follows ("ruko, na, ..."), read as said.
    expect(waitOpener('ruko, na, naam galat hai')).toBe('na, naam galat hai');
  });
});

describe('words that open a sentence only when they are a wait', () => {
  it('"waiting", "hold", "rah" and a tied span of time are part of what is said', () => {
    for (const line of ['waiting for admission', 'waiting list mein naam hai', 'I hold a ration card', 'hold my aadhaar', 'main rah raha hoon', 'one minute walk from station', 'ek minute ka kaam hai', 'wait list mein naam hai', 'be minute no kaam']) {
      expect(waitOpener(line), line).toBeNull();
    }
    expect(checkIn('ek minute ka kaam hai')).toBeNull();
    // Gujarati "no" ties "be minute no kaam" (a two-minute job); an English no at the end is said with the wait.
    expect(checkIn('be minute no kaam')).toBeNull();
    expect(say(atPurpose(), 'be minute no kaam').session.pending).toBe('be minute no kaam');
    for (const line of ['ek minute, no', 'one second, no', 'ek minute no', 'one second, no ji']) expect(checkIn(line), line).toBe('wait');
    const p = atPurpose();
    for (const line of ['waiting for admission', 'one minute walk from station', 'I hold a ration card']) {
      const o = say(p, line);
      expect(keys(o), line).toEqual(['readback.text']);
      expect(o.session.pending, line).toBe(line);
    }
    // "Main rah raha hoon" at a name read-back is no new name "raha hoon".
    const rb = run(atName(), 'Rudra Patel');
    expect(say(rb, 'main rah raha hoon').session.pending).toBe(rb.pending);
    // "Hold on" and "hang on" still open a sentence, and "ek minute" with or without a pause.
    expect(waitOpener('hold on, the spelling is wrong')).toBe('the spelling is wrong');
    expect(waitOpener('hang on, change the name')).toBe('change the name');
    expect(waitOpener('ek minute naam galat hai')).toBe('naam galat hai');
    expect(waitOpener('one minute, walk me through it')).toBe('walk me through it');
  });
});

describe('"listen, no" is a no, not "I can\'t hear you"', () => {
  it('a call for attention with a no word is not a check-in; the no is read', () => {
    for (const line of ['listen, no', 'suno nahi', 'suniye, nahi', 'sunie, nahi hai']) {
      expect(checkIn(line), line).toBeNull();
      for (const s of [atGate(1), atDocs(), run(atName(), 'Rudra Patel')]) {
        const o = say(s, line);
        expect(keys(o), line).not.toContain('faq.cant_hear');
        expect(prepareTurn(s, line, { source: 'voice' }).reason, line).not.toBe('checkin');
      }
    }
    // At a read-back it is the no; at the papers, the no to "do you have these papers?".
    expect(keys(say(run(atName(), 'Rudra Patel'), 'sunie, nahi hai'))).toEqual(keys(say(run(atName(), 'Rudra Patel'), 'nahi hai')));
    expect(say(atDocs(), 'listen, no').session).toEqual(say(atDocs(), 'no').session);
    // Not hearing still is: "sun nahi raha", "awaaz nahi aa rahi", "kai sambhlatu nathi".
    for (const line of ['sun nahi raha', 'awaaz nahi aa rahi', 'kai sambhlatu nathi', "I can't hear you"]) expect(checkIn(line), line).toBe('cant_hear');
  });

  it('a call for attention with a soft or low word still asks to turn up the volume', () => {
    for (const line of ['listen, too soft', 'suno, dheemi hai']) {
      expect(checkIn(line), line).toBe('cant_hear');
      for (const s of [atGate(1), atDocs(), run(atName(), 'Rudra Patel')]) {
        const o = say(s, line);
        expect(keys(o)[0], line).toBe('faq.cant_hear');
        expect(o.session, line).toEqual(s);
      }
    }
    // "Too loud" asks for the opposite: no "turn up the volume".
    for (const line of ['too loud', 'listen, too loud', 'you too', 'me too']) expect(checkIn(line), line).toBeNull();
    expect(checkIn('thank you, you too')).toBe('thanks');
  });

  it('"too much wait" is a complaint for the usual rules and the model, not a wait: no pause', () => {
    for (const line of ['too much wait', 'too much waiting', "it's too much waiting"]) {
      expect(checkIn(line), line).toBeNull();
      for (const s of [atGate(1), atDocs(), run(atName(), 'Rudra Patel')]) {
        const o = say(s, line);
        expect(o.pause, line).toBeUndefined();
        expect(keys(o), line).not.toContain('faq.wait');
        expect(prepareTurn(s, line, { source: 'voice' }).reason, line).not.toBe('checkin');
      }
    }
  });
});

describe('"Mike" and "voice" can be said as a name or a text', () => {
  it('"Mike Patel" and "Mike" are names; "voice training course" is a purpose', () => {
    for (const name of ['Mike Patel', 'Mike']) {
      const o = say(atName(), name);
      expect(keys(o), name).toEqual(['readback.person_name']);
      expect(o.session.pending, name).toBe(name);
    }
    const p = say(atPurpose(), 'voice training course');
    expect(keys(p)).toEqual(['readback.text']);
    expect(p.session.pending).toBe('voice training course');
    expect(aboutHearing('Mike Patel')).toBe(false);
    expect(aboutHearing('voice training course')).toBe(false);
    // A model that labels them values is followed.
    expect(step(atName(), { intent: 'value', text: 'Mike Patel', value: 'Mike Patel', confidence: 0.9 }).session.pending).toBe('Mike Patel');
    // The mic is still asked about: "mike chal raha hai?", "is the mic working?"; "mic mein problem hai?" is no name.
    expect(checkIn('mike chal raha hai?', { nameField: true })).toBe('hear_me');
    expect(checkIn('is the mic working?', { nameField: true })).toBe('hear_me');
    expect(say(atName(), 'mic mein kuch problem hai?').session).toEqual(atName());
  });
});

describe('speed: a check-in is answered by code, with no model call', () => {
  const failing: ModelDeps = { enabled: true, timeoutMs: 50, fetch: async () => { throw new Error('the model must not be called'); } };
  it('at every step, spoken or typed', async () => {
    for (const [where, at] of PLACES) {
      const s = at();
      for (const line of ['meri awaaz aa rahi hai kya?', 'hello?', 'thank you', 'ek minute', 'awaaz kam hai', 'samjha?', 'what is your name?', 'kem cho']) {
        for (const source of ['voice', 'typed'] as const) {
          const p = prepareTurn(s, line, { source });
          expect(p.fast, `${where}: ${line}`).toBe(true);
          expect(p.reason, `${where}: ${line}`).toBe('checkin');
          const r = await interpretTurn(s, p, failing);
          expect(r.via, `${where}: ${line}`).toBe('fast');
        }
      }
      expect(prepareTurn(s, 'samajh nahi aaya', { source: 'voice' }).reason, where).toBe('repeat');
    }
  });

  it('a check-in next to an answer still goes to the model, which hears both', () => {
    expect(prepareTurn(atName(), 'Rudra Patel, can you hear me?', { source: 'voice' }).fast).toBe(false);
  });
});

describe('with a model', () => {
  const none: ModelReply = { intent: 'unknown', value: '', fields: {}, docs: {}, service: '', choices: [], faq: '', answer: '', sources: [], ack: '', confidence: 0.95 };
  const server = (reply: Partial<ModelReply>): ModelDeps => ({ enabled: true, timeoutMs: 50, fetch: async () => Response.json({ ...none, ...reply }) });

  it('a check-in the offline words miss, labelled by the model, gets the prepared line as written', async () => {
    const s = atName();
    const line = 'hello hello, is the line clear on your side?';
    const p = prepareTurn(s, line, { source: 'voice' });
    expect(p.fast).toBe(false);
    const r = await interpretTurn(s, p, server({ intent: 'question', faq: 'hear_me', answer: 'Yes, loud and clear!', sources: ['faq.capability'] }));
    const o = step(s, r.interp);
    expect(keys(o)).toEqual(['faq.hear_me', 'field.correct_name.ask']);
    expect(o.session).toEqual(s);
  });

  it('the server never keeps a model\'s words for a check-in, and never offers them to reword', () => {
    const supplied = sourcesFor('birth-cert-name-correction', 'en');
    const out = sanitize({ intent: 'question', faq: 'thanks', answer: supplied['faq.capability'], sources: ['faq.capability'], confidence: 0.9 }, { skillId: 'birth-cert-name-correction', lang: 'en' });
    expect(out?.faq).toBe('thanks');
    expect(out?.answer).toBe('');
    for (const id of CHECKIN_FAQ) {
      expect(saidAsWritten(id), id).toBe(true);
      expect(Object.keys(supplied), id).not.toContain(`faq.${id}`);
      expect(citableFaq('en', birth).map((x) => x.key), id).not.toContain(`faq.${id}`);
    }
  });

  it('the instruction lists every check-in and says it is never a value', () => {
    const prompt = buildSystemPrompt({ lang: 'en', skillId: 'birth-cert-name-correction' });
    for (const id of CHECKIN_FAQ) expect(prompt, id).toContain(`${id} = `);
    expect(prompt).toMatch(/CHECK-INS .* never a value/);
    expect(FAQ_IDS).toEqual(expect.arrayContaining([...CHECKIN_FAQ]));
  });
});

describe('"wait a moment": Mitra stops listening until the mic is tapped', () => {
  it('does not listen after the line', () => {
    const s = atRegNo();
    const o = say(s, 'ek minute');
    expect(afterSpeech(o.session, true, false, o.pause)).toBe('none');
    // Back (the mic): the waiting question, then listening as after any question.
    expect(keys({ say: askedAgain(o.session) } as Out)).toEqual(['field.reg_no.ask']);
    expect(afterSpeech(o.session, true, false)).toBe('listen');
    // Any other check-in: listening goes on as usual.
    const h = say(s, 'can you hear me?');
    expect(afterSpeech(h.session, true, false, h.pause)).toBe('listen');
  });

  it('asks again what was waiting when the person is back, wherever they were', () => {
    expect(keys({ say: askedAgain(newSession('en')) } as Out)).toEqual(['faq.ask_form']);
    expect(keys({ say: askedAgain(atReview()) } as Out)).toEqual(['review.done']);
    expect(keys({ say: askedAgain(run(atName(), 'Rudra Patel')) } as Out)).toEqual(['readback.person_name']);
    expect(keys({ say: askedAgain(atGate(1)) } as Out)).toEqual([birth.gates[1].askKey]);
  });
});

describe('the prepared lines', () => {
  it('exist in all three languages, say no number, and speak for Mitra without a gendered first person', () => {
    for (const lang of ['gu', 'hi', 'en'] as Lang[]) {
      for (const id of CHECKIN_FAQ) {
        const text = t(lang, `faq.${id}`);
        expect(text, `${lang}:${id}`).not.toBe(`faq.${id}`);
        expect(text, `${lang}:${id}`).not.toMatch(/[0-9૦-૯०-९]/);
      }
    }
    for (const id of CHECKIN_FAQ) {
      expect(t('hi', `faq.${id}`), id).not.toMatch(/(?:ता|ती) (?:हूँ|हूं)|ूँगा|ूँगी|ूंगा|ूंगी|रहा हूँ|रही हूँ|अच्छा हूँ|अच्छी हूँ/);
      expect(t('gu', `faq.${id}`), id).not.toMatch(/રહ્યો છું|રહી છું|ગયો છું|ગઈ છું|શકતો|શકતી/);
    }
  });

  it('say "the volume", not a phone\'s: Mitra also runs on the centre\'s tablet or laptop; Gujarati thanks is "don\'t mention it"', () => {
    expect(t('en', 'faq.cant_hear')).toMatch(/^Please turn up the volume\./);
    expect(t('hi', 'faq.cant_hear')).toMatch(/^कृपया आवाज़ बढ़ा लें।/);
    expect(t('gu', 'faq.cant_hear')).toMatch(/^કૃપા કરીને અવાજ વધારો\./);
    for (const lang of ['en', 'hi', 'gu'] as Lang[]) expect(t(lang, 'faq.cant_hear'), lang).not.toMatch(/phone|फ़ोन|फोन|ફોન/i);
    expect(t('gu', 'faq.thanks')).toBe('કોઈ વાત નહીં.');
  });

  it('are honest about hearing: "yes, I can hear you" is only said when words came in', () => {
    // An empty turn is not a check-in: with no words Mitra says she did not hear (app/start/page.tsx, noheard).
    expect(checkIn('')).toBeNull();
    expect(localInterpret('', { step: 'GATES', expectYesNo: true, inField: false }).intent).toBe('unknown');
  });
});
