'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { circ, line, rng } from './draw';
import type { Fig } from './people';

/**
 * The shared kit for the landing's pen-and-ink scenes: the paper colour, a layer (one SVG at a depth), outlines that
 * draw themselves in, people, the ceiling fan and the wall clock, and `useInk`, which plays the drawing when the scene
 * comes into view, drifts the layers with the pointer, and lets pieces react when the pointer comes near them.
 */

export const PAPER = '#f7f5f0';
export const v = (o: Record<string, string | number | undefined>) => o as CSSProperties;

/** One SVG at a parallax depth `d`, sharing the scene's viewBox so every layer lines up. */
export function Layer({ d, w, h, children, className }: { d: number; w: number; h: number; children: ReactNode; className?: string }) {
  return (
    <div className={`ink-layer${className ? ` ${className}` : ''}`} style={v({ '--d': d })}>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">{children}</svg>
    </div>
  );
}

/**
 * An outline that draws itself in. Each stroke is its own path (pathLength 1, so the dash animation works on any
 * length) and they all draw at once, each a little offset, so the drawing emerges together like a sketch.
 */
const STROKES = new Map<string, string[]>();
export function Out({ d, w, dl, split = true }: { d: string; w: number; dl: string; split?: boolean }) {
  let parts = STROKES.get(d);
  if (!parts) {
    parts = split ? d.split(/(?=M)/).filter(Boolean) : [d];
    STROKES.set(d, parts);
  }
  const base = parseFloat(dl);
  return (
    <g strokeWidth={w}>
      {parts.map((p, i) => (
        <path key={i} className="ink-out" pathLength={1} d={p} style={v({ '--dl': `${(base + (((i * 9301 + 49297) % 233280) / 233280) * 0.7).toFixed(2)}s` })} />
      ))}
    </g>
  );
}

/**
 * A person from people.ts at feet (x, y), `h` tall, facing right (or left with `flip`). Stroke widths are set in the
 * scene's units, so a small figure far away and a near one have the same pen. `hot` names it for useInk's reactions.
 */
