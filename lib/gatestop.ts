import type { Out, Session } from './types';
import { failedGate, paperStop, promptFor } from './engine';
import { countdownUp, restoreCountdown, type Countdown } from './countdown';
import { SESSION_KEY } from './tabStorage';
import { PRINT_RETURN_MS } from './thresholds';

/**
 * A failed rule check, or a stop at a paper the form cannot be done without (paperStop in lib/engine), goes back to the
 * welcome screen by itself, like the print page: two minutes after Mitra has said why,
 * the session is wiped. The countdown is the print page's (lib/countdown.ts, a deadline on the wall clock), kept in
 * sessionStorage under its own key so a reload carries on with the time that was left. "Change my answer" ends it.
 * Nothing here changes the conversation: that happens only in lib/engine.
 */

/** Two minutes, the same as the print page. */
export const GATE_RETURN_MS = PRINT_RETURN_MS;

/** The countdown of a failed rule check. Removed when the stop ends, on every wipe and on every mount that does not resume it. */
export const GATE_COUNTDOWN_KEY = 'formmitra.gateEnds';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const storage = (store?: Store): Store => store ?? window.sessionStorage;

export function saveGateCountdown(c: Countdown, store?: Store): void {
  try {
    storage(store).setItem(GATE_COUNTDOWN_KEY, JSON.stringify({ endsAt: c.endsAt, pausedAt: c.pausedAt }));
  } catch {
    /* storage blocked: a reload simply goes back to the start */
  }
}

/** The stored countdown, or null when there is none or it is not one this app wrote. */
export function loadGateCountdown(store?: Store): Countdown | null {
  try {
    const raw = storage(store).getItem(GATE_COUNTDOWN_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { endsAt?: unknown; pausedAt?: unknown } | null;
    const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
    if (!v || !num(v.endsAt) || !(v.pausedAt === null || num(v.pausedAt))) return null;
    return { endsAt: v.endsAt, pausedAt: v.pausedAt };
  } catch {
    return null;
  }
}

export function clearGateCountdown(store?: Store): void {
  try {
    storage(store).removeItem(GATE_COUNTDOWN_KEY);
  } catch {
    /* storage blocked: nothing was kept there */
  }
}

/**
 * What the welcome screen does on mount after a reload at a failed rule check whose countdown had started: the same stop
 * again, its lines said again, and the countdown carrying on with the time that was left. A countdown whose time ran out
 * meanwhile, or any other session, is not resumed (null), and the stored countdown is removed.
 */
export function resumeFromGate(store?: Store, now: number = Date.now()): Out | null {
  try {
    const st = storage(store);
    const saved = loadGateCountdown(st);
    const raw = saved ? st.getItem(SESSION_KEY) : null;
    const s = raw ? (JSON.parse(raw) as Session | null) : null;
    const live = !!saved && !countdownUp(restoreCountdown(saved, now, GATE_RETURN_MS), now);
    // Only the stop comes back: anything heard with the request (a name, a number) is left behind, as on every other reload.
    if (live && s && typeof s === 'object' && s.blocked === true && typeof s.skillId === 'string' && (failedGate(s) || paperStop(s)) && !Object.keys(s.answers ?? {}).length) {
      const stop: Session = { ...s, prefill: {}, pending: null, pendingLatin: null, pendingLocal: null };
      return { session: stop, say: promptFor(stop), mood: 'confused' };
    }
  } catch {
    /* a session this app did not write: start afresh */
  }
  clearGateCountdown(store);
  return null;
}
