'use client';
/**
 * The idle wipe on /start (app/start/page.tsx): after IDLE_WIPE_MS (lib/thresholds.ts) with no tap, key press or spoken
 * answer, the session is wiped and the welcome screen returns. The timing itself is createIdleWatch in lib/privacy.ts.
 */
import { useEffect, useRef } from 'react';
import { IDLE_WIPE_MS } from '@/lib/thresholds';
import { createIdleWatch } from '@/lib/privacy';

const EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel'] as const;

/**
 * Calls `onIdle` after `ms` with no tap, key press or wheel while `active`. A change of `pulse` (for example the session
 * after a spoken answer) also counts as activity. Nothing about the person is read or kept; only the time of the last touch.
 */
export function useIdleWipe(active: boolean, onIdle: () => void, pulse?: unknown, ms: number = IDLE_WIPE_MS): void {
  const cb = useRef(onIdle);
  const watch = useRef<ReturnType<typeof createIdleWatch> | null>(null);
  useEffect(() => {
    cb.current = onIdle;
  }, [onIdle]);
  useEffect(() => {
    watch.current?.poke();
  }, [pulse]);
  useEffect(() => {
    if (!active) return;
    const w = createIdleWatch(ms, () => cb.current());
    watch.current = w;
    const poke = () => w.poke();
    const onVisible = () => {
      if (document.visibilityState === 'visible') w.check();
    };
    for (const e of EVENTS) window.addEventListener(e, poke, { passive: true });
    document.addEventListener('visibilitychange', onVisible);
    const timer = setInterval(() => w.check(), Math.min(10_000, ms));
    return () => {
      for (const e of EVENTS) window.removeEventListener(e, poke);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(timer);
      if (watch.current === w) watch.current = null;
    };
  }, [active, ms]);
}
