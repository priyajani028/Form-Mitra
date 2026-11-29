'use client';
import { useEffect, useRef, useState } from 'react';
import { PRINT_RETURN_MS } from '@/lib/thresholds';
import { nextCountdown, remainingMs, secondsLeft, startCountdown, type Countdown, type CountdownEvent } from '@/lib/printpage';

/**
 * The print page's countdown (rules in lib/printpage.ts). Runs while `active`; calls `onDone` once when the time is up.
 * It pauses while the print dialog is open and starts again from the full time when the dialog closes.
 * Returns the whole seconds left and whether it is paused; it re-renders only when one of them changes.
 */
export function usePrintCountdown(active: boolean, onDone: () => void, totalMs: number = PRINT_RETURN_MS): { secs: number; paused: boolean } {
  const [secs, setSecs] = useState(() => secondsLeft(totalMs));
  const [paused, setPaused] = useState(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    if (!active) return;
    // A pause the browser never ends lasts at most the countdown's own length: the sheet is gone within twice that.
    const opts = { totalMs, maxPauseMs: totalMs };
    let c: Countdown = startCountdown(totalMs, Date.now());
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
      c = nextCountdown(c, ev, Date.now(), opts);
      sync();
    };
    const before = on('beforeprint');
    const after = on('afterprint');
    const touch = on('touch');
    const tick = on('tick');
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    window.addEventListener('pointerdown', touch, { passive: true });
    window.addEventListener('keydown', touch);
    // Back in a hidden tab: catch up at once rather than at the next (possibly slowed) tick.
    document.addEventListener('visibilitychange', tick);
    const timer = window.setInterval(tick, 250);
    sync();
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      document.removeEventListener('visibilitychange', tick);
      window.clearInterval(timer);
    };
  }, [active, totalMs]);

  return { secs, paused };
}
