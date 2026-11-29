import { describe, expect, it } from 'vitest';
import { localInterpret, stripPolarity } from '../lib/intents';
import { expectsYesNo, newSession, skillOf, step } from '../lib/engine';
import type { FieldType, Lang, Out, Session } from '../lib/types';

/** Correcting a value at its read-back, replayed turn by turn through the engine, the way the screen drives it. */

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const say = (s: Session, text: string): Out => step(s, localInterpret(text, ctxOf(s)));
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => say(acc, l).session, s);
const texts = (o: Out) => o.say.map((x) => x.text).join(' ');
const BIRTH = 'birth certificate name change';
const INCOME = 'I need an income certificate';

/**
 * Asked for the first field of a type. Each gate is answered from the pack itself (the answer that passes it) and the papers
 * with "yes", then the question moves straight to that field, so a pack that gains a gate or a field does not break these tests.
 */
function atField(lang: Lang, type: FieldType, request = BIRTH): Session {
  let s = run(newSession(lang), request, 'yes');
  for (const g of skillOf(s)!.gates) s = say(s, g.pass ? 'yes' : 'no').session;
  s = say(s, 'yes').session;
  const idx = skillOf(s)!.fields.findIndex((f) => f.type === type);
  expect(s.step).toBe('FIELDS');
  expect(idx).toBeGreaterThanOrEqual(0);
  return { ...s, fieldIdx: idx, awaiting: 'value', pending: null, pendingLatin: null, pendingLocal: null };
}

describe('conversation: a correction keeps its digits', () => {
  it('hears "no, B 2019 04812" at a registration-number read-back', () => {
    const at = say(atField('en', 'regno'), 'B 2019 04821').session;
    expect(at.pending).toBe('B/2019/04821');
    expect(say(at, 'no, B 2019 04812').session.pending).toBe('B/2019/04812');
    expect(say(at, 'no, B/2019/04812').session.pending).toBe('B/2019/04812');
    expect(say(at, 'ના, ૨૦૧૯૦૪૮૧૨').session.pending).toBe('B/2019/04812');
  });

  it('hears a whole new date or amount after a no', () => {
    const date = say(atField('en', 'date'), '15 August 2019').session;
    expect(say(date, 'no, 16 August 2019').session.pending).toBe('2019-08-16');
    expect(say(date, 'no, 16/08/2019').session.pending).toBe('2019-08-16');
    const amount = say(atField('en', 'amount', INCOME), '1 lakh').session;
    expect(amount.pending).toBe('100000');
    expect(say(amount, 'no, 1,50,000').session.pending).toBe('150000');
    expect(say(amount, 'nahi, 150000').session.pending).toBe('150000');
  });

  it('keeps numbers, with their slashes, when it drops the yes and no words', () => {
    expect(stripPolarity('no, B 2019 04812')).toBe('B 2019 04812');
    expect(stripPolarity('no 15/08/2019')).toBe('15/08/2019');
    expect(stripPolarity('નહીં ૧૫ ઓગસ્ટ ૨૦૧૯')).toBe('૧૫ ઓગસ્ટ ૨૦૧૯');
    expect(stripPolarity('no it is 1,20,000')).toBe('it is 1,20,000');
  });
});
