import { expect } from 'vitest';
import { getSkill } from '../lib/skills';
import { newSession, step } from '../lib/engine';
import { mergeReply, prepareTurn, readReply, type ModelReply } from '../lib/turn';
import type { Interp, Lang, Out, Session, SkillField } from '../lib/types';

/**
 * Shared helpers for the "understanding" tests: reach any point of a form, then say one sentence there, offline (the local
 * rules alone, as when the model is down) or with a model's label, the way the screen's turn loop
 * (components/start/useTurnLoop.ts) does.
 */

export const keys = (o: Out): string[] => o.say.map((x) => x.key);
export const YES_WORD: Record<Lang, string> = { en: 'yes', hi: 'हाँ', gu: 'હા' };
export const NO_WORD: Record<Lang, string> = { en: 'no', hi: 'नहीं', gu: 'ના' };

/** A dummy value of each field type, as a confirmed answer would hold it. */
export function dummyValue(f: SkillField): string {
  switch (f.type) {
    case 'date':
      return '15 August 2019';
    case 'regno':
      return 'B/2019/04821';
    case 'digits':
      return '0614 0712 3456';
    case 'amount':
      return '120000';
    case 'text':
      return 'scholarship';
    default:
      return 'Rudra Patel';
  }
}

/**
 * A session at one point of a form: `confirm` (the form's own yes-or-no), `gate` (the first rule question) or `gate:<id>`,
 * `docs`, `docs-alt:<paper>` (its alternatives offered), `field:<id>` (its value asked), `readback:<id>` (its value read
 * back) or `review`.
 */
export function at(form: string, lang: Lang, point: string): Session {
  const sk = getSkill(form)!;
  const [where, id] = point.split(':');
  const say = (s: Session, i: Interp) => step(s, i).session;
  let s = say(newSession(lang), { intent: 'service', text: '', value: form });
  if (where === 'confirm') return s;
  s = say(s, { intent: 'yes', text: YES_WORD[lang] });
  for (const g of sk.gates) {
    if (where === 'gate' && (!id || id === g.id)) return s;
    s = say(s, { intent: g.pass ? 'yes' : 'no', text: g.pass ? YES_WORD[lang] : NO_WORD[lang] });
  }
  if (where === 'docs') return s;
  if (where === 'docs-alt') return say(s, { intent: 'doc', text: '', docs: { [id]: false } });
  s = say(s, { intent: 'yes', text: YES_WORD[lang] });
  for (const f of sk.fields) {
    if ((where === 'field' || where === 'readback') && (!id || id === f.id)) {
      return where === 'readback' ? say(s, { intent: 'value', text: dummyValue(f), value: dummyValue(f) }) : s;
    }
    s = say(s, { intent: 'value', text: dummyValue(f), value: dummyValue(f) });
    s = say(s, { intent: 'yes', text: YES_WORD[lang] });
  }
  expect(s.step).toBe('REVIEW');
  return s;
}

/** One spoken sentence with the model down: the local rules' label goes to the engine. */
export function offline(s: Session, text: string): Out & { label: Interp } {
  const p = prepareTurn(s, text, { source: 'voice' });
  return { ...step(s, p.local), label: p.local };
}

/** One spoken sentence with a model's reply, merged as the screen merges it (lib/turn/merge.ts mergeReply). */
export function withModel(s: Session, text: string, reply: Partial<ModelReply>): Out & { label: Interp } {
  const p = prepareTurn(s, text, { source: 'voice' });
  const j = readReply({ value: '', fields: {}, docs: {}, service: '', choices: [], faq: '', answer: '', sources: [], ack: '', confidence: 0.9, ...reply });
  const i = p.fast ? p.local : mergeReply(s, p, j);
  return { ...step(s, i), label: i };
}

/** The parts of a session that say what was decided: nothing of these changes on a question. */
export function decided(s: Session) {
  return { step: s.step, skillId: s.skillId, gateIdx: s.gateIdx, blocked: s.blocked, docs: s.docs, fieldIdx: s.fieldIdx, awaiting: s.awaiting, pending: s.pending, answers: s.answers };
}
