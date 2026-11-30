'use client';
import { useEffect, useRef, useState } from 'react';
import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import { clockText, crossedMark } from '@/lib/printpage';

const R = 42;
const C = 2 * Math.PI * R;

/**
 * The time left before a failed rule check goes back to the start: a ring that empties with mm:ss beside it, like the print
 * page's (components/PrintCountdown.tsx). Before it starts (Mitra still explaining) it shows the full time, so nothing moves
 * when it does. The clock is silent for screen readers; the time left is said politely at 60, 30 and 10 seconds only.
 */
export default function GateTimer({ lang, secs, totalSecs }: { lang: Lang; secs: number | null; totalSecs: number }) {
  const shown = secs ?? totalSecs;
  const left = Math.max(0, Math.min(1, totalSecs > 0 ? shown / totalSecs : 0));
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
      <div className="gs-ring" role="timer" aria-label={`${label} ${clock}`}>
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle className="gs-track" cx="50" cy="50" r={R} />
          <circle className="gs-bar" cx="50" cy="50" r={R} strokeDasharray={C} strokeDashoffset={C * (1 - left)} />
        </svg>
      </div>
      <div className="gs-tlabel" aria-hidden="true">
        {label} <b className="gs-clock">{clock}</b>
      </div>
      <div className="vh" aria-live="polite" aria-atomic="true">{announce}</div>
    </div>
  );
}
