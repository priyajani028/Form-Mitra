'use client';

import { useRef } from 'react';
import { circ, fillPoly, hatch, line, poly, rect, rng, shape } from './draw';
import { Clock, Fan, Layer, Out, Person, useInk, v, type Zone } from './kit';
import { person } from './people';

/**
 * 2 · The crowded hall, etched: the long counter with its barred windows on the right, the queue across the floor
 * toward it (with the gap where she stands: her full-colour cut-out, art.ts 'queue-citizen'), benches, the fan, the
 * clock. A 4:3 frame, 1600 × 1200, vanishing point (560, 640): the back wall spans 280-720 × 400-880.
 */
const W = 1600;
const H = 1200;
const VP: [number, number] = [560, 640];
/** A point on a plane through the room at depth scale m (1 = the back wall), offset (rx, ry) from the vanishing point. */
const at = (m: number, rx: number, ry: number): [number, number] => [VP[0] + rx * m, VP[1] + ry * m];

function room() {
  const r = rng(101);
  let heavy = '';
  let light = '';
  let tone = '';
  let dark = '';
  const washes: { d: string; c: string; o: number }[] = [];
  // the back wall and the room's edges, out to the frame
  heavy += rect(r, 280, 400, 440, 480, 0.6);
  for (const [bx, by] of [[280, 400], [720, 400], [280, 880], [720, 880]] as const) {
    const [ex, ey] = at(3.2, bx - VP[0], by - VP[1]);
    heavy += line(r, bx, by, ex, ey, 0.8);
  }
  // ceiling beams, nearer and nearer
  for (const m of [1.35, 1.85, 2.5]) {
    const [x0, y0] = at(m, -280, -240);
    const [x1] = at(m, 160, -240);
    const t = 14 * m;
    heavy += line(r, x0, y0, x1, y0 - 0.3 * (x1 - x0) * 0.1, 0.6);
    light += line(r, x0, y0 + t, x1, y0 + t - 0.3 * (x1 - x0) * 0.1, 0.6);
    tone += hatch(r, Math.min(x0, x1), y0, Math.abs(x1 - x0), t, 80, 4);
  }
  // left wall: three tall arched windows, nearer ones larger, and the light they throw on the floor
  for (const [m1, m2] of [[1.08, 1.17], [1.33, 1.5], [1.86, 2.05]]) {
    const [xa, ya] = at(m1, -280, -190);
    const [xb, yb] = at(m2, -280, -190);
    const [, ya2] = at(m1, -280, 70);
    const [, yb2] = at(m2, -280, 70);
    const mid = (xa + xb) / 2;
    heavy += `M${xa} ${ya2}L${xa} ${ya}Q${mid} ${Math.min(ya, yb) - 60 * m2} ${xb} ${yb}L${xb} ${yb2}Z`;
    light += line(r, mid, Math.min(ya, yb) - 25 * m2, mid, (ya2 + yb2) / 2) + line(r, xa, (ya + ya2) / 2, xb, (yb + yb2) / 2);
    washes.push({ d: `M${xa} ${ya2}L${xa} ${ya}Q${mid} ${Math.min(ya, yb) - 60 * m2} ${xb} ${yb}L${xb} ${yb2}Z`, c: '#e8b853', o: 0.35 });
    // the sunlight on the floor: a pale band, edged in hatching
    const f1 = at(m1, -280, 240);
    const f2 = at(m2, -280, 240);
    const g1 = at(m1, 40, 240);
    const g2 = at(m2, 60, 240);
    washes.push({ d: shape([f1, f2, g2, g1]), c: '#e8b853', o: 0.16 });
  }
  // the back wall: two steel cupboards with files on top, a door, notices
  for (const [x, w] of [[300, 90], [396, 90]]) {
    heavy += rect(r, x, 600, w, 280, 0.4) + line(r, x + w / 2, 600, x + w / 2, 880, 0.3);
    light += `M${x + w / 2 - 6} 740v14M${x + w / 2 + 6} 740v14`;
    tone += hatch(r, x, 600, w, 280, 75, 5);
    for (let i = 0; i < 4; i++) light += rect(r, x + 8 + i * 4, 588 - i * 12, w - 24, 12, 0.3);
  }
  heavy += rect(r, 600, 620, 70, 260, 0.4);
  dark += fillPoly(r, [[600, 620], [670, 620], [670, 880], [600, 880]], 70, 3) + fillPoly(r, [[600, 620], [670, 620], [670, 880], [600, 880]], -20, 4.5);
  light += rect(r, 520, 640, 34, 46, 0.3) + rect(r, 690, 560, 22, 30, 0.3);
  // floor tiles: rays from the vanishing point, and rows nearer and nearer
  const fl = (m: number) => at(m, 0, 240)[1];
  for (let k = -9; k <= 12; k++) {
    const [x1, y1] = [VP[0] + k * 46, 880];
    const ex = VP[0] + (x1 - VP[0]) * 3;
    light += line(r, x1, y1, ex, 880 + 240 * 2, 0.6);
  }
  for (const m of [1.08, 1.18, 1.3, 1.45, 1.62, 1.82, 2.06, 2.34]) {
    const y = fl(m);
    const [xl] = at(m, -280, 240);
    const [xr] = at(m, 130, 240);
    light += line(r, xl, y, Math.min(W, xr), y, 0.6);
  }
  // right wall: the counter along it, its barred windows, the clock and a notice
  const top = (m: number) => at(m, 160, -45);
  const sill = (m: number) => at(m, 160, 40);
  heavy += line(r, ...at(1, 160, -45), ...at(6.6, 160, -45), 0.8);
  // the counter top and its front, to the bottom of the frame
  const ct = (m: number) => at(m, 128, 52);
  const cb = (m: number) => at(m, 128, 240);
  heavy += line(r, ...ct(1), ...ct(6.6), 0.8) + line(r, ...sill(1), ...sill(6.6), 0.8);
  for (const m of [1, 1.5, 2.2, 3.1, 4.4, 6.2]) {
    heavy += line(r, ...ct(m), ...cb(m), 0.6);
    light += line(r, ...ct(m + 0.06), ...cb(m + 0.06), 0.4);
  }
  tone += fillPoly(r, [ct(1), ct(6.6), cb(6.6), cb(1)], 60, 5.5);
  for (const [m1, m2] of [[1.9, 2.7], [3.05, 4.2], [4.75, 6.6]]) {
    const a = top(m1);
    const b = top(m2);
    const c = sill(m2);
    const d = sill(m1);
    heavy += poly(r, [a, b, c, d], true, 0.5);
    for (let k = 1; k < 9; k++) {
      const t = k / 9;
      const mm = m1 + (m2 - m1) * t;
      light += line(r, ...top(mm), ...sill(mm), 0.3);
    }
    dark += fillPoly(r, [a, b, c, d], 20, 6);
    // the clerk behind the bars, and the files beside him
    const mm = (m1 + m2) / 2;
    const [hx, hy] = at(mm, 150, 6);
    light += circ(hx, hy, 6 * mm) + `M${hx - 10 * mm} ${hy + 30 * mm}Q${hx} ${hy + 6 * mm} ${hx + 10 * mm} ${hy + 30 * mm}`;
    const [px, py] = at(mm + 0.25, 140, 52);
    for (let i = 0; i < 5; i++) light += rect(r, px - 14 * mm, py - (i + 1) * 4 * mm, 26 * mm, 4 * mm, 0.2);
  }
  light += rect(r, ...at(1.35, 160, -30), 28, 40, 0.3);
  // a tube light on each side, hanging
  light += line(r, 300, 0, 370, 200, 0.4) + line(r, 316, 0, 384, 194, 0.4);
  washes.push({ d: shape([[300, 0], [316, 0], [384, 194], [370, 200]]), c: '#e8b853', o: 0.45 });
  light += line(r, 860, 262, 1080, 132, 0.4) + line(r, 866, 276, 1086, 146, 0.4) + 'M900 250L890 120M1050 160L1046 60';
  washes.push({ d: shape([[860, 262], [1080, 132], [1086, 146], [866, 276]]), c: '#e8b853', o: 0.45 });
  return { heavy, light, tone, dark, washes };
}

