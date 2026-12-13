/**
 * The engine's building blocks, shared by every other module here and importing none of them: a new session, the clone
 * each entry point mutates, the pending value, reply() and line(), the current form and field, and small paper helpers.
 * Short names: s Session, i Interp, sk Skill, f a field, d a paper.
 */
import type { Lang, Mood, Out, Say, Session, Skill, SkillDoc, SkillField, SpelledValue, Step } from '../types';
import type { NameValue } from '../corrections';
import { t } from '../i18n';
import { QUESTION_INTENTS } from '../modelReply';
import { inline, kindLabel } from '../papers';
import { getSkill } from '../skills';
import { toGujarati, toLatin } from '../speller';

/** The intents that ask something (QUESTION_INTENTS): a question, or "why?", "what is it?", "where do I find it?". */
export const ASKING = new Set<string>(QUESTION_INTENTS);

/**
 * The steps of a form once it is chosen and before it is sent. There a question can be about one of its papers, a paper's
 * alternative tile can be tapped, and asking for another form makes Mitra offer to switch.
 */
export const IN_FORM_STEPS = new Set<Step>(['GATES', 'DOCS', 'FIELDS', 'REVIEW']);

/** A fresh session at the welcome screen, in the language chosen there. */
export function newSession(lang: Lang): Session {
  return {
    lang,
    step: 'WELCOME',
    skillId: null,
    gateIdx: 0,
    blocked: false,
    docMode: 'all',
    docIdx: 0,
    docs: {},
    fieldIdx: 0,
    awaiting: 'value',
    pending: null,
    pendingLatin: null,
    pendingLocal: null,
    prefill: {},
    answers: {},
    retries: 0,
  };
}

/** A deep copy. Every entry point mutates one, so the session it was given never changes. */
export const clone = (s: Session): Session => JSON.parse(JSON.stringify(s)) as Session;

/** Holds a value until the person confirms it: the value as said, and a name's Latin and Gujarati spellings. */
export function holdPending(s: Session, v: SpelledValue<null>): void {
  s.pending = v.value;
  s.pendingLatin = v.latin ?? null;
  s.pendingLocal = v.local ?? null;
}

/** Drops the value waiting for a yes, with its spellings. */
export function clearPending(s: Session): void {
  s.pending = null;
  s.pendingLatin = null;
  s.pendingLocal = null;
}

/** The value waiting for a yes, as a name with both spellings (made from the value when they are not stored). */
export const pendingName = (s: Session): NameValue => ({ value: s.pending ?? '', latin: s.pendingLatin ?? toLatin(s.pending ?? ''), local: s.pendingLocal ?? toGujarati(s.pending ?? '') });

/** One sentence from i18n/ by key. A line with no values filled in is fixed: its audio can be kept for the next person. */
export const line = (lang: Lang, key: string, vars?: Record<string, string | number>, focus?: string): Say => ({
  key,
  text: t(lang, key, vars),
  fixed: !vars,
  focus,
});

/** The engine's answer to a turn: the session after it, the lines to say, and Mitra's face. */
export function reply(s: Session, say: Say[], mood: Mood = 'speaking', extra: Partial<Out> = {}): Out {
  return { session: s, say, mood, ...extra };
}

/** The form being filled, or null before one is chosen. */
export function skillOf(s: Session): Skill | null {
  return getSkill(s.skillId);
}

/** The field being asked or read back. */
export function currentField(s: Session): SkillField | null {
  const sk = skillOf(s);
  return sk ? sk.fields[s.fieldIdx] ?? null : null;
}

/** The field has a confirmed answer that is not blank. */
export const isFilled = (s: Session, id: string): boolean => !!s.answers[id]?.confirmed && !!s.answers[id].value;

/** A paper the form asks for only if the person has it (`"required": false`): never "missing". */
export const optionalDoc = (d: SkillDoc): boolean => d.required === false;

export const docOf = (sk: Skill | null, id: string | null | undefined): SkillDoc | null => (id ? sk?.documents.find((d) => d.id === id) ?? null : null);

export const docName = (s: Session, id: string): string => {
  const d = skillOf(s)?.documents.find((x) => x.id === id);
  return d ? t(s.lang, d.labelKey) : id;
};

/** The form's papers the person has not yet said they have or lack. */
export const undecidedDocs = (s: Session): string[] => skillOf(s)?.documents.filter((d) => s.docs[d.id] === undefined).map((d) => d.id) ?? [];

/** A paper's name and a kind's name inside a sentence ("Noted: ration card instead of address proof"). */
export const docIn = (s: Session, id: string): string => inline(s.lang, docName(s, id));
export const kindIn = (lang: Lang, kind: string): string => inline(lang, kindLabel(lang, kind));

/** A paper said to be there or not: anything noted in its place is dropped. */
export function setDoc(s: Session, id: string, v: boolean): void {
  s.docs[id] = v;
  if (s.alts?.[id]) delete s.alts[id];
}

/** The paper has been said to be missing at this papers step (offered, noted or named): the closing line does not name it again. */
export const markSeen = (s: Session, id: string) => {
  s.altSeen = Array.from(new Set([...(s.altSeen ?? []), id]));
};
