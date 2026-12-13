'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { useInView } from './useInView';

/**
 * CountUp: a number in a sentence that counts up once, when its turn comes. formatCount writes a number the way the
 * landing's texts do. Used by the problem scene's facts (scenes/Problem.tsx).
 */

/** How long a count takes, in milliseconds. */
const DURATION = 600;

/** Latin digits with thousands commas, as every language's strings write them. */
export function formatCount(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

type Turn = 'before' | 'now' | 'past';

/**
 * Where the step the number sits in (the nearest [data-active]) is in the moving story's order: before its turn, its
 * turn now, or past it. Outside the moving story (every step shown at once) it is always 'now'. The moving story sets
 * data-mode and the steps' data-active as the scroll goes.
 */
function useTurn(ref: RefObject<HTMLElement>): Turn {
  const [turn, setTurn] = useState<Turn>('now');
  useEffect(() => {
    const el = ref.current;
    const step = el?.closest('[data-active]');
    const list = step?.parentElement;
    const page = el?.closest<HTMLElement>('.lp');
    if (!step || !list) return;
    const check = () => {
      if (page?.dataset.mode !== 'full') { setTurn('now'); return; }
      const all = Array.from(list.children);
      const on = all.findIndex((c) => c.getAttribute('data-active') === 'true');
      const me = all.indexOf(step);
      setTurn(me === on ? 'now' : me < on ? 'past' : 'before');
    };
    check();
    if (typeof MutationObserver === 'undefined') return;
    const mo = new MutationObserver(check);
    mo.observe(list, { attributes: true, attributeFilter: ['data-active'], subtree: true });
    if (page) mo.observe(page, { attributes: true, attributeFilter: ['data-mode'] });
    return () => mo.disconnect();
  }, [ref]);
  return turn;
}

/**
 * A number that counts up once, when it is in view and (in the moving story) its step's turn comes. The server
 * render, reduced motion, and a visitor who arrives already at or past it all show the final value; only a number
 * still below the fold resets to `from` and counts. A step jumped over (a fast scroll) shows its final value too.
 */
export default function CountUp({ to, from = 0, suffix = '' }: { to: number; from?: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [armed, setArmed] = useState(false);
  const [value, setValue] = useState(to);
  const inView = useInView(ref);
  const turn = useTurn(ref);
  const played = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    // In view or already past it: keep the final number.
    if (el.getBoundingClientRect().top < window.innerHeight) return;
    setValue(from);
    setArmed(true);
  }, [from]);

  useEffect(() => {
    if (!armed || played.current) return;
    if (turn === 'past') { played.current = true; setValue(to); return; }
    if (!inView || turn !== 'now') return;
    // It plays once: scrolling back up to it later shows the final number.
    played.current = true;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / DURATION);
      setValue(from + (to - from) * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); setValue(to); };
  }, [armed, inView, turn, from, to]);

  // Assistive tech reads the final number only; the moving digits are hidden from it.
  return (
    <span ref={ref} className="lp-count">
      <span className="lp-count-final">{`${formatCount(to)}${suffix}`}</span>
      <span aria-hidden="true">{`${formatCount(value)}${suffix}`}</span>
    </span>
  );
}