/** The benches on the left, with the people on them. */
function benches() {
  const r = rng(131);
  let ink = '';
  let tone = '';
  const seat = (x0: number, y0: number, x1: number, y1: number, depth: number) => {
    ink += poly(r, [[x0, y0], [x1, y1], [x1, y1 + depth], [x0, y0 + depth]], true, 0.4);
    ink += line(r, x0 + 10, y0 + depth, x0 + 10, y0 + depth + depth * 4) + line(r, x1 - 10, y1 + depth, x1 - 10, y1 + depth + depth * 4);
    ink += line(r, x0, y0 - depth * 3.5, x1, y1 - depth * 3.5) + line(r, x0, y0 - depth * 2.5, x1, y1 - depth * 2.5);
    ink += line(r, x0 + 6, y0, x0 + 6, y0 - depth * 3.5) + line(r, x1 - 6, y1, x1 - 6, y1 - depth * 3.5);
    tone += fillPoly(r, [[x0, y0], [x1, y1], [x1, y1 + depth], [x0, y0 + depth]], 70, 3);
  };
  seat(-40, 930, 230, 860, 22);
  seat(170, 770, 300, 745, 12);
  return { ink, tone };
}

/** The queue across the hall to the counter (the gap at x 700-905 is hers), the crowd behind, the benches' people. */
const QUEUE = [
  { x: 645, y: 1112, flip: false, pose: 'man', paper: true },
  { x: 965, y: 1100, flip: false, pose: 'woman', paper: false },
  { x: 1095, y: 1110, flip: false, pose: 'man', paper: true },
  { x: 1228, y: 1098, flip: false, pose: 'woman', paper: false },
  { x: 1366, y: 1102, flip: false, pose: 'man', paper: true },
] as const;
const BACK = [
  { x: 470, y: 985, pose: 'woman', flip: false }, { x: 560, y: 1000, pose: 'man', flip: true }, { x: 650, y: 975, pose: 'man', flip: false },
  { x: 760, y: 990, pose: 'woman', flip: false }, { x: 860, y: 965, pose: 'man', flip: false },
  { x: 330, y: 905, pose: 'man', flip: false }, { x: 410, y: 900, pose: 'woman', flip: true }, { x: 520, y: 910, pose: 'man', flip: false },
  { x: 610, y: 900, pose: 'woman', flip: false }, { x: 690, y: 905, pose: 'man', flip: false }, { x: 760, y: 898, pose: 'man', flip: true },
] as const;
const SEATED = [
  { x: 70, y: 1040, pose: 'man-sit', flip: false, h: 330 },
  { x: 180, y: 830, pose: 'woman-sit', flip: false, h: 210 },
  { x: 250, y: 815, pose: 'woman-sit', flip: false, h: 200 },
] as const;
const ht = (y: number) => 1.02 * (y - VP[1]);