export function Person({ f, x, y, h, flip, hot, dl = '.6s', idle = true }: {
  f: Fig; x: number; y: number; h: number; flip?: boolean; hot?: string; dl?: string; idle?: boolean;
}) {
  const s = h / 100;
  const r = rng(Math.round(x * 7 + y));
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${(flip ? -s : s).toFixed(3)} ${s.toFixed(3)})`}>
      <g className={`ink-person${idle ? ' idle' : ''}`} data-hot={hot} style={v({ '--id': `${(3 + r() * 3).toFixed(2)}s`, '--idl': `${(-r() * 5).toFixed(2)}s`, '--dl': dl })}>
        {f.parts.map((p, i) => (
          <g key={i}>
            {p.fill ? <path className="ink-fill" d={p.fill} fill={PAPER} /> : null}
            {p.tone ? <path className="ink-fadein" d={p.tone} strokeWidth={0.5 / s} opacity={0.8} style={v({ '--dl': `${(parseFloat(dl) + 0.7).toFixed(2)}s` })} /> : null}
            <Out d={p.ink} w={1 / s} dl={`${(parseFloat(dl) + i * 0.04).toFixed(2)}s`} split={false} />
          </g>
        ))}
        {f.paper ? (
          <g className="ink-sheet">
            <path className="ink-fill" d={f.paper} fill="#fffdf8" />
            <path d={f.paperInk} strokeWidth={0.7 / s} />
          </g>
        ) : null}
      </g>
    </g>
  );
}

/** A ceiling fan: rod from `top`, hub at (cx, cy), blades of radius `rad` turning (faster when touched: data-hot). */
export function Fan({ cx, cy, top, rad, hot, dl = '.4s' }: { cx: number; cy: number; top: number; rad: number; hot?: string; dl?: string }) {
  const r = rng(Math.round(cx + cy));
  const blade = (a: number) => {
    const t = (a * Math.PI) / 180;
    const ux = Math.cos(t);
    const uy = Math.sin(t);
    const w = rad * 0.11;
    const p = (d: number, o: number) => `${(ux * d - uy * o).toFixed(1)} ${(uy * d + ux * o).toFixed(1)}`;
    return `M${p(rad * 0.2, -w * 0.5)}L${p(rad * 0.95, -w)}Q${p(rad * 1.02, 0)} ${p(rad * 0.95, w)}L${p(rad * 0.2, w * 0.5)}Z`;
  };
  return (
    <g data-hot={hot} className="ink-fan">
      <Out d={line(r, cx, top, cx, cy - 10, 0.2) + `M${cx - 14} ${top}h28`} w={1.6} dl={dl} />
      <g transform={`translate(${cx} ${cy}) scale(1 .3)`}>
        <g className="ink-fan-spin">
          <circle r={rad * 1.05} fill="none" stroke="none" />
          {[0, 120, 240].map((a) => <path key={a} className="ink-filled ink-fill" d={blade(a)} fill={PAPER} strokeWidth={1.3} vectorEffect="non-scaling-stroke" />)}
        </g>
      </g>
      <path className="ink-filled ink-fill" d={`M${cx - 16} ${cy - 10}h32l-4 12h-24Z`} fill={PAPER} strokeWidth={1.4} />
      <path className="ink-fadein" d={`M${cx - 12} ${cy - 8}l-2 8M${cx - 4} ${cy - 8}l-1 8M${cx + 4} ${cy - 8}l1 8M${cx + 12} ${cy - 8}l2 8`} strokeWidth={0.8} />
    </g>
  );
}

/** A wall clock: the second hand sweeps, the minute hand creeps; touched, the hands spin round once. */
export function Clock({ cx, cy, rad, sx = 1, hot }: { cx: number; cy: number; rad: number; sx?: number; hot?: string }) {
  const ticks = Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    const r0 = rad * (i % 3 ? 0.84 : 0.76);
    return `M${(Math.cos(a) * r0).toFixed(1)} ${(Math.sin(a) * r0).toFixed(1)}L${(Math.cos(a) * rad * 0.92).toFixed(1)} ${(Math.sin(a) * rad * 0.92).toFixed(1)}`;
  }).join('');
  return (
    <g transform={`translate(${cx} ${cy}) scale(${sx} 1)`} data-hot={hot} className="ink-clock">
      <path className="ink-filled ink-fill" d={circ(0, 0, rad)} fill="#fffdf8" strokeWidth={2} />
      <path d={circ(0, 0, rad * 1.1)} strokeWidth={1.2} />
      <path d={ticks} strokeWidth={1.3} />
      <g className="ink-hand-h"><circle r={rad} fill="none" stroke="none" /><path d={`M0 0L${rad * 0.3} ${-rad * 0.35}`} strokeWidth={2.6} /></g>
      <g className="ink-hand-m"><circle r={rad} fill="none" stroke="none" /><path d={`M0 0L0 ${-rad * 0.72}`} strokeWidth={1.8} /></g>
      <g className="ink-hand-s"><circle r={rad} fill="none" stroke="none" /><path d={`M0 ${rad * 0.15}L0 ${-rad * 0.8}`} strokeWidth={0.9} className="ink-red" /></g>
    </g>
  );
}

/** A pointer reaction: when the pointer is within `hit` (scene units), play class `ink-<name>` on the scene, or
 * `ink-hot` on the pieces marked data-hot="<el>", for `ms`. */
export type Zone = { name: string; hit: (u: number, w: number) => boolean; ms: number; el?: string };

/**
 * Plays a scene: the drawing draws in when it comes into view (`lazy`; the hero plays at once), the layers drift with
 * the pointer by their depth, and zones react to the pointer (or a tap). With reduced motion it rests, fully drawn.
 */
const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function useInk(ref: RefObject<HTMLElement>, { w, h, zones = [], auto, lazy = true }: {
  w: number; h: number; zones?: Zone[]; auto?: { name: string; at: number; ms: number }; lazy?: boolean;
}) {
  useIso(() => {
    const el = ref.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const until: Record<string, number> = {};
    const timers: number[] = [];
    const fire = (z: { name: string; ms: number; el?: string }) => {
      const now = performance.now();
      if ((until[z.name] ?? 0) > now) return;
      until[z.name] = now + z.ms;
      const targets = z.el ? Array.from(el.querySelectorAll(`[data-hot="${z.el}"]`)) : [el];
      const cls = z.el ? 'ink-hot' : `ink-${z.name}`;
      targets.forEach((t) => t.classList.remove(cls));
      void el.getBoundingClientRect();
      targets.forEach((t) => t.classList.add(cls));
      timers.push(window.setTimeout(() => targets.forEach((t) => t.classList.remove(cls)), z.ms));
    };
    // play the drawing once it is really seen (it was drawn already in the server markup; hide it only now, with JS).
    // The story keeps its scenes on screen at opacity 0 until their turn, and zooms some far past the window, so
    // "seen" is: on screen, filling a fair part of the window or of itself, and not faded out.
    let io: IntersectionObserver | null = null;
    let poll = 0;
    const play = () => {
      window.clearInterval(poll);
      io?.disconnect();
      el.classList.remove('ink-wait');
      el.classList.add('ink-play');
      if (auto) timers.push(window.setTimeout(() => fire(auto), auto.at));
    };
    const seen = () => {
      const b = el.getBoundingClientRect();
      const vw = Math.min(b.right, window.innerWidth) - Math.max(b.left, 0);
      const vh = Math.min(b.bottom, window.innerHeight) - Math.max(b.top, 0);
      if (vw <= 0 || vh <= 0) return false;
      if (vw * vh < 0.2 * b.width * b.height && vw * vh < 0.3 * window.innerWidth * window.innerHeight) return false;
      let o = 1;
      for (let p: HTMLElement | null = el; p && o > 0.3; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (cs.visibility === 'hidden') return false;
        o *= Number(cs.opacity);
      }
      return o > 0.3;
    };
    if (!lazy || typeof IntersectionObserver === 'undefined') play();
    else {
      el.classList.add('ink-wait');
      // while it is near the window, look four times a second; stop once it has played
      io = new IntersectionObserver((es) => {
        window.clearInterval(poll);
        if (!es.some((e) => e.isIntersecting)) return;
        if (seen()) play();
        else poll = window.setInterval(() => { if (seen()) play(); }, 250);
      });
      io.observe(el);
    }
    const toScene = (e: PointerEvent) => {
      const b = el.getBoundingClientRect();
      if (!b.width || e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) return null;
      return { u: ((e.clientX - b.left) / b.width) * w, w: ((e.clientY - b.top) / b.height) * h, b };
    };
    let tx = 0;
    let ty = 0;
    let cx = 0;
    let cy = 0;
    let raf = 0;
    const step = () => {
      cx += (tx - cx) * 0.07;
      cy += (ty - cy) * 0.07;
      el.style.setProperty('--mx', cx.toFixed(4));
      el.style.setProperty('--my', cy.toFixed(4));
      raf = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.002 ? requestAnimationFrame(step) : 0;
    };
    const react = (u: number, ww: number) => zones.forEach((z) => { if (z.hit(u, ww)) fire(z); });
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const p = toScene(e);
      if (!p) return;
      tx = Math.max(-1, Math.min(1, (e.clientX - (p.b.left + p.b.width / 2)) / (p.b.width / 2)));
      ty = Math.max(-1, Math.min(1, (e.clientY - (p.b.top + p.b.height / 2)) / (p.b.height / 2)));
      if (!raf) raf = requestAnimationFrame(step);
      react(p.u, p.w);
    };
    const onDown = (e: PointerEvent) => {
      const p = toScene(e);
      if (p) react(p.u, p.w);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    return () => {
      io?.disconnect();
      window.clearInterval(poll);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearTimeout(t));
      el.classList.remove('ink-wait');
    };
  // zones are built once per scene module; their identity does not change
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/**
 * Mounts a drawing only when its frame comes within a screen and a half of the window, so the page's first load
 * carries only the hero's drawing. Without JavaScript, `fallback` (the scene's painting) shows instead.
 */
export function InkSlot({ children, fallback, className }: { children: ReactNode; fallback: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') { setOn(true); return; }
    const io = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      io.disconnect();
      setOn(true);
    }, { rootMargin: '150% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className={`ink-slot${className ? ` ${className}` : ''}`}>{on ? children : <noscript>{fallback}</noscript>}</div>;
}
