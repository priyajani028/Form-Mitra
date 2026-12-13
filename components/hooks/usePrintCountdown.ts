'use client';
import { useEffect, useRef, useState } from 'react';
import { PRINT_RETURN_MS } from '@/lib/thresholds';
import { nextCountdown, remainingMs, restoreCountdown, secondsLeft, type Countdown, type CountdownEvent } from '@/lib/countdown';
import { loadCountdown, saveCountdown } from '@/lib/tabStorage';

/**
 * The print page's countdown (rules in lib/printpage.ts). Runs while `active`; calls `onDone` once when the time is up.
 * It pauses while the print dialog is open (and starts again from the full time when it closes) and while the page is
 * hidden (and carries on when it is shown), never longer than the countdown's own length. Every change is kept in
 * sessionStorage, so a reload carries on with the time that was left rather than starting again.
 * Returns the whole seconds left and whether it is paused; it re-renders only when one of them changes.
 */
export function usePrintCountdown(active: boolean, onDone: () => void, totalMs: number = PRINT_RETURN_MS): { secs: number; paused: boolean } {
  // After a reload the first value is already the time left, so the page does not mistake the jump for a countdown.
  const [secs, setSecs] = useState(() =>
    secondsLeft(typeof window === 'undefined' ? totalMs : remainingMs(restoreCountdown(loadCountdown(), Date.now(), totalMs), Date.now())),
  );
  const [paused, setPaused] = useState(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    if (!active) return;
    // A pause the browser never ends lasts at most the countdown's own length: the sheet is gone within twice that.
    const opts = { totalMs, maxPauseMs: totalMs };
    let c: Countdown = restoreCountdown(loadCountdown(), Date.now(), totalMs);
    saveCountdown(c);
    let fired = false;
    const sync = () => {
      const left = remainingMs(c, Date.now());
      setSecs(secondsLeft(left));
      setPaused(c.pausedAt !== null);
      if (left <= 0 && c.pausedAt === null && !fired) {
        fired = true;
        done.current();
      }
    };
    const on = (ev: CountdownEvent) => () => {
      const next = nextCountdown(c, ev, Date.now(), opts);
      if (next !== c) {
        c = next;
        saveCountdown(c);
      }
      sync();
    };
    const before = on('beforeprint');
    const after = on('afterprint');
    const touch = on('touch');
    const tick = on('tick');
    const hide = on('hide');
    const show = on('show');
    const visibility = () => (document.visibilityState === 'hidden' ? hide() : show());
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    window.addEventListener('pointerdown', touch, { passive: true });
    window.addEventListener('keydown', touch);
    document.addEventListener('visibilitychange', visibility);
    const timer = window.setInterval(tick, 250);
    sync();
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      document.removeEventListener('visibilitychange', visibility);
      window.clearInterval(timer);
    };
  }, [active, totalMs]);

  return { secs, paused };
}
