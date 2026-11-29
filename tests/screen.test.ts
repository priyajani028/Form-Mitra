import { describe, expect, it } from 'vitest';
import { localInterpret } from '../lib/intents';
import { expectsYesNo, newSession, skillOf, step } from '../lib/engine';
import { faceFor, reviewLine, sceneKey, stageIndex, stagesOf } from '../lib/screen';
import { getSkill } from '../lib/skills';
import { t } from '../lib/i18n';
import type { Session } from '../lib/types';

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => step(acc, localInterpret(l, ctxOf(acc))).session, s);
const birth = getSkill('birth-cert-name-correction')!;
// Each rule answered the way that lets the person go on (read from the skill, so a new rule needs no test change).
const passing = birth.gates.map((g) => (g.pass ? 'yes' : 'no'));
const docs = () => run(newSession('en'), 'birth certificate name change', 'yes', ...passing);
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
    expect(faceFor('happy', review, 'review.intro')).toBe('pointing');
    expect(faceFor('speaking', review, 'review.done')).toBe('thumbs');
    expect(faceFor('idle', review)).toBe('thumbs');
  });
});

describe('progress dots', () => {
  it('has one dot per stage: request, rules, papers, each field, review, print', () => {
    expect(stagesOf(null).map((x) => x.kind)).toEqual(['request']);
    const birth = stagesOf(getSkill('birth-cert-name-correction'));
    expect(birth.map((x) => x.kind)).toEqual(['request', 'rules', 'papers', 'field', 'field', 'field', 'review', 'print']);
    expect(new Set(birth.map((x) => x.id)).size).toBe(birth.length);
  });

  it('names every stage in all three languages', () => {
    for (const st of stagesOf(birth)) for (const lang of ['gu', 'hi', 'en'] as const) expect(t(lang, st.labelKey), `${lang}:${st.labelKey}`).not.toBe(st.labelKey);
  });

  it('leaves out the rules dot for a form without rules', () => {
    const sk = getSkill('income-certificate')!;
    expect(stagesOf({ ...sk, gates: [] }).some((x) => x.kind === 'rules')).toBe(false);
  });

  it('moves along with the conversation', () => {
    expect(stageIndex(newSession('en'))).toBe(0);
    const gates = run(newSession('en'), 'birth certificate name change', 'yes');
    expect(gates.step).toBe('GATES');
    expect(stageIndex(gates)).toBe(1);
    expect(stageIndex(run(gates, passing[0]))).toBe(1);
    expect(stageIndex(docs())).toBe(2);
    expect(stageIndex(fields())).toBe(3);
    expect(stageIndex(run(fields(), 'B/2019/04821', 'yes'))).toBe(4);
    const review = run(fields(), 'B/2019/04821', 'yes', 'Rudra Patel', 'yes', '15 August 2019', 'yes');
    expect(stageIndex(review)).toBe(6);
    expect(stageIndex(run(review, 'yes'))).toBe(7);
  });
});

describe('scene key (when the main card cross-fades)', () => {
  it('changes with the step, the rule and the field, but not on a read-back', () => {
    const f0 = fields();
    const readback = run(f0, 'B/2019/04821');
    expect(sceneKey(readback)).toBe(sceneKey(f0));
    const f1 = run(readback, 'yes');
    expect(sceneKey(f1)).not.toBe(sceneKey(f0));
    expect(sceneKey(docs())).not.toBe(sceneKey(f0));
    const g0 = run(newSession('en'), 'birth certificate name change', 'yes');
    expect(g0.step).toBe('GATES');
    expect(sceneKey(run(g0, passing[0]))).not.toBe(sceneKey(g0));
    expect(sceneKey(run(g0, passing[0] === 'yes' ? 'no' : 'yes'))).toBe('blocked');
  });
});

describe('review bubble line', () => {
  const say = [
    { key: 'review.intro', text: 'Now I will read', fixed: true },
    { key: 'review.row', text: 'Reg: B/2019/04821', fixed: false, focus: 'reg_no' },
    { key: 'review.row', text: 'Name: Rudra', fixed: false, focus: 'correct_name' },
    { key: 'review.done', text: 'All right', fixed: true },
  ];
  it('keeps the intro while rows are read, then shows the last line', () => {
    expect(reviewLine(say, say[0], 'x')).toBe('Now I will read');
    expect(reviewLine(say, say[2], 'x')).toBe('Now I will read');
    expect(reviewLine(say, say[3], 'x')).toBe('All right');
    expect(reviewLine(say, null, 'x')).toBe('All right');
    expect(reviewLine([], null, 'fallback')).toBe('fallback');
  });
});
