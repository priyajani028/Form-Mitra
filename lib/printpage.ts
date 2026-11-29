import type { Out, Session } from './types';
import { reopenReview } from './engine';

/**
 * Helpers for the print page: the printed checklist (pure), and the one-time "go back to edit" flag in sessionStorage.
 * Nothing here changes the conversation: a resumed session is moved back to the review by `reopenReview` in lib/engine.ts.
 */

/* ------------------------------- the sheet ------------------------------- */

/**
 * The note after a paper on the printed checklist: none when the person has it, "(if you have it)" for a paper the form
 * marks optional, else "(missing)". Reads `optional` defensively, so it works before and after the engine sets it.
 */
export function paperNoteKey(p: { have: boolean; optional?: boolean }): string | null {
  if (p.have) return null;
  return p.optional === true ? 'print.optional' : 'print.missing';
}

/* --------------------------- go back to edit --------------------------- */

export const SESSION_KEY = 'formmitra.session';
/** Set by "Go back to edit"; the welcome screen reads it once, on its next mount, and removes it. */
export const RESUME_KEY = 'formmitra.resume';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const storage = (store?: Store): Store => store ?? window.sessionStorage;

export function markResume(store?: Store): void {
  try {
    storage(store).setItem(RESUME_KEY, '1');
  } catch {
    /* storage blocked: the welcome screen will simply start fresh */
  }
}

/**
 * The printed session to take back to the review, when "Go back to edit" asked for it; otherwise null. The flag goes either
 * way, so a later reload or Back never brings the session back. Only a session that reached the print step is returned.
 */
export function takeResume(store?: Store): Session | null {
  try {
    const st = storage(store);
    const flag = st.getItem(RESUME_KEY);
    st.removeItem(RESUME_KEY);
    if (flag !== '1') return null;
    const raw = st.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<Session> | null;
    return s && typeof s === 'object' && s.step === 'PRINT' && typeof s.skillId === 'string' ? (s as Session) : null;
  } catch {
    return null;
  }
}

/** What the welcome screen does on mount after "Go back to edit": the engine's move back to the review, or null. */
export function resumeFromPrint(store?: Store): Out | null {
  const s = takeResume(store);
  const out = s ? reopenReview(s) : null;
  return out?.session.step === 'REVIEW' ? out : null;
}

/** Start now, the end of the countdown and the end of an applicant: the session and any pending flag are removed. */
export function wipeStored(store?: Store): void {
  try {
    const st = storage(store);
    st.removeItem(SESSION_KEY);
    st.removeItem(RESUME_KEY);
  } catch {
    /* storage blocked: nothing was kept there */
  }
}
