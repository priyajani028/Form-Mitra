'use client';
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { Mood } from '@/lib/types';

/**
 * "Mitra" is a friendly paper form with a face: folded corner, navy header strip, ruled lines and little arms.
 * Each mood is a pose. The arms turn at the shoulder and the eyes, brows and mouth change shape, all through CSS
 * transitions (globals.css, "Mitra" block), so one mood flows into the next instead of jumping.
 * `talking` moves the mouth while Mitra speaks, whatever the pose.
 *
 * Poses: hello (waves), listening (hand at the ear), thinking (hand at the chin), asking (open hand),
 * pointing, thumbs (both thumbs up), confused (shrug). The engine's "speaking" shows as asking, "happy" as thumbs.
 * Pointing aims at the element `aim` finds (the highlighted part of the picture, say), wherever the layout puts it;
 * with nothing to aim at it points down-right on a phone and right on a wide screen (--mi-point).
 */

type Hand = 'fist' | 'palm' | 'point' | 'thumb';

interface Pose {
  /** Arm angles at the shoulder in degrees: 0 hangs straight down; outwards is positive for the left arm, negative for the right. */
  l: number | string;
  r: number | string;
  lh?: Hand;
  rh?: Hand;
  mouth: string;
  brows?: string;
  /** Where the eyes look, in SVG units. */
  look?: [number, number];
  /** Closed, smiling eyes. */
  glad?: boolean;
}

// Every mouth has the same shape (two curves, closed) and every brow pair the same commands,
// so browsers that can animate `d` morph one into the next; the others simply switch.
const MOUTH = {
  smile: 'M44 71 Q54 79 64 71 Q54 79 44 71 Z',
  talk: 'M44 70 Q54 73 64 70 Q54 84 44 70 Z',
  open: 'M44 71 Q54 74 64 71 Q54 82 44 71 Z',
  grin: 'M40 70 Q54 72 68 70 Q54 90 40 70 Z',
  oh: 'M49 73 Q54 68 59 73 Q54 80 49 73 Z',
  flat: 'M46 75 Q53 73 62 74 Q53 73 46 75 Z',
  wobble: 'M44 77 Q54 69 64 77 Q54 69 44 77 Z',
};
const BROWS = {
  rest: 'M36 44 Q42 42 48 44 M60 44 Q66 42 72 44',
  raised: 'M36 42 Q42 37 48 42 M60 42 Q66 37 72 42',
  wonder: 'M36 45 Q42 44 48 45 M60 41 Q66 36 72 40',
  puzzled: 'M36 41 Q42 36 48 40 M60 46 Q66 44 72 45',
};
const POINT = 'var(--mi-point, -52deg)';

const asking: Pose = { l: 22, r: -112, rh: 'palm', mouth: MOUTH.talk };
const thumbs: Pose = { l: 160, r: -160, lh: 'thumb', rh: 'thumb', mouth: MOUTH.grin, glad: true };

const POSES: Record<Mood, Pose> = {
  idle: { l: 22, r: -22, mouth: MOUTH.smile },
  hello: { l: 22, r: -148, rh: 'palm', mouth: MOUTH.grin, glad: true },
  listening: { l: 22, r: -172, rh: 'palm', mouth: MOUTH.oh, brows: BROWS.raised, look: [1.5, 0] },
  thinking: { l: -68, r: -22, mouth: MOUTH.flat, brows: BROWS.wonder, look: [1.5, -2.5] },
  asking,
  speaking: asking,
  pointing: { l: 22, r: POINT, rh: 'point', mouth: MOUTH.open, look: [2, 1.5] },
  thumbs,
  happy: thumbs,
  confused: { l: 118, r: -118, lh: 'palm', rh: 'palm', mouth: MOUTH.wobble, brows: BROWS.puzzled },
};

const STAR = 'M0 -6 L1.6 -1.6 L6 0 L1.6 1.6 L0 6 L-1.6 1.6 L-6 0 L-1.6 -1.6 Z';
const HEART = 'M0 2 C-1 -1 -5 -2 -6 1 C-7 4 -3 7 0 9 C3 7 7 4 6 1 C5 -2 1 -1 0 2 Z';

