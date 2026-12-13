import type { Lang, Session, SkillField } from '../types';
import { getSkill } from '../skills';
import { keypadOnly } from '../privacy';
import { papersForRecord, type PaperRecord } from './papers';

/**
 * What a confirmed form sends to the counter (POST /api/submit), and what the server keeps of it after its check.
 * buildPayload makes it from the session in the browser. Kept: the form's id, the language, the confirmed answers (never
 * a private number) and the papers list. Nothing the person said is kept: no audio, no transcript, no unconfirmed value.
 */

/** A kept answer: the value as confirmed, and for a name both spellings. */
export interface StoredAnswer {
  value: string;
  latin?: string;
  local?: string;
}

export interface SubmitPayload {
  /** The browser's random submission id. Sending the same id again updates the same record and keeps its token. */
  id: string;
  skillId: string;
  lang: Lang;
  answers: Record<string, StoredAnswer & { confirmed: true }>;
  papers: PaperRecord[];
}

/** What the server keeps after checking a payload. */
export interface CleanSubmission {
  submissionId: string;
  skillId: string;
  lang: Lang;
  answers: Record<string, StoredAnswer>;
  papers: PaperRecord[];
}

/** A submission id: 22 to 64 letters, digits, dashes or underscores (newSubmissionId makes 32 hex characters). */
export const SUBMISSION_ID = /^[A-Za-z0-9_-]{22,64}$/;

/** A field whose value may be kept for the counter: never a private number (Aadhaar, mobile), which stays in this tab only. */
export const keepable = (f: SkillField): boolean => !f.sensitive && !keypadOnly(f);

/** The confirmed answers and the papers, for POST /api/submit. Skipped, unconfirmed and private values are left out. */
export function buildPayload(s: Session, id: string): SubmitPayload | null {
  const sk = getSkill(s.skillId);
  if (!sk) return null;
  const answers: SubmitPayload['answers'] = {};
  for (const f of sk.fields) {
    const a = s.answers[f.id];
    if (!a || !a.confirmed || a.skipped || !a.value || !keepable(f)) continue;
    answers[f.id] = { value: a.value, confirmed: true, ...(f.type === 'person_name' && a.latin ? { latin: a.latin } : {}), ...(f.type === 'person_name' && a.local ? { local: a.local } : {}) };
  }
  return { id, skillId: sk.id, lang: s.lang, answers, papers: papersForRecord(s) };
}

/** A random submission id (32 hex characters). getRandomValues works on plain http too, where randomUUID does not. */
export function newSubmissionId(fill: (a: Uint8Array) => Uint8Array = (a) => globalThis.crypto.getRandomValues(a)): string {
  return Array.from(fill(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}
