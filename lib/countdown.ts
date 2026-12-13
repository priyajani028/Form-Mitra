import type { Lang, Say } from './types';
import { t } from './i18n';

/**
 * The countdown back to the welcome screen, on the print and token pages (and after a failed rule check, lib/gatestop.ts).
 * Pure: a deadline on the wall clock that each event moves (startCountdown, nextCountdown, restoreCountdown), the time
 * left (remainingMs, secondsLeft, clockText) and the moments it is announced (crossedMark). components/hooks/usePrintCountdown.ts
 * runs it; lib/tabStorage.ts keeps it in sessionStorage so a reload resumes it.
 */

/**
 * Kept as a deadline on the wall clock, not as a count of ticks, so it stays right when the browser slows timers down
 * (a hidden tab, a busy phone) and when a blocking print dialog stops the page's scripts.
 */
export interface Countdown {
  /** When it reaches zero (ms, the same clock as `now`). */
  endsAt: number;
  /** Set while the print dialog is open or the page is hidden: the time left is frozen from this moment. */
  pausedAt: number | null;
}

/**
 * - `tick`: time passing. A pause that has lasted `maxPauseMs` (the print page uses the countdown's own length) ends, and the
 *   countdown starts again from that moment, in case a browser never says the print dialog closed or the page stays hidden:
 *   the sheet is never left up for good, at most `maxPauseMs` plus the full time after the pause began.
 * - `beforeprint`: the print dialog opens, so the countdown pauses.
 * - `afterprint`: the dialog closed (printed or cancelled; browsers do not say which). The countdown starts again from the
 *   full time, so the person has time to collect the paper, check it, print again or go back and change something.
 * - `hide`: the page is hidden. Android Chrome returns from print() at once and shows its own print screen over the page,
 *   so this is the pause there; it also covers a locked screen or another app. `show` carries on with the time that was
 *   left (or, after a pause past the cap, as if the cap had ended it on time).
 * - `touch`: a tap or key on the page. While paused it means the dialog is gone, so it starts again; otherwise nothing.
 */
export type CountdownEvent = 'tick' | 'beforeprint' | 'afterprint' | 'hide' | 'show' | 'touch';

export function startCountdown(totalMs: number, now: number): Countdown {
  return { endsAt: now + totalMs, pausedAt: null };
}

export function nextCountdown(c: Countdown, ev: CountdownEvent, now: number, opts: { totalMs: number; maxPauseMs: number }): Countdown {
  const paused = c.pausedAt !== null;
  switch (ev) {
    case 'beforeprint':
    case 'hide':
      return paused ? c : { ...c, pausedAt: now };
    case 'afterprint':
      return startCountdown(opts.totalMs, now);
    case 'show':
      return endPause(c, now, opts);
    case 'touch':
      return paused ? startCountdown(opts.totalMs, now) : c;
    case 'tick':
      return paused && now - (c.pausedAt as number) >= opts.maxPauseMs ? endPause(c, now, opts) : c;
  }
}

/**
 * Ends a pause: within the cap, the countdown carries on with the time it had left; past it, the cap restarted the countdown
 * when it ran out, even if no timer ran then (a frozen background tab), so a long-hidden sheet is gone as soon as it is seen.
 */
function endPause(c: Countdown, now: number, opts: { totalMs: number; maxPauseMs: number }): Countdown {
  if (c.pausedAt === null) return c;
  if (now - c.pausedAt >= opts.maxPauseMs) return startCountdown(opts.totalMs, c.pausedAt + opts.maxPauseMs);
  return { endsAt: now + remainingMs(c, now), pausedAt: null };
}

export function remainingMs(c: Countdown, now: number): number {
  return Math.max(0, c.endsAt - (c.pausedAt ?? now));
}

/** Running and at zero: time to wipe the session. */
export function countdownUp(c: Countdown, now: number): boolean {
  return c.pausedAt === null && c.endsAt <= now;
}

/**
 * The countdown to run when the print page opens: the stored one after a reload, else a new one. A stored pause ends as on
 * `show` (no print dialog survives a reload; a phone may reload a tab it dropped in the background). A value no countdown
 * of this length could have (a clock set back, an edited value) starts afresh.
 */
export function restoreCountdown(saved: Countdown | null, now: number, totalMs: number, maxPauseMs: number = totalMs): Countdown {
  if (!saved) return startCountdown(totalMs, now);
  if (remainingMs(saved, now) > totalMs || (saved.pausedAt !== null && saved.pausedAt > now)) return startCountdown(totalMs, now);
  return endPause(saved, now, { totalMs, maxPauseMs });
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
/** The one spoken reminder on the print page, for people who cannot read the clock. */
export const REMIND_AT = 30;

/** What the print page says: the opening line, and the reminder at REMIND_AT seconds (or at `secs`). */
export const printDoneLine = (lang: Lang): Say => ({ key: 'print.done', text: t(lang, 'print.done'), fixed: true });
export const printTimerLine = (lang: Lang, secs: number = REMIND_AT): Say => ({ key: 'print.timer_say', text: t(lang, 'print.timer_say', { seconds: secs }), fixed: false });

/**
 * The announcement mark passed between two readings of the seconds left, if any. When a slowed-down timer skips past more
 * than one, the lowest wins, since that is the one that is true now. Going up (a restart after printing) announces nothing.
 */
export function crossedMark(prevSecs: number, secs: number, marks: readonly number[] = ANNOUNCE_AT): number | null {
  const hit = marks.filter((m) => prevSecs > m && secs <= m && secs > 0);
  return hit.length ? Math.min(...hit) : null;
}