/** Sets `d` as a style too, which is what lets Chrome, Edge and Firefox animate between shapes. */
const morph = (d: string): CSSProperties => ({ d: `path("${d}")` }) as CSSProperties;

const RIGHT_SHOULDER = { x: 88, y: 76 };

interface Aim {
  angle: number;
  look: [number, number];
}

/**
 * The right arm's angle from the shoulder to the centre of the element `selector` finds, and where the eyes look.
 * Re-measured while pointing, so it follows the picture as cards rise in, the picture zooms or the window resizes.
 */
function useAim(svg: RefObject<SVGSVGElement>, selector?: string): Aim | null {
  const [aim, setAim] = useState<Aim | null>(null);
  useEffect(() => {
    if (!selector) return;
    const measure = () => {
      const el = svg.current;
      const target = document.querySelector(selector);
      const m = el?.getScreenCTM();
      if (!el || !target || !m) return setAim(null);
      const pt = el.createSVGPoint();
      pt.x = RIGHT_SHOULDER.x;
      pt.y = RIGHT_SHOULDER.y;
      const from = pt.matrixTransform(m);
      const r = target.getBoundingClientRect();
      const dx = r.left + r.width / 2 - from.x;
      const dy = r.top + r.height / 2 - from.y;
      const len = Math.hypot(dx, dy) || 1;
      // 0 deg hangs down; the right arm turns outwards with negative angles. Kept to the arm's natural range.
      const angle = Math.round(Math.min(-20, Math.max(-165, (Math.atan2(-dx, dy) * 180) / Math.PI)));
      setAim((a) => (a && Math.abs(a.angle - angle) < 2 ? a : { angle, look: [(2.2 * dx) / len, (2.2 * dy) / len] }));
    };
    measure();
    const timer = window.setInterval(measure, 400);
    window.addEventListener('resize', measure);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, [svg, selector]);
  return selector ? aim : null;
}

/** One arm, drawn hanging down from its shoulder and turned into the pose with a CSS transform. */
function Arm({ side, angle, hand }: { side: 'l' | 'r'; angle: number | string; hand: Hand }) {
  const x = side === 'l' ? 24 : 88;
  const bend = side === 'l' ? -2.5 : 2.5;
  const rot = typeof angle === 'number' ? `${angle}deg` : angle;
  return (
    <g className={`mi-arm mi-arm-${side} h-${hand}`} style={{ transform: `rotate(${rot})` }}>
      <g className="mi-anim">
        <path className="mi-limb" d={`M${x} 76 Q${x + bend} 87 ${x} 98`} />
        <path className="mi-palm" d={`M${x} 104 L${x} 109.5 M${x - 3} 103.5 L${x - 5.6} 108.4 M${x + 3} 103.5 L${x + 5.6} 108.4`} />
        <path className="mi-finger" d={`M${x} 104 L${x} 111.5`} />
        <path className="mi-thumb" d={`M${x} 104 L${x} 109.5`} />
        <circle className="mi-hand" cx={x} cy="102" r="5.2" />
      </g>
    </g>
  );
}

/** `aim`: a CSS selector for what the pointing hand should point at. */
export default function Mitra({ mood, talking = false, aim }: { mood: Mood; talking?: boolean; aim?: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const aimed = useAim(svg, mood === 'pointing' ? aim : undefined);
  const p = POSES[mood] ?? POSES.idle;
  const [lx, ly] = aimed?.look ?? p.look ?? [0, 0];
  const brows = p.brows ?? BROWS.rest;
  return (
    <svg ref={svg} className={`mitra m-${mood}${talking ? ' talking' : ''}`} viewBox="0 0 108 124" overflow="visible" role="img" aria-label="Mitra">
      <ellipse cx="54" cy="119" rx="28" ry="4" fill="#292e7f" opacity=".12" />
      <path d="M42 108 L42 116 M66 108 L66 116" stroke="#292e7f" strokeWidth="5" strokeLinecap="round" />
      {/* paper body with folded corner */}
      <path d="M24 10 H72 L88 26 V106 Q88 110 84 110 H28 Q24 110 24 106 Z" fill="#fff" stroke="#292e7f" strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M72 10 V22 Q72 26 76 26 H88" fill="#dbe1f2" stroke="#292e7f" strokeWidth="3.5" strokeLinejoin="round" />
      <rect x="30" y="16" width="34" height="7" rx="3.5" fill="#292e7f" />
      {/* ruled lines at the bottom */}
      <rect x="34" y="92" width="40" height="3.5" rx="1.7" fill="#dbe1f2" />
      <rect x="34" y="99" width="26" height="3.5" rx="1.7" fill="#dbe1f2" />
      {/* face */}
      <g className="mi-eyes" style={{ transform: `translate(${lx}px, ${ly}px)` }}>
        <g className="mi-open" style={{ opacity: p.glad ? 0 : 1 }}>
          <g className="mi-blink">
            <circle cx="42" cy="52" r="4.6" fill="#1d2056" />
            <circle cx="66" cy="52" r="4.6" fill="#1d2056" />
            <circle cx="43.6" cy="50.4" r="1.4" fill="#fff" />
            <circle cx="67.6" cy="50.4" r="1.4" fill="#fff" />
          </g>
        </g>
        <path className="mi-glad" d="M37 54 Q42 47 47 54 M61 54 Q66 47 71 54" stroke="#1d2056" strokeWidth="3" strokeLinecap="round" fill="none" style={{ opacity: p.glad ? 1 : 0 }} />
      </g>
      <path className="mi-brows" d={brows} style={{ ...morph(brows), opacity: p.brows ? 1 : 0 }} stroke="#1d2056" strokeWidth="2.6" strokeLinecap="round" fill="none" />
      <path className="mi-mouth" d={p.mouth} style={morph(p.mouth)} stroke="#1d2056" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="#e0574f" />
      <circle cx="34" cy="64" r="4.6" fill="#f5a721" opacity=".4" />
      <circle cx="74" cy="64" r="4.6" fill="#f5a721" opacity=".4" />
      <path className="mi-x mi-check" d="M66 86 L72 92 L84 78" stroke="#2f9e63" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      {/* arms, in front of the body so a hand can reach the chin */}
      <Arm side="l" angle={p.l} hand={p.lh ?? 'fist'} />
      <Arm side="r" angle={aimed?.angle ?? p.r} hand={p.rh ?? 'fist'} />
      {/* extras: each one fades in with its mood */}
      <g className="mi-x mi-sound" stroke="#f5a721" strokeWidth="3" strokeLinecap="round" fill="none">
        <path d="M99 42 Q104 50 99 58" />
        <path d="M105 36 Q113 50 105 64" />
      </g>
      <g className="mi-x mi-dots" fill="#292e7f">
        <circle cx="82" cy="5" r="2.6" />
        <circle cx="90" cy="5" r="2.6" />
        <circle cx="98" cy="5" r="2.6" />
      </g>
      <path className="mi-x mi-q" d="M93 17 Q93 11 99 11 Q105 11 105 17 Q105 21 99 23 L99 27 M99 32.5 L99 32.6" stroke="#292e7f" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <g className="mi-x mi-sparks">
        <g transform="translate(5 30)"><path className="mi-star" d={STAR} fill="#292e7f" /></g>
        <g transform="translate(104 28)"><path className="mi-star" d={STAR} fill="#f5a721" style={{ animationDelay: '.5s' }} /></g>
        <g transform="translate(100 98)"><path className="mi-star" d={STAR} fill="#e0574f" style={{ animationDelay: '1s' }} /></g>
      </g>
      <g className="mi-x mi-hearts" transform="translate(104 30)"><path className="mi-heart" d={HEART} fill="#f58ab0" /></g>
    </svg>
  );
}
