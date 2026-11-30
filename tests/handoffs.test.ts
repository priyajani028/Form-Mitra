import { describe, expect, it } from 'vitest';
import { localInterpret, otherScript } from '../lib/intents';
import { expectsInput, expectsYesNo, failedGate, helperDone, newSession, offersTyping, skillOf, step } from '../lib/engine';
import { t } from '../lib/i18n';
import { getSkill, SKILLS } from '../lib/skills';
import type { Interp, Lang, Out, Session } from '../lib/types';

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const keys = (o: Out) => o.say.map((x) => x.key);

const birth = getSkill('birth-cert-name-correction')!;
const passing = (g: { pass: boolean }) => (g.pass ? 'yes' : 'no');
/** The right answer to every rule question comes from the pack, so these tests do not depend on how many there are. */
const birthFields = () => run(newSession('en'), 'birth certificate name change', 'yes', ...birth.gates.map(passing), 'yes');

/** Asked "Was the name on this certificate corrected before?", and stopped at it after answering yes. */
const atCorrection = (lang: Lang = 'en') => run(newSession(lang), 'birth certificate name change', 'yes', ...birth.gates.slice(0, birth.gates.findIndex((g) => g.id === 'corrected_before')).map(passing));
const blockedAtCorrection = (lang: Lang = 'en') => say(atCorrection(lang), 'yes').session;

/** A spoken value with a recognition confidence, as the voice layer passes it. */
const heard = (s: Session, text: string, confidence?: number): Out => step(s, { ...localInterpret(text, ctxOf(s)), confidence });

