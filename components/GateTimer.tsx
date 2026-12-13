'use client';
import { useEffect, useRef, useState } from 'react';
import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import { clockText, crossedMark } from '@/lib/printpage';
import { CountdownRing } from './CountdownRing';
import './GateTimer.css';

/**
 * The time left before a failed rule check goes back to the start: a ring that empties with mm:ss beside it, like the print
 * page's (components/PrintCountdown.tsx). Before it starts (Mitra still explaining) it shows the full time, so nothing moves
 * when it does. The clock is silent for screen readers; the time left is said politely at 60, 30 and 10 seconds only.
 */
export default function GateTimer({ lang, secs, totalSecs }: { lang: Lang; secs: number | null; totalSecs: number }) {
  const shown = secs ?? totalSecs;
  const clock = clockText(shown);
  const label = t(lang, 'gate.timer');
  const [announce, setAnnounce] = useState('');
  const prev = useRef(shown);
  useEffect(() => {
    const before = prev.current;
    prev.current = shown;
    const mark = crossedMark(before, shown);
    if (mark !== null) setAnnounce(t(lang, 'gate.timer_say', { seconds: shown }));
  }, [shown, lang]);
  return (
    <div className={`gs-timer${secs === null ? ' waiting' : ''}${secs !== null && secs <= 10 ? ' ending' : ''}`}>
      <CountdownRing prefix="gs" secs={shown} totalSecs={totalSecs} label={`${label} ${clock}`} />
      <div className="gs-tlabel" aria-hidden="true">
        {label} <b className="gs-clock">{clock}</b>
      </div>
      <div className="vh" aria-live="polite" aria-atomic="true">{announce}</div>
    </div>
  );
}
