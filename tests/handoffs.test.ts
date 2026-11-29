import { describe, expect, it } from 'vitest';
import { localInterpret } from '../lib/intents';
import { expectsYesNo, helperDone, newSession, skillOf, step } from '../lib/engine';
import { getSkill } from '../lib/skills';
import type { Out, Session } from '../lib/types';

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const keys = (o: Out) => o.say.map((x) => x.key);

const birth = getSkill('birth-cert-name-correction')!;
const passing = (g: { pass: boolean }) => (g.pass ? 'yes' : 'no');
/** The right answer to every rule question comes from the pack, so these tests do not depend on how many there are. */
const birthFields = () => run(newSession('en'), 'birth certificate name change', 'yes', ...birth.gates.map(passing), 'yes');

describe('the desk helper, from anywhere', () => {
  it('understands a request for the helper in each language and in Hinglish', () => {
    const ctx = { step: 'FIELDS' as const, expectYesNo: false, inField: true };
    for (const line of ['help', 'I need help', 'call the employee', 'helper please', 'madad', 'koi madad karo', 'મદદ કરો', 'મને મદદ જોઈએ છે', 'मदद चाहिए', 'कर्मचारी को बुलाओ', 'talk to someone']) {
      expect(localInterpret(line, ctx).intent, line).toBe('human_help');
    }
    expect(localInterpret('madad chahiye', { step: 'WELCOME', expectYesNo: false, inField: false }).intent).toBe('human_help');
  });

  it('does not take a service request or a question about the form for a call', () => {
    expect(localInterpret('help me correct the name on a birth certificate', { step: 'WELCOME', expectYesNo: false, inField: false }).intent).toBe('service');
    expect(localInterpret('what can you help me with?', { step: 'WELCOME', expectYesNo: false, inField: false }).intent).toBe('question');
    const s = birthFields();
    expect(localInterpret('help, what is this?', ctxOf(s)).intent).toBe('what');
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

  it('works before a service is chosen, and in the chosen language', () => {
    const o = say(newSession('hi'), 'मदद');
    expect(o.session.helper).toBe(true);
    expect(o.session.step).toBe('WELCOME');
    expect(texts(o)).toMatch(/डेस्क सहायक/);
  });
});
