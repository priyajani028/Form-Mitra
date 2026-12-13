import type { FieldType, Mood, Say, Session, Skill, SkillField } from './types';
import { currentField, missingFields, skillOf } from './engine';
import { keypadOnly } from './privacy';

/**
 * Pure helpers that turn the session into what the screen shows. Nothing here changes state:
 * that happens only in lib/engine.ts.
 */

/**
 * The pose Mitra shows. The engine says how the turn went (speaking, happy, confused...); the screen adds what
 * Mitra is doing: waving hello on the welcome step, pointing at the picture while it waits for a value,
 * asking while it speaks a question, thumbs up when something is confirmed.
 * `sayKey` is the line being spoken right now, if any.
 */
export function faceFor(mood: Mood, s: Session, sayKey?: string | null): Mood {
  if (mood === 'listening' || mood === 'thinking' || mood === 'confused') return mood;
  if (s.step === 'WELCOME') return 'hello';
  // Reading the form aloud: point at it, then thumbs up at "everything is right".
  if (s.step === 'REVIEW' && sayKey) return sayKey === 'review.done' ? 'thumbs' : 'pointing';
  if (mood === 'happy' || mood === 'thumbs') return 'thumbs';
  if (s.step === 'PRINT') return 'thumbs';
  if (s.step === 'REVIEW') {
    if (mood === 'idle') return missingFields(s).length ? 'idle' : 'thumbs';
    return 'pointing';
  }
  if (s.step === 'FIELDS' && s.awaiting === 'value' && !s.blocked) return 'pointing';
  if (mood === 'speaking' || mood === 'asking') return 'asking';
  return mood;
}

/**
 * The bubble's line on the review step. While the rows are read aloud (each one highlighted in turn), the bubble keeps
 * the line that introduced them; otherwise it shows the latest line that is not a row.
 * `now` is the line being spoken, if any (from speakAll's onItem).
 */
export function reviewLine(say: Say[], now: Say | null, fallback: string): string {
  const upto = now && say.includes(now) ? say.indexOf(now) : say.length - 1;
  for (let i = upto; i >= 0; i--) if (!say[i].focus) return say[i].text;
  return fallback;
}

/** Changes whenever the main card should change: a new step, rule or field, or a stop at a rule. Not on a read-back. */
export function sceneKey(s: Session): string {
  if (s.blocked) return 'blocked';
  if (s.step === 'GATES') return `GATES:${s.gateIdx}`;
  if (s.step === 'FIELDS') return `FIELDS:${s.fieldIdx}`;
  return s.step;
}

export type StageKind = 'request' | 'rules' | 'papers' | 'field' | 'review' | 'print';
export interface Stage {
  id: string;
  kind: StageKind;
  /** The stage's name, read out as the progress bar's value. */
  labelKey: string;
}

/** One progress dot per stage: the request, the rules (if the form has any), the papers, each field, review, print. */
export function stagesOf(skill: Skill | null): Stage[] {
  const request: Stage = { id: 'request', kind: 'request', labelKey: 'stage.request' };
  if (!skill) return [request];
  return [
    request,
    ...(skill.gates.length ? [{ id: 'rules', kind: 'rules' as const, labelKey: 'stage.rules' }] : []),
    { id: 'papers', kind: 'papers', labelKey: 'stage.papers' },
    ...skill.fields.map((f) => ({ id: `field:${f.id}`, kind: 'field' as const, labelKey: f.labelKey })),
    { id: 'review', kind: 'review', labelKey: 'stage.review' },
    { id: 'print', kind: 'print', labelKey: 'stage.print' },
  ];
}

/** Which of stagesOf(skill) the session is on. */
export function stageIndex(s: Session): number {
  const stages = stagesOf(skillOf(s));
  const at = (id: string) => Math.max(0, stages.findIndex((x) => x.id === id));
  switch (s.step) {
    case 'WELCOME':
    case 'REQUEST':
      return 0;
    case 'GATES':
      return at('rules');
    case 'DOCS':
      return at('papers');
    case 'FIELDS': {
      const f = skillOf(s)?.fields[s.fieldIdx];
      return f ? at(`field:${f.id}`) : at('papers');
    }
    case 'REVIEW':
      return at('review');
    case 'PRINT':
      return at('print');
  }
}

/** What the conversation is doing right now: waiting, listening, working out what was said, or speaking. */
export type Phase = 'idle' | 'listening' | 'processing' | 'speaking';

/**
 * The text key of the mic's label: what Mitra is doing, or what a tap on the mic does ("Say yes or no" at a yes / no
 * question, otherwise "Press and speak"). `paused`: she was asked to wait and listens again only on a tap.
 */
export function micLabelKey(phase: Phase, started: boolean, paused: boolean, yesNo: boolean): string {
  if (phase === 'listening') return 'mic.listening';
  if (phase === 'processing') return 'mic.thinking';
  if (phase === 'speaking') return 'ui.speaking';
  return started && !paused && yesNo ? 'mic.yesno' : 'mic.press';
}

/** How many empty slots the field box shows while a value is asked: about as many as the value has characters. */
export function slotCount(field: Pick<SkillField, 'type'> | null | undefined): number {
  switch (field?.type) {
    case 'regno':
      return 11;
    case 'date':
      return 8;
    case 'amount':
      return 7;
    default:
      return 10;
  }
}

/** The icon beside a field's row on the review card. */
export type FieldIcon = 'hash' | 'calendar' | 'doc' | 'person';

export function fieldIcon(type: FieldType): FieldIcon {
  if (type === 'regno' || type === 'amount') return 'hash';
  if (type === 'date') return 'calendar';
  if (type === 'text') return 'doc';
  return 'person';
}

/**
 * Whether the asked value goes on the keypad (a private number, a registration number): its keypad button stays in the
 * dock, and the keypad opens instead of the typing box.
 */
export function usesKeypad(s: Session): boolean {
  const f = currentField(s);
  return s.step === 'FIELDS' && !!f && s.awaiting === 'value' && (f.type === 'regno' || keypadOnly(f));
}
