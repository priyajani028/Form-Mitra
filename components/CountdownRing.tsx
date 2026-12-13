'use client';
/**
 * The ring of a countdown: a circle that empties as the time runs out, used by the failed rule check's timer (GateTimer,
 * classes gs-*) and the print and token pages' countdown (PrintCountdown, classes pp-*). The ring is the screen reader's
 * timer (`label` says the time left); `children` go inside it (the print page's large mm:ss).
 */
import type { ReactNode } from 'react';

/** The ring's radius in its 100 x 100 box, and its length. */
const R = 42;
const C = 2 * Math.PI * R;

/** The share of the time left, from 0 to 1. */
const shareLeft = (secs: number, totalSecs: number): number => Math.max(0, Math.min(1, totalSecs > 0 ? secs / totalSecs : 0));

export function CountdownRing({ prefix, secs, totalSecs, label, children }: { prefix: 'gs' | 'pp'; secs: number; totalSecs: number; label: string; children?: ReactNode }) {
  const left = shareLeft(secs, totalSecs);
  return (
    <div className={`${prefix}-ring`} role="timer" aria-label={label}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className={`${prefix}-track`} cx="50" cy="50" r={R} />
        <circle className={`${prefix}-bar`} cx="50" cy="50" r={R} strokeDasharray={C} strokeDashoffset={C * (1 - left)} />
      </svg>
      {children}
    </div>
  );
}