describe('a failed rule check explains the rule and hands off, never a dead end', () => {
  it('asks the reference gate, and a "yes" explains the one-correction rule with the counter and the desk helper', () => {
    const before = atCorrection();
    expect(texts(say(before, 'repeat'))).toMatch(/corrected before/);
    const o = say(before, 'yes');
    expect(o.session.blocked).toBe(true);
    expect(failedGate(o.session)?.id).toBe('corrected_before');
    expect(texts(o)).toMatch(/Only one name correction/);
    expect(texts(o)).toMatch(/counter decides/i);
    expect(texts(o)).toMatch(/desk helper/);
    expect(texts(o)).toMatch(/change my answer/);
    expect(texts(o)).toMatch(/back to the start by itself/);
  });

  it('every gate in every pack has its own text that ends with "the counter decides"', () => {
    for (const sk of SKILLS) {
      for (const g of sk.gates) {
        expect(g.failKey, `${sk.id}:${g.id}`).not.toBe('gate.fail');
        expect(t('en', g.failKey), `${sk.id}:${g.id}`).toMatch(/The counter decides\.$/);
      }
    }
  });

  it('"go back" returns to that question and unblocks; the right answer then passes', () => {
    const s = blockedAtCorrection();
    const o = say(s, 'go back');
    expect(o.session.blocked).toBe(false);
    expect(o.session.step).toBe('GATES');
    expect(o.session.gateIdx).toBe(s.gateIdx);
    expect(texts(o)).toMatch(/corrected before/);
    expect(say(o.session, 'no').session.step).toBe('DOCS');
  });

  it('"I said it wrong" goes back too, in every language, and a bare "wrong" is still a no', () => {
    for (const [lang, line] of [['en', 'I said it wrong'], ['hi', 'मैंने गलत बोला'], ['gu', 'મેં ખોટું કહ્યું'], ['en', 'galat bola']] as [Lang, string][]) {
      expect(say(blockedAtCorrection(lang), line).session.blocked, line).toBe(false);
    }
    expect(localInterpret('wrong', { step: 'GATES', expectYesNo: true, inField: false }).intent).toBe('no');
    // At an ordinary rule question, "wrong" is an answer: a no, which passes this one.
    expect(say(atCorrection(), 'wrong').session.step).toBe('DOCS');
  });

  it('"galat", "ગલત", "peeche jao" and the like go back while stopped', () => {
    for (const line of ['galat', 'ગલત', 'गलत', 'ખોટું', 'wrong', 'peeche jao', 'piche', 'wapas jao', 'pachhal jao', 'पीछे जाओ']) {
      const o = say(blockedAtCorrection(), line);
      expect(o.session.blocked, line).toBe(false);
      expect(o.session.gateIdx, line).toBe(blockedAtCorrection().gateIdx);
    }
  });

  it('why, what and repeat explain the rule again; slowly slows down; nothing unblocks by itself', () => {
    const s = blockedAtCorrection();
    for (const q of ['why?', 'what is this', 'repeat']) {
      const o = say(s, q);
      expect(texts(o), q).toMatch(/Only one name correction/);
      expect(o.session.blocked, q).toBe(true);
    }
    expect(say(s, 'slowly').slow).toBe(true);
  });

  it('any other input gets one short line with the options, and each option it names works', () => {
    const o = say(blockedAtCorrection(), 'banana');
    expect(o.session.blocked).toBe(true);
    expect(keys(o)).toEqual(['gate.options']);
    for (const [lang, back, helper] of [['en', 'change my answer', 'call the helper'], ['gu', 'જવાબ બદલવો છે', 'સહાયકને બોલાવો'], ['hi', 'जवाब बदलना है', 'सहायक को बुलाओ']] as [Lang, string, string][]) {
      expect(t(lang, 'gate.options')).toContain(back);
      expect(t(lang, 'gate.options')).toContain(helper);
      expect(say(blockedAtCorrection(lang), back).session.blocked, `${lang}: ${back}`).toBe(false);
      expect(say(blockedAtCorrection(lang), helper).session.helper, `${lang}: ${helper}`).toBe(true);
    }
  });

  it('switches language while stopped, and explains the rule in the new language', () => {
    const o = say(blockedAtCorrection(), 'ગુજરાતી');
    expect(o.session.lang).toBe('gu');
    expect(o.session.blocked).toBe(true);
    expect(texts(o)).toMatch(/કાઉન્ટર નક્કી કરશે/);
  });

  it('answers a question while stopped, then the rule again', () => {
    const o = say(blockedAtCorrection(), 'how much is the fee?');
    expect(texts(o)).toMatch(/ask the employee/i);
    expect(texts(o)).toMatch(/Only one name correction/);
  });

  it('"start again" is never heard as "repeat": it points to the button and changes nothing', () => {
    const s = blockedAtCorrection();
    for (const line of ['start again', 'फिर से शुरू करें', 'ફરી શરૂ કરો', 'phir se shuru karo']) {
      const o = say(s, line);
      expect(keys(o), line).toEqual(['restart.hint']);
      expect(o.session, line).toEqual(s);
    }
    const f = birthFields();
    expect(keys(say(f, 'start again'))).toEqual(['restart.hint', 'field.reg_no.ask']);
    expect(keys(say(f, 'repeat'))).toEqual(['field.reg_no.ask']);
    expect(keys(say(f, 'ફરીથી'))).toEqual(['field.reg_no.ask']);
  });

  it('keeps listening while stopped, so the person can speak', () => {
    expect(expectsInput(blockedAtCorrection())).toBe(true);
  });

  it('"help" while stopped calls the desk helper; "go back" still works afterwards', () => {
    const o = say(blockedAtCorrection(), 'help');
    expect(o.session.helper).toBe(true);
    expect(o.session.blocked).toBe(true);
    expect(keys(o)).toEqual(['helper.calling', 'gate.after_helper']);
    expect(say(o.session, 'go back').session.blocked).toBe(false);
  });

  it('a "yes" to the helper offer calls the helper; a "no" explains the options again', () => {
    for (const [lang, yes] of [['en', 'yes'], ['hi', 'हाँ'], ['gu', 'હા']] as [Lang, string][]) {
      const o = say(blockedAtCorrection(lang), yes);
      expect(o.session.helper, yes).toBe(true);
      expect(o.session.blocked, yes).toBe(true);
    }
    const no = say(blockedAtCorrection(), 'no');
    expect(no.session.helper).toBeUndefined();
    expect(keys(no)).toEqual(['gate.options']);
  });

  it('works for the second pack', () => {
    const o = say(run(newSession('hi'), 'income certificate', 'yes'), 'नहीं');
    expect(o.session.blocked).toBe(true);
    expect(texts(o)).toMatch(/काउंटर तय करेगा/);
  });
});

