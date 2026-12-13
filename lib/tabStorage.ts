import type { Out, Session } from './types';
import { reopenReview } from './engine';
import type { Countdown } from './countdown';

/**
 * What this tab keeps in sessionStorage between the screens, and how it goes: the session (SESSION_KEY), the one-time
 * "Go back to edit" flag (RESUME_KEY), the print page's countdown (COUNTDOWN_KEY) and the counter's submission id
 * (SUBMIT_KEY, lib/submit/send.ts). wipeStored removes all four. Nothing here changes the conversation: a resumed session
 * goes back to the review through reopenReview in lib/engine/step.ts.
 */

export const SESSION_KEY = 'formmitra.session';
/** Set by "Go back to edit"; the welcome screen reads it once, on its next mount, and removes it. */
export const RESUME_KEY = 'formmitra.resume';
/**
 * The print page's countdown, next to the session, so a reload resumes it instead of starting again. It lives only while
 * the print page is open: the welcome screen removes it on every mount, and so does every wipe.
 */
export const COUNTDOWN_KEY = 'formmitra.printEnds';
/** The counter submission id, with the token and payload signature of the last save (lib/submit/send.ts). */
export const SUBMIT_KEY = 'formmitra.submit';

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
    // Back at the review, a later print starts a new countdown.
    st.removeItem(COUNTDOWN_KEY);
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

/**
 * Start now, the end of the countdown and the end of an applicant: the session, its countdown, any flag and the submission
 * id (with its token) are removed, so the next person's form can never update this one's record.
 */
export function wipeStored(store?: Store): void {
  try {
    const st = storage(store);
    st.removeItem(SESSION_KEY);
    st.removeItem(RESUME_KEY);
    st.removeItem(COUNTDOWN_KEY);
    st.removeItem(SUBMIT_KEY);
  } catch {
    /* storage blocked: nothing was kept there */
  }
}

export function saveCountdown(c: Countdown, store?: Store): void {
  try {
    storage(store).setItem(COUNTDOWN_KEY, JSON.stringify({ endsAt: c.endsAt, pausedAt: c.pausedAt }));
  } catch {
    /* storage blocked: a reload simply starts the countdown again */
  }
}

/** The stored countdown, or null when there is none or it is not one this page wrote. */
export function loadCountdown(store?: Store): Countdown | null {
  try {
    const raw = storage(store).getItem(COUNTDOWN_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { endsAt?: unknown; pausedAt?: unknown } | null;
    const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
    if (!v || !num(v.endsAt) || !(v.pausedAt === null || num(v.pausedAt))) return null;
    return { endsAt: v.endsAt, pausedAt: v.pausedAt };
  } catch {
    return null;
  }
}
