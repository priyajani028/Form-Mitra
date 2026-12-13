'use client';
import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import { clockText } from '@/lib/countdown';
import { CountdownRing } from './CountdownRing';
import './PrintCountdown.css';

/**
 * The time left before the print page goes back to the start: a large mm:ss inside a ring that empties, a label, and
 * "Start now" for the next applicant. The clock itself is silent for screen readers (role "timer"); `announce` is said
 * politely at a few moments only (60, 30 and 10 seconds), never every second.
 */
export default function PrintCountdown({
  lang, secs, totalSecs, paused, announce, onStartNow,
}: { lang: Lang; secs: number; totalSecs: number; paused: boolean; announce: string; onStartNow: () => void }) {
  const clock = clockText(secs);
  const label = paused ? t(lang, 'print.timer_paused') : t(lang, 'print.timer');
  return (
    <div className={`pp-timer${paused ? ' paused' : ''}${secs <= 10 ? ' ending' : ''}`}>
      <CountdownRing prefix="pp" secs={secs} totalSecs={totalSecs} label={`${label} ${clock}`}>
        <span className="pp-clock" aria-hidden="true">{clock}</span>
      </CountdownRing>
      <div className="pp-tside">
        <div className="pp-tlabel" aria-hidden="true">{label}</div>
        <button type="button" className="pp-now" onClick={onStartNow}>{t(lang, 'print.start_now')}</button>
      </div>
      <div className="vh" aria-live="polite" aria-atomic="true">{announce}</div>
    </div>
  );
}