describe('the desk helper, from anywhere', () => {
  it('understands a request for the helper in each language and in Hinglish', () => {
    const ctx = { step: 'FIELDS' as const, expectYesNo: false, inField: true };
    for (const line of ['help', 'I need help', 'call the employee', 'helper please', 'madad', 'koi madad karo', 'મદદ કરો', 'મને મદદ જોઈએ છે', 'मदद चाहिए', 'कर्मचारी को बुलाओ', 'talk to someone']) {
      expect(localInterpret(line, ctx).intent, line).toBe('human_help');
    }
    expect(localInterpret('helper ko bulao', { step: 'WELCOME', expectYesNo: false, inField: false }).intent).toBe('human_help');
  });

  it('does not take a service request or a question about the form for a call', () => {
    expect(localInterpret('help me correct the name on a birth certificate', { step: 'WELCOME', expectYesNo: false, inField: false }).intent).toBe('service');
    expect(localInterpret('what can you help me with?', { step: 'WELCOME', expectYesNo: false, inField: false }).intent).toBe('question');
    const s = birthFields();
    expect(localInterpret('help, what is this?', ctxOf(s)).intent).toBe('what');
  });

  it('keeps answers that mention help, a helper or a clerk as answers, spoken or typed', () => {
    const purpose = run(newSession('en'), 'income certificate', 'yes', ...getSkill('income-certificate')!.gates.map(passing), 'yes', 'Meera Shah', 'yes', '1 lakh', 'yes');
    expect(skillOf(purpose)!.fields[purpose.fieldIdx].id).toBe('purpose');
    for (const answer of ['scholarship help', 'financial help', 'employee verification', 'for a clerk job', 'need help with school admission', 'for government assistance scheme', 'सहायक पद के लिए']) {
      const o = say(purpose, answer);
      expect(o.session.helper, answer).toBeUndefined();
      expect(o.session.awaiting, answer).toBe('confirm');
    }
    const name = run(birthFields(), 'B 2019 04821', 'yes');
    expect(say(name, 'Sahayak Patel').session.pending).toBe('Sahayak Patel');
    const readback = say(name, 'Rudra Patel').session;
    const o = say(readback, 'no, the clerk spelled it wrong');
    expect(o.session.helper).toBeUndefined();
    expect(o.session.answers.correct_name).toBeUndefined();
  });

  it('still hears an explicit request in the middle of a field or a read-back', () => {
    const name = run(birthFields(), 'B 2019 04821', 'yes');
    const readback = say(name, 'Rudra Patel').session;
    for (const line of ['help', 'help please', 'please call the helper', 'मुझे मदद चाहिए', 'મને મદદ જોઈએ છે', 'talk to someone']) {
      expect(say(name, line).session.helper, line).toBe(true);
      expect(say(readback, line).session.helper, line).toBe(true);
      expect(say(readback, line).session.pending, line).toBe('Rudra Patel');
    }
  });

  it('shows "Helper needed", changes nothing else, and asks the current question again', () => {
    const s = run(birthFields(), 'B 2019 04821');
    const o = say(s, 'please call the helper');
    expect(o.session.helper).toBe(true);
    expect(o.session.step).toBe('FIELDS');
    expect(o.session.awaiting).toBe('confirm');
    expect(o.session.pending).toBe('B/2019/04821');
    expect(keys(o)[0]).toBe('helper.calling');
    expect(texts(o)).toMatch(/Correct\?/);
    // The conversation carries on afterwards.
    const next = say(o.session, 'yes').session;
    expect(next.answers.reg_no?.confirmed).toBe(true);
    expect(next.helper).toBe(true);
    expect(helperDone(next).helper).toBe(false);
  });

  it('works before a service is chosen, in the chosen language, and then lists the services', () => {
    const o = say(newSession('hi'), 'कर्मचारी को बुलाओ');
    expect(o.session.helper).toBe(true);
    expect(o.session.step).toBe('WELCOME');
    expect(keys(o)).toEqual(['helper.calling', 'welcome.options']);
    expect(texts(o)).toMatch(/डेस्क सहायक/);
  });

  it('answers a bare "help" at the start with the services, and still routes a named form', () => {
    const start = { step: 'WELCOME' as const, expectYesNo: false, inField: false };
    for (const line of ['help', 'can you help me', 'can you help me?', 'help me with my form', 'madad chahiye', 'मदद', 'મદદ કરો']) {
      expect(localInterpret(line, start), line).toMatchObject({ intent: 'service', value: '' });
      const o = say(newSession('en'), line);
      expect(o.session.helper, line).toBeUndefined();
      expect(keys(o), line).toEqual(['welcome.options']);
    }
    expect(localInterpret('help me fix the name on my birth certificate', start)).toMatchObject({ intent: 'service', value: 'birth-cert-name-correction' });
    const request = run(newSession('en'), 'birth certificate name change');
    const o = say(request, 'help');
    expect(keys(o)).toEqual(['welcome.options', 'request.confirm']);
    expect(o.session.step).toBe('REQUEST');
  });
});

