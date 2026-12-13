import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Lang, Say, Session } from '@/lib/types';
import { skillOf } from '@/lib/engine';
import { clearSpeechCache, stopSpeaking } from '@/lib/voice';
import { countdownUp, crossedMark, printTimerLine, REMIND_AT, restoreCountdown } from '@/lib/countdown';
import { loadCountdown, SESSION_KEY, wipeStored } from '@/lib/tabStorage';
import { usePrintCountdown } from '@/components/hooks/usePrintCountdown';

/**
 * What the two end screens (the token page and the print page) share. useEndSession reads the finished session once
 * from this tab. useEndScreen runs the countdown back to the welcome screen: it announces each mark for screen readers,
 * has Mitra say the reminder, says when it is time for her goodbye, and wipes the session when the time is up or on
 * "Start now". They are two hooks so that each page's own effects (the token page sends the form) keep their place
 * between reading the session and starting the countdown.
 */

/** Mitra says goodbye for the last seconds. */
const BYE_AT = 10;

/**
 * The session to show, or null until it is read. Anything else goes back to the welcome screen: no session, one this
 * page does not take (`accepts`), or a countdown that already ran out (a reload after the time was up: the previous
 * applicant's papers and token must not come back, not even for a moment). `onRestore` runs once with the session.
 */
export function useEndSession(
  totalMs: number,
  opts: { accepts?: (s: Session) => boolean; onRestore?: (s: Session) => void } = {},
): Session | null {
  const router = useRouter();
  const [s, setS] = useState<Session | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  useEffect(() => {
    const { accepts, onRestore } = optsRef.current;
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return void router.replace('/start');
      const saved = loadCountdown();
      if (saved && countdownUp(restoreCountdown(saved, Date.now(), totalMs), Date.now())) {
        wipeStored();
        clearSpeechCache();
        return void router.replace('/start');
      }
      const sess = JSON.parse(raw) as Session;
      if (!skillOf(sess) || (accepts && !accepts(sess))) return void router.replace('/start');
      setS(sess);
      onRestore?.(sess);
    } catch {
      router.replace('/start');
    }
  }, [router, totalMs]);

  return s;
}

/**
 * The countdown, while `active`. `remind` has Mitra say the reminder line; `onLeave` runs first when the session is
 * wiped; `onRestart` runs when the countdown starts again from the full time (after printing), and clears the
 * announcement. Returns the seconds left, whether it is paused, the line for screen readers, whether Mitra is saying
 * goodbye (`ending`), and `wipe` for "Start now".
 */
export function useEndScreen(
  totalMs: number,
  {
    active,
    lang,
    remind,
    onLeave,
    onRestart,
  }: {
    active: boolean;
    lang: Lang | undefined;
    remind: (line: Say, lang: Lang) => void;
    onLeave?: () => void;
    onRestart?: (lang: Lang) => void;
  },
) {
  const router = useRouter();
  const [announce, setAnnounce] = useState('');
  const handlers = useRef({ remind, onLeave, onRestart });
  handlers.current = { remind, onLeave, onRestart };

  // Start now, or the time is up: the session goes, and the next person starts at the welcome screen.
  const wipe = useCallback(() => {
    handlers.current.onLeave?.();
    stopSpeaking();
    wipeStored();
    // Spoken read-backs (names, numbers) held in memory go with the session.
    clearSpeechCache();
    router.replace('/start');
  }, [router]);

  const { secs, paused } = usePrintCountdown(active, wipe, totalMs);
  const prev = useRef(secs);
  useEffect(() => {
    const before = prev.current;
    prev.current = secs;
    if (!lang) return;
    const { onRestart: restarted } = handlers.current;
    if (restarted && secs > before) {
      restarted(lang);
      setAnnounce('');
      return;
    }
    const mark = crossedMark(before, secs);
    if (mark === null) return;
    const it = printTimerLine(lang, secs);
    setAnnounce(it.text);
    if (mark === REMIND_AT) handlers.current.remind(it, lang);
  }, [secs, lang]);

  return { secs, paused, totalSecs: Math.round(totalMs / 1000), announce, ending: !paused && secs <= BYE_AT, wipe };
}