const ROOM = room();
const BEN = benches();
const PEOPLE = {
  queue: QUEUE.map((p, i) => ({ ...p, h: ht(p.y), f: person(300 + i, p.pose, { paper: p.paper }) })),
  back: BACK.map((p, i) => ({ ...p, h: ht(p.y), f: person(400 + i, p.pose) })),
  seated: SEATED.map((p, i) => ({ ...p, f: person(500 + i, p.pose, { paper: i === 0 }) })),
};

const ZONES: Zone[] = [
  { name: 'fan', hit: (u, w) => Math.hypot(u - 700, w - 300) < 230, ms: 2600, el: 'fan' },
  { name: 'clock', hit: (u, w) => Math.hypot(u - 1150, w - 300) < 80, ms: 1600, el: 'clock' },
  ...QUEUE.map((p, i) => ({ name: `q${i}`, hit: (u: number, w: number) => Math.abs(u - p.x) < 60 && w > p.y - ht(p.y) && w < p.y, ms: 1400, el: `q${i}` })),
  ...BACK.map((p, i) => ({ name: `b${i}`, hit: (u: number, w: number) => Math.abs(u - p.x) < 40 && w > p.y - ht(p.y) && w < p.y, ms: 1400, el: `b${i}` })),
];

export default function ProblemInk() {
  const ref = useRef<HTMLDivElement>(null);
  useInk(ref, { w: W, h: H, zones: ZONES });
  return (
    <div className="ink ink-frame" ref={ref}>
      <div className="ink-fade">
        <Layer d={0.25} w={W} h={H}>
          <g className="ink-wash" style={v({ '--dl': '1.6s' })}>
            {ROOM.washes.map((w, i) => <path key={i} d={w.d} fill={w.c} opacity={w.o} />)}
          </g>
          <g className="ink-fadein" style={v({ '--dl': '1s' })}>
            <path className="ink-hatch soft" d={ROOM.tone} />
            <path className="ink-hatch" d={ROOM.dark} />
          </g>
          <Out d={ROOM.heavy} w={1.4} dl="0s" />
          <Out d={ROOM.light} w={0.9} dl=".3s" />
          <Clock cx={1150} cy={300} rad={34} sx={0.8} hot="clock" />
        </Layer>
        <Layer d={0.4} w={W} h={H}>
          <Fan cx={700} cy={290} top={60} rad={190} hot="fan" />
          {PEOPLE.back.map((p, i) => <Person key={i} f={p.f} x={p.x} y={p.y} h={p.h} flip={p.flip} hot={`b${i}`} dl=".5s" />)}
        </Layer>
        <Layer d={0.6} w={W} h={H}>
          <path className="ink-fadein ink-hatch soft" d={BEN.tone} style={v({ '--dl': '1.2s' })} />
          <Out d={BEN.ink} w={1.4} dl=".4s" />
          {PEOPLE.seated.map((p, i) => <Person key={i} f={p.f} x={p.x} y={p.y} h={p.h} flip={p.flip} dl=".6s" />)}
        </Layer>
        <Layer d={0.8} w={W} h={H}>
          <path className="ink-fadein ink-hatch soft" d={hatchShadow} style={v({ '--dl': '1.4s' })} />
          {PEOPLE.queue.map((p, i) => <Person key={i} f={p.f} x={p.x} y={p.y} h={p.h} flip={p.flip} hot={`q${i}`} dl=".7s" />)}
        </Layer>
      </div>
    </div>
  );
}

/** The queue's shadows on the floor, and hers (her cut-out has none of its own on the drawing). */
const hatchShadow = (() => {
  const r = rng(77);
  let d = '';
  for (const x of [645, 805, 965, 1095, 1228, 1366]) d += hatch(r, x - 70, 1104, 150, 26, 8, 3.4);
  return d;
})();


