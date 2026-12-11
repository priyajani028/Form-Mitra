import { useEffect, type CSSProperties, type ReactNode, type RefObject } from 'react';

/**
 * Small flat drawings in the poster palette with an ink outline (sticker look). They only decorate: no text, hidden
 * from assistive tech. CSS (app/landing.css) floats them and pops them in when their scene arrives (usePopIn).
 * Placed by `style` (left, top, width; `--delay` staggers the float), at a scene's edges, never over its subject.
 */
export const DOODLES = ['form', 'token', 'stamp', 'wave', 'tick', 'mic'] as const;
export type DoodleKind = (typeof DOODLES)[number];

const INK = 'var(--lp-ink)';
const line = { stroke: INK, strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const ART: Record<DoodleKind, ReactNode> = {
  // a paper form: folded corner, a photo box and three lines
  form: (
    <>
      <path {...line} fill="var(--lp-cream)" d="M14 6h26l12 12v40H14Z" />
      <path {...line} fill="var(--lp-mustard)" d="M40 6v12h12" />
      <rect {...line} fill="var(--lp-peach)" x="20" y="14" width="12" height="12" rx="2" />
      <path {...line} fill="none" d="M20 34h26M20 42h26M20 50h16" />
    </>
  ),
  // a token slip: notched ticket with four digit blocks
  token: (
    <>
      <path {...line} fill="var(--lp-mustard)" d="M6 18h52v9a5 5 0 0 0 0 10v9H6v-9a5 5 0 0 0 0-10Z" />
      <path {...line} fill="none" strokeDasharray="1 6" d="M44 21v22" />
      <path {...line} fill="var(--lp-ink)" d="M14 27h5v10h-5ZM24 27h5v10h-5ZM34 27h3v10h-3Z" strokeWidth={1.5} />
    </>
  ),
  // a rubber stamp: knob, neck, base and its mark
  stamp: (
    <>
      <circle {...line} fill="var(--lp-terracotta)" cx="32" cy="12" r="7" />
      <path {...line} fill="var(--lp-terracotta)" d="M27 19h10l3 14H24Z" />
      <rect {...line} fill="var(--lp-cobalt)" x="12" y="33" width="40" height="11" rx="3" />
      <path {...line} fill="none" d="M14 54h36" strokeDasharray="5 5" />
    </>
  ),
  // a speech wave: a bubble with sound bars
  wave: (
    <>
      <path {...line} fill="var(--lp-cream)" d="M10 10h44a4 4 0 0 1 4 4v26a4 4 0 0 1-4 4H28l-12 10v-10h-6a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4Z" />
      <path {...line} fill="none" stroke="var(--lp-cobalt)" strokeWidth={4} d="M18 27v0M25 21v12M32 17v20M39 22v10M46 26v2" />
    </>
  ),
  // a tick in a round badge
  tick: (
    <>
      <circle {...line} fill="var(--lp-cobalt)" cx="32" cy="32" r="24" />
      <path {...line} fill="none" stroke="var(--lp-cream)" strokeWidth={6} d="M21 33l8 8 15-17" />
    </>
  ),
  // a microphone on its stand
  mic: (
    <>
      <rect {...line} fill="var(--lp-terracotta)" x="23" y="6" width="18" height="32" rx="9" />
      <path {...line} fill="none" d="M15 30a17 17 0 0 0 34 0M32 47v9M23 57h18" />
      <path {...line} fill="none" stroke="var(--lp-cream)" strokeWidth={2.5} d="M29 14v10" />
    </>
  ),
};

export function Doodle({ kind, className, style }: { kind: DoodleKind; className?: string; style?: CSSProperties }) {
  return (
    <svg className={`lp-doodle lp-doodle-${kind}${className ? ` ${className}` : ''}`} style={style} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      {ART[kind]}
    </svg>
  );
}

/** Style for a doodle placed at left/top (percent of its box), `w` wide (percent), its float started `delay` seconds late. */
export function at(left: number, top: number, w: number, delay = 0, tilt = 0): CSSProperties {
  return { left: `${left}%`, top: `${top}%`, width: `${w}%`, '--delay': `${-delay}s`, '--tilt': `${tilt}deg` } as CSSProperties;
}

/**
 * Pops each scene's doodles in once as the scene comes into view: marks the page (`data-pop`) so CSS holds them back,
 * then adds `.is-in` to each scene as it arrives. With no IntersectionObserver (or no JavaScript) nothing is held back.
 */
export function usePopIn(root: RefObject<HTMLElement>) {
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add('is-in');
        io.unobserve(e.target);
      }
    }, { rootMargin: '0px 0px -20% 0px' }); // a fifth of the way up the window, however tall the scene
    el.querySelectorAll('.lp-scene').forEach((s) => io.observe(s));
    el.dataset.pop = 'on';
    return () => {
      io.disconnect();
      delete el.dataset.pop;
    };
  }, [root]);
}
