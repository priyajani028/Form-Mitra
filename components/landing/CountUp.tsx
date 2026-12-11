'use client';

import { useEffect, useRef, useState } from 'react';
import type { Lang } from '../../lib/types';
import { useInView } from './useInView';

const DURATION = 900;

/** Latin digits with thousands commas, as every language's strings write them today. */
export function formatCount(n: number, _lang: Lang): string {
  return Math.round(n).toLocaleString('en-US');
}

/**
 * A number that counts up once it scrolls into view. The server render, reduced motion, and a visitor who arrives
 * already at or past it all show the final value; only a number still below the fold resets to `from` and counts.
 */
export default function CountUp({ to, from = 0, suffix = '', lang }: { to: number; from?: number; suffix?: string; lang: Lang }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [armed, setArmed] = useState(false);
  const [value, setValue] = useState(to);
  const inView = useInView(ref);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight) return; // in view or already past: keep the final number
    setValue(from);
    setArmed(true);
  }, [from]);

  useEffect(() => {
    if (!armed || !inView) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / DURATION);
      setValue(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); setValue(to); };
  }, [armed, inView, from, to]);

  // assistive tech reads the final number only; the moving digits are hidden from it
  return (
    <span ref={ref} className="lp-count">
      <span className="lp-count-final">{`${formatCount(to, lang)}${suffix}`}</span>
      <span aria-hidden="true">{`${formatCount(value, lang)}${suffix}`}</span>
    </span>
  );
}
