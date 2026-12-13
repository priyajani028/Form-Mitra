'use client';
import { useEffect, useRef, useState } from 'react';
import { remainingMs, restoreCountdown, secondsLeft } from '@/lib/printpage';
import { clearGateCountdown, GATE_RETURN_MS, loadGateCountdown, saveGateCountdown } from '@/lib/gatestop';

/**
 * The countdown of a failed rule check (lib/gatestop.ts). It starts once `ready` (Mitra has said why the form stops here) and
 * then runs while `stopped`, whatever is said or tapped meanwhile, the desk helper being called too. Leaving the stop
 * ("Change my answer", "Start again") ends it. The deadline is kept in sessionStorage, so a reload carries on with the time
 * that was left. Calls `onDone` once when the time is up. Returns the whole seconds left, or null before it has started.
 */
export function useGateCountdown(stopped: boolean, ready: boolean, onDone: () => void, totalMs: number = GATE_RETURN_MS): number | null {
  const [armed, setArmed] = useState(false);
  const [secs, setSecs] = useState<number | null>(null);
  const done = useRef(onDone);
  const wasStopped = useRef(false);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    if (!stopped) {
      // Only a stop that has ended removes its countdown: on the first render after a reload the session is not back yet.
      if (wasStopped.current) clearGateCountdown();
      wasStopped.current = false;
      setArmed(false);
      setSecs(null);
      return;
    }
    wasStopped.current = true;
    // After a reload the countdown is already running: it carries on even while Mitra says the lines again.
    if (ready || loadGateCountdown()) setArmed(true);
  }, [stopped, ready]);

  useEffect(() => {
    if (!armed) return;
    const c = restoreCountdown(loadGateCountdown(), Date.now(), totalMs);
    saveGateCountdown(c);
    let fired = false;
    const sync = () => {
      const left = remainingMs(c, Date.now());
      setSecs(secondsLeft(left));
      if (left <= 0 && !fired) {
        fired = true;
        done.current();
      }
    };
    sync();
    const timer = window.setInterval(sync, 250);
    return () => window.clearInterval(timer);
  }, [armed, totalMs]);

  return armed ? secs : null;
}