describe('a language Mitra does not speak', () => {
  it('spots Tamil, Telugu, Kannada, Malayalam, Bengali, Gurmukhi, Odia and Urdu, but not our three scripts', () => {
    for (const line of ['எனக்கு உதவி வேண்டும்', 'నాకు సహాయం కావాలి', 'ನನಗೆ ಸಹಾಯ ಬೇಕು', 'എനിക്ക് സഹായം വേണം', 'আমার সাহায্য দরকার', 'ਮੈਨੂੰ ਮਦਦ ਚਾਹੀਦੀ ਹੈ', 'ମୋତେ ସାହାଯ୍ୟ ଦରକାର', 'مجھے مدد چاہیے']) {
      expect(otherScript(line), line).toBe(true);
    }
    for (const line of ['મારે મદદ જોઈએ', 'मुझे मदद चाहिए', 'I need help', 'B/2019/04821', '१५ अगस्त', 'Rudra நன்றி Patel']) {
      expect(otherScript(line), line).toBe(false);
    }
  });

  it('says "I speak Gujarati, Hindi or English" once in each language, each in its own voice, and switches nothing', () => {
    const s = birthFields();
    const o = say(s, 'எனக்கு உதவி வேண்டும்');
    expect(o.say.map((x) => x.lang)).toEqual(['gu', 'hi', 'en']);
    expect(o.say.map((x) => x.text)).toEqual([t('gu', 'lang.unsupported'), t('hi', 'lang.unsupported'), t('en', 'lang.unsupported')]);
    expect(texts(o)).toMatch(/desk helper/);
    expect(o.session).toEqual(s);
  });

  it('answers the same way from the "Other language" chip, before anything is chosen', () => {
    const o = step(newSession('gu'), { intent: 'unsupported_lang', text: '' });
    expect(o.session.lang).toBe('gu');
    expect(o.session.step).toBe('WELCOME');
    expect(o.say).toHaveLength(3);
  });
});

