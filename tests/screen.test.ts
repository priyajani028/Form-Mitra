import { describe, expect, it } from 'vitest';
import { localInterpret } from '../lib/intents';
import { expectsYesNo, newSession, skillOf, step } from '../lib/engine';
import { faceFor } from '../lib/screen';
import type { Session } from '../lib/types';

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => step(acc, localInterpret(l, ctxOf(acc))).session, s);
const docs = () => run(newSession('en'), 'birth certificate name change', 'yes', 'yes', 'yes');
const fields = () => run(docs(), 'yes');

describe("Mitra's face", () => {
  it('waves hello on the welcome step, whatever the engine mood', () => {
    expect(faceFor('speaking', newSession('en'))).toBe('hello');
    expect(faceFor('idle', newSession('gu'))).toBe('hello');
    expect(faceFor('happy', newSession('en'))).toBe('hello');
  });

  it('keeps listening, thinking and confused as they are', () => {
    const s = fields();
    expect(faceFor('listening', s)).toBe('listening');
    expect(faceFor('thinking', s)).toBe('thinking');
    expect(faceFor('confused', s)).toBe('confused');
    expect(faceFor('confused', newSession('en'))).toBe('confused');
  });

  it('points at the picture while a value is asked or awaited', () => {
    const s = fields();
    expect(s.step).toBe('FIELDS');
    expect(s.awaiting).toBe('value');
    expect(faceFor('speaking', s)).toBe('pointing');
    expect(faceFor('idle', s)).toBe('pointing');
  });

  it('asks while it speaks a yes/no question, and rests after', () => {
    const s = docs();
    expect(s.step).toBe('DOCS');
    expect(faceFor('speaking', s)).toBe('asking');
    expect(faceFor('idle', s)).toBe('idle');
    const confirm = run(fields(), 'B/2019/04821');
    expect(confirm.awaiting).toBe('confirm');
    expect(faceFor('speaking', confirm)).toBe('asking');
  });

  it('shows thumbs up when the engine is happy and when the form is done', () => {
    expect(faceFor('happy', fields())).toBe('thumbs');
    const review = run(fields(), 'B/2019/04821', 'yes', 'Rudra Patel', 'yes', '15 August 2019', 'yes');
    expect(review.step).toBe('REVIEW');
    expect(faceFor('speaking', review, 'review.row')).toBe('pointing');
    expect(faceFor('speaking', review, 'review.done')).toBe('thumbs');
    expect(faceFor('idle', review)).toBe('thumbs');
  });
});
