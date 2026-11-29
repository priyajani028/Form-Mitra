import type { Out, Session } from './types';
import { reopenReview } from './engine';

/**
 * Helpers for the print page: the countdown back to the welcome screen (pure), and the one-time "go back to edit" flag in
 * sessionStorage. Nothing here changes the conversation: a resumed session is moved back to the review by `reopenReview`
 * in lib/engine.ts.
 */

/* ------------------------------ countdown ------------------------------ */

/**
 * Kept as a deadline on the wall clock, not as a count of ticks, so it stays right when the browser slows timers down
 * (a hidden tab, a busy phone) and when a blocking print dialog stops the page's scripts.
 */
export interface Countdown {
  /** When it reaches zero (ms, the same clock as `now`). */
  endsAt: number;
  /** Set while the print dialog is open: the time left is frozen from this moment. */
  pausedAt: number | null;
}

/**
 * - `tick`: time passing. A pause that has lasted `maxPauseMs` (the print page uses the countdown's own length) starts the
 *   countdown again, in case a browser never says the print dialog closed: the sheet is never left on screen for good.
 * - `beforeprint`: the print dialog opens, so the countdown pauses.
 * - `afterprint`: the dialog closed (printed or cancelled; browsers do not say which). The countdown starts again from the
 *   full time, so the person has time to collect the paper, check it, print again or go back and change something.
 * - `touch`: a tap or key on the page. While paused it means the dialog is gone, so it starts again; otherwise nothing.
 */
export type CountdownEvent = 'tick' | 'beforeprint' | 'afterprint' | 'touch';

export function startCountdown(totalMs: number, now: number): Countdown {
  return { endsAt: now + totalMs, pausedAt: null };
}

export function nextCountdown(c: Countdown, ev: CountdownEvent, now: number, opts: { totalMs: number; maxPauseMs: number }): Countdown {
  const paused = c.pausedAt !== null;
  switch (ev) {
    case 'beforeprint':
      return paused ? c : { ...c, pausedAt: now };
    case 'afterprint':
      return startCountdown(opts.totalMs, now);
    case 'touch':
      return paused ? startCountdown(opts.totalMs, now) : c;
    case 'tick':
      return paused && now - (c.pausedAt as number) >= opts.maxPauseMs ? startCountdown(opts.totalMs, now) : c;
  }
}

export function remainingMs(c: Countdown, now: number): number {
  return Math.max(0, c.endsAt - (c.pausedAt ?? now));
}

/** Whole seconds left, rounded up: the clock shows 0:00 only when the time is really up. */
export function secondsLeft(ms: number): number {
  return Math.max(0, Math.ceil(ms / 1000));
}

/** "02:00", "01:05", "00:09". */
export function clockText(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** The moments the remaining time is announced to screen readers (and the 30 s reminder is spoken). */
export const ANNOUNCE_AT = [60, 30, 10] as const;

/**
 * The announcement mark passed between two readings of the seconds left, if any. When a slowed-down timer skips past more
 * than one, the lowest wins, since that is the one that is true now. Going up (a restart after printing) announces nothing.
 */
export function crossedMark(prevSecs: number, secs: number, marks: readonly number[] = ANNOUNCE_AT): number | null {
  const hit = marks.filter((m) => prevSecs > m && secs <= m && secs > 0);
  return hit.length ? Math.min(...hit) : null;
}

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