describe('low recognition confidence: "Did you say …?", then "slowly", then typing or the helper', () => {
  it('reads an unsure value back as a question, and still needs a yes', () => {
    const o = heard(birthFields(), 'B 2019 04821', 0.5);
    expect(o.say[0].key).toBe('readback.unsure');
    expect(texts(o)).toMatch(/^Did you say B, 2019, 0 4 8 2 1\?$/);
    expect(o.session.awaiting).toBe('confirm');
    expect(o.session.answers.reg_no).toBeUndefined();
    const yes = say(o.session, 'yes').session;
    expect(yes.answers.reg_no?.confirmed).toBe(true);
    expect(yes.unsure).toBeUndefined();
  });

  it('never skips the yes, even when recognition is sure', () => {
    for (const c of [0.99, undefined]) {
      const o = heard(birthFields(), 'B 2019 04821', c);
      expect(o.say[0].key).toBe('readback.regno');
      expect(o.session.awaiting).toBe('confirm');
      expect(o.session.answers.reg_no).toBeUndefined();
    }
  });

  it('after a "no", asks to say it slowly; after the second, offers typing and the desk helper', () => {
    let o = heard(birthFields(), 'B 2019 04821', 0.4);
    o = say(o.session, 'no');
    expect(o.slow).toBe(true);
    expect(keys(o)).toEqual(['unsure.slow', 'field.reg_no.ask']);
    expect(o.session.awaiting).toBe('value');
    expect(offersTyping(o.session)).toBe(false);
    o = heard(o.session, 'B 2019 04812', 0.6);
    expect(o.say[0].key).toBe('readback.unsure');
    o = say(o.session, 'no, that is wrong');
    expect(keys(o)).toEqual(['retry.keypad']);
    expect(texts(o)).toMatch(/keypad.*desk helper/);
    expect(offersTyping(o.session)).toBe(true);
    // Typing the number then works as usual, with the usual read-back.
    const typed = heard(o.session, 'B/2019/04821');
    expect(typed.say[0].key).toBe('readback.regno');
    expect(say(typed.session, 'yes').session.answers.reg_no?.value).toBe('B/2019/04821');
  });

  it('an unclear try after "say it slowly" is the second failure too', () => {
    const slow = say(heard(birthFields(), 'B 2019 04821', 0.4).session, 'no').session;
    const o = heard(slow, 'umm', 0.3);
    expect(keys(o)).toEqual(['invalid.regno', 'retry.keypad']);
    expect(offersTyping(o.session)).toBe(true);
  });

  it('offers typing, not the keypad, for fields that have a typing box', () => {
    const name = run(birthFields(), 'B 2019 04821', 'yes');
    const o = say(say(name, 'x').session, 'x');
    expect(keys(o)).toEqual(['invalid.person_name', 'retry.type']);
    expect(texts(o)).not.toMatch(/keypad/i);
    expect(offersTyping(o.session)).toBe(true);
  });

  it('a correction in the same breath is read back, not counted as a miss', () => {
    const at = heard(run(birthFields(), 'B 2019 04821', 'yes'), 'Arav Patel', 0.5).session;
    const o = heard(at, 'no, Aarav Patel', 0.95);
    expect(o.session.pending).toBe('Aarav Patel');
    expect(o.session.awaiting).toBe('confirm');
    expect(o.session.unsure).toEqual({ field: 'correct_name', pending: false, misses: 0 });
    // Heard unsurely again: still a question, and a plain "no" now asks to say it slowly.
    const again = heard(at, 'no, Aarav Patel', 0.5);
    expect(again.session.unsure?.pending).toBe(true);
    expect(say(again.session, 'no').slow).toBe(true);
  });

  it('a "no" to a sure value just asks again, as before', () => {
    const o = say(heard(birthFields(), 'B 2019 04821', 0.95).session, 'no');
    expect(o.slow).toBeUndefined();
    expect(keys(o)).toEqual(['field.reg_no.ask']);
  });

  it('a yes or no heard too unsurely to act on is asked again, and the value keeps waiting', () => {
    for (const c of [0.3, 0.59]) {
      for (const pending of [heard(birthFields(), 'B 2019 04821', 0.95).session, heard(birthFields(), 'B 2019 04821', 0.5).session]) {
        for (const line of ['yes', 'no']) {
          const o = heard(pending, line, c);
          expect(o.say[0].key, `${line}@${c}`).toBe('confirm.unsure');
          expect(o.session.awaiting).toBe('confirm');
          expect(o.session.pending).toBe('B/2019/04821');
          expect(o.session.answers.reg_no).toBeUndefined();
          expect(o.slow).toBeUndefined();
        }
      }
    }
    // The question is asked the way it was: "Did you say …?" for a value heard unsurely.
    expect(keys(heard(heard(birthFields(), 'B 2019 04821', 0.5).session, 'yes', 0.4))).toEqual(['confirm.unsure', 'readback.unsure']);
    expect(keys(heard(heard(birthFields(), 'B 2019 04821', 0.95).session, 'yes', 0.4))).toEqual(['confirm.unsure', 'readback.regno']);
    // At ASK_BELOW or above, or with no confidence (typed or tapped), the yes counts.
    expect(heard(heard(birthFields(), 'B 2019 04821', 0.95).session, 'yes', 0.6).session.answers.reg_no?.confirmed).toBe(true);
    expect(heard(heard(birthFields(), 'B 2019 04821', 0.95).session, 'yes').session.answers.reg_no?.confirmed).toBe(true);
  });

  it('typed edits carry no confidence and are never questioned', () => {
    const at = run(birthFields(), 'B 2019 04821', 'yes', 'Arav Patel');
    const o = step(at, { intent: 'set', text: '', local: 'આરવ પટેલ', latin: 'AARAV PATEL', confidence: 0.1 } as Interp);
    expect(o.say.some((x) => x.key === 'readback.unsure')).toBe(false);
  });
});
