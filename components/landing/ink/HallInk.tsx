'use client';

import { useRef } from 'react';
import { arch, circ, ell, fillPoly, hatch, leaf, leafShape, line, poly, rect, rng, shape } from './draw';
import { Layer, Out, PAPER, Person, useInk, v, type Zone } from './kit';
import { person, type Pose } from './people';

/**
 * 3 · The wide hall seen from high up (2400 × 992, as bg-hall-wide), etched: the counters along the back wall, the
 * queue winding down to where she joins it, the benches, the booth by the window, the tablet stand. The story's camera
 * glides over this (story.ts), so its anchors keep the painting's places: her spot at the end of the queue
 * ('hall-queue-spot', feet at 60.3%), the stand ('hall-stand', base 64.6-68.1% × 70.5-74.5%).
 *
 * The floor: walls meet at C (1560, 300); the back wall runs left along (-1, 0.2), the right wall right along (1, 0.58).
 */
const W = 2400;
const H = 992;
const C: [number, number] = [1560, 300];
const base = (x: number) => C[1] + 0.2 * (C[0] - x);
/** A floor point: `a` along the back wall (leftward), `b` along the right wall (rightward). */
const F = (a: number, b: number): [number, number] => [C[0] - a + b, C[1] + 0.2 * a + 0.58 * b];
/** How tall a standing person is with feet at screen y (the painting's scale: 22.5% of the height at her spot). */
const ht = (y: number) => 120 + 0.17 * y;

function walls() {
  const r = rng(401);
  let heavy = '';
  let light = '';
  let tone = '';
  let dark = '';
  const washes: { d: string; c: string; o: number }[] = [];
  heavy += line(r, 0, base(0), C[0], C[1], 0.8) + line(r, C[0], C[1], 2400, C[1] + 0.58 * 840, 0.8) + line(r, C[0], 0, C[0], C[1], 0.4);
  // the pillar by the corner
  heavy += rect(r, 1494, 0, 64, 440, 0.4) + line(r, 1558, 440, 1580, 428) + line(r, 1580, 0, 1580, 428);
  tone += fillPoly(r, [[1558, 0], [1580, 0], [1580, 428], [1558, 440]], 80, 3);
  heavy += rect(r, 1486, 420, 80, 22, 0.3);
  // the back wall's counters: barred windows, the clerks behind, files, and the desks before them
  for (const [xa, xb] of [[300, 520], [600, 820], [880, 1080]]) {
    const q = [[xa, base(xa) - 520], [xb, base(xb) - 520], [xb, base(xb) - 240], [xa, base(xa) - 240]] as [number, number][];
    heavy += poly(r, q, true, 0.5);
    for (let x = xa + 22; x < xb; x += 24) light += line(r, x, base(x) - 518, x, base(x) - 242, 0.2);
    dark += fillPoly(r, q, 25, 7);
    const mx = (xa + xb) / 2;
    light += circ(mx - 40, base(mx) - 330, 16) + `M${mx - 76} ${base(mx) - 250}Q${mx - 40} ${base(mx) - 312} ${mx - 4} ${base(mx) - 250}`;
    for (let i = 0; i < 6; i++) light += rect(r, mx + 20, base(mx) - 256 - i * 12, 60, 12, 0.2);
    light += rect(r, xa + 30, base(xa) - 600, 120, 34, 0.3);
  }
  // the long desk: its top and front, from the left wall to the third window
  const dt = (x: number): [number, number] => [x + 120, base(x) + 70 - 240];
  const db = (x: number): [number, number] => [x + 120, base(x) + 70];
  heavy += line(r, 280, base(280) - 240, 1100, base(1100) - 240, 0.6) + line(r, ...dt(280), ...dt(1100), 0.6) + line(r, ...db(280), ...db(1100), 0.6);
  heavy += line(r, ...dt(1100), ...db(1100), 0.4) + line(r, 1100, base(1100) - 240, ...dt(1100), 0.4);
  tone += fillPoly(r, [dt(280), dt(1100), db(1100), db(280)], 85, 5);
  washes.push({ d: shape([dt(280), dt(1100), db(1100), db(280)]), c: '#c8643c', o: 0.3 });
  for (const x of [340, 420, 660, 740, 940]) for (let i = 0; i < 4; i++) light += rect(r, x + 120, base(x) - 170 - i * 10, 50, 10, 0.2);
  // the notice board, the cupboards
  heavy += rect(r, 0, 115, 190, 175, 0.4) + rect(r, 8, 123, 174, 159, 0.3);
  for (const [x, y] of [[30, 150], [90, 140], [130, 190], [40, 220]]) light += rect(r, x, y, 34, 44, 0.2);
  washes.push({ d: 'M8 123h174v159h-174Z', c: '#c8643c', o: 0.35 });
  for (const [x, w] of [[0, 96], [92, 172]]) {
    const q = [[x, base(x) - 290], [x + w, base(x + w) - 290], [x + w, base(x + w) + 30], [x, base(x) + 30]] as [number, number][];
    heavy += poly(r, q, true, 0.4) + line(r, x + w / 2, base(x + w / 2) - 290, x + w / 2, base(x + w / 2) + 30);
    tone += fillPoly(r, q, 75, 5);
  }
  heavy += poly(r, [[1346, 158], [1488, 150], [1488, 456], [1346, 462]], true, 0.4) + poly(r, [[1346, 158], [1488, 150], [1500, 140], [1360, 148]], true, 0.3);
  light += 'M1418 158v300M1406 300h-8M1430 300h8';
  tone += fillPoly(r, [[1346, 158], [1488, 150], [1488, 456], [1346, 462]], 80, 6);
  // windows high on the walls, and the tall arched one on the right
  heavy += rect(r, 1226, 0, 108, 200, 0.3) + rect(r, 1600, 0, 226, 160, 0.3) + line(r, 1280, 0, 1280, 200) + line(r, 1713, 0, 1713, 160);
  heavy += arch(r, 2162, 620, 190, 230) + arch(r, 2150, 632, 214, 230);
  light += line(r, 2225, 140, 2225, 620) + line(r, 2290, 140, 2290, 620) + line(r, 2162, 360, 2352, 360) + line(r, 2162, 480, 2352, 480);
  for (const d of ['M1226 0h108v200h-108Z', 'M1600 0h226v160h-226Z', 'M2162 620L2162 230A95 95 0 0 1 2352 230L2352 620Z']) washes.push({ d, c: '#e8b853', o: 0.4 });
  // the floor's tiles, and the sunlight from the arched window lying across them
  const floor = [[0, base(0)], C, [2400, C[1] + 0.58 * 840], [2400, 992], [0, 992]] as [number, number][];
  light += fillPoly(r, floor, 168.7, 92, 0.04) + fillPoly(r, floor, 30.1, 92, 0.04);
  for (const [x0, w0] of [[1700, 150], [1980, 130], [1300, 170]]) {
    const q = [[x0 + 420, 660], [x0 + 420 + w0, 690], [x0 + w0, 992], [x0 - 60, 992]] as [number, number][];
    washes.push({ d: shape(q), c: '#e8b853', o: 0.18 });
  }
  return { heavy, light, tone, dark, washes };
}

/** The booth, the stand, the plant: the story's destination. */
function booth() {
  const r = rng(431);
  let heavy = '';
  let light = '';
  let tone = '';
  const L = F(450, 540);
  const Fr = F(450, 760);
  const R = F(150, 760);
  const Bk = F(150, 540);
  const up = (p: [number, number], hgt: number): [number, number] => [p[0], p[1] - hgt];
  const faceL = [L, Fr, up(Fr, 200), up(L, 200)] as [number, number][];
  const faceR = [Fr, R, up(R, 200), up(Fr, 200)] as [number, number][];
  const top = [up(L, 200), up(Fr, 200), up(R, 200), up(Bk, 200)] as [number, number][];
  heavy += poly(r, faceL, true, 0.5) + poly(r, faceR, true, 0.5) + poly(r, top, true, 0.5);
  const well = [F(410, 580), F(410, 700), F(190, 700), F(190, 580)].map((p) => up(p, 200)) as [number, number][];
  heavy += poly(r, well, true, 0.4);
  tone += fillPoly(r, faceL, 88, 4.4) + fillPoly(r, faceR, 88, 2.8) + fillPoly(r, well, 60, 3);
  // posts and the canopy: eaves, a valance with its trim, the pyramid roof
  const pt = (p: [number, number]) => up(p, 400);
  for (const p of [L, Fr, R, Bk]) heavy += line(r, ...up(p, 200), ...pt(p), 0.3) + line(r, up(p, 200)[0] + 10, up(p, 200)[1], pt(p)[0] + 10, pt(p)[1], 0.3);
  const apex: [number, number] = [1912, 110];
  const eL = pt(L);
  const eF = pt(Fr);
  const eR = pt(R);
  const roofL = [eL, eF, apex] as [number, number][];
  const roofR = [eF, eR, apex] as [number, number][];
  heavy += poly(r, roofL, true, 0.5) + poly(r, roofR, true, 0.5);
  const bandL = [eL, eF, [eF[0], eF[1] + 46], [eL[0], eL[1] + 46]] as [number, number][];
  const bandR = [eF, eR, [eR[0], eR[1] + 46], [eF[0], eF[1] + 46]] as [number, number][];
  heavy += poly(r, bandL, true, 0.4) + poly(r, bandR, true, 0.4);
  tone += fillPoly(r, roofL, 110, 5) + fillPoly(r, roofR, 20, 3.4) + fillPoly(r, bandR, 85, 3.2);
  // the stand: base, pole, the tablet's bezel turned 21.5° (the page's glow lights its screen)
  heavy += ell(1591, 722, 42, 13) + line(r, 1588, 560, 1588, 718, 0.2) + line(r, 1594, 560, 1594, 718, 0.2);
  const rot = (dx: number, dy: number): [number, number] => {
    const t = (21.5 * Math.PI) / 180;
    return [1590.4 + dx * Math.cos(t) - dy * Math.sin(t), 532.9 + dx * Math.sin(t) + dy * Math.cos(t)];
  };
  const bezel = [rot(-23, -31), rot(23, -31), rot(23, 31), rot(-23, 31)];
  // the plant in the corner
  const pot = [[2088, 722], [2162, 722], [2150, 796], [2100, 796]] as [number, number][];
  heavy += poly(r, pot, true, 0.4);
  tone += fillPoly(r, pot, 70, 3);
  let leaves = '';
  let leafFill = '';
  for (let i = 0; i < 12; i++) {
    const a = -160 + i * 12 + (r() - 0.5) * 10;
    const len = 80 + r() * 70;
    leaves += leaf(r, 2125, 720, len, a);
    leafFill += leafShape(2125, 720, len, a, 0.18);
  }
  return { heavy, light, tone, faceL, faceR, top, roofL, roofR, bandL, bandR, bezel, leaves, leafFill, pot };
}

/** Benches along the back wall's line, and the table at the front left. */
function furniture() {
  const r = rng(461);
  let ink = '';
  let tone = '';
  const bench = (x0: number, x1: number, y0: number) => {
    const y1 = y0 - 0.2 * (x1 - x0);
    const top = [[x0, y0], [x1, y1], [x1 + 26, y1 + 15], [x0 + 26, y0 + 15]] as [number, number][];
    ink += poly(r, top, true, 0.4) + line(r, x0 + 26, y0 + 15, x0 + 26, y0 + 24) + line(r, x1 + 26, y1 + 15, x1 + 26, y1 + 24);
    for (const [x, y] of [[x0 + 30, y0 + 22], [x1 + 10, y1 + 22], [x0 + 6, y0 + 4], [x1 - 14, y1 + 4]]) ink += line(r, x, y, x, y + 70);
    tone += fillPoly(r, top, 70, 3.2);
  };
  bench(548, 960, 520);
  bench(640, 970, 642);
  const table = [[0, 650], [392, 572], [430, 594], [30, 676]] as [number, number][];
  ink += poly(r, table, true, 0.4);
  for (const [x, y] of [[20, 676], [400, 594], [380, 578], [10, 652]]) ink += line(r, x, y, x, y + 90);
  tone += fillPoly(r, table, 70, 3.2);
  for (const [x, y] of [[80, 640], [230, 612], [300, 600]]) ink += rect(r, x, y - 12, 40, 26, 0.2);
  return { ink, tone };
}

type Who = { x: number; y: number; pose: Pose; flip?: boolean; paper?: boolean };
const STAND: Who[] = [
  { x: 430, y: 490, pose: 'man', flip: true, paper: true }, { x: 504, y: 536, pose: 'man', flip: true },
  { x: 716, y: 386, pose: 'man', flip: true }, { x: 796, y: 384, pose: 'woman', flip: true, paper: true },
  { x: 984, y: 266, pose: 'man', flip: true, paper: true }, { x: 1052, y: 254, pose: 'woman', flip: true },
  { x: 880, y: 446, pose: 'man', flip: true }, { x: 936, y: 470, pose: 'man', flip: true, paper: true },
  { x: 990, y: 486, pose: 'woman', flip: true }, { x: 1046, y: 506, pose: 'man', flip: true, paper: true },
  { x: 1104, y: 528, pose: 'man', flip: true }, { x: 1110, y: 382, pose: 'man', paper: true },
  { x: 1182, y: 402, pose: 'man', flip: true }, { x: 1246, y: 434, pose: 'woman', paper: true }, { x: 1306, y: 466, pose: 'man', flip: true, paper: true },
  { x: 96, y: 936, pose: 'man', flip: true }, { x: 200, y: 892, pose: 'man', flip: true, paper: true }, { x: 296, y: 846, pose: 'woman', flip: true, paper: true },
  { x: 424, y: 812, pose: 'man', flip: true }, { x: 524, y: 764, pose: 'man', flip: true, paper: true },
];
const SIT: Who[] = [
  { x: 620, y: 598, pose: 'man-sit', flip: true, paper: true }, { x: 712, y: 580, pose: 'woman-sit', flip: true },
  { x: 804, y: 562, pose: 'man-sit', flip: true }, { x: 892, y: 544, pose: 'woman-sit', flip: true, paper: true },
  { x: 708, y: 722, pose: 'man-sit', flip: true, paper: true }, { x: 800, y: 704, pose: 'woman-sit', flip: true }, { x: 890, y: 686, pose: 'man-sit', flip: true },
  { x: 70, y: 730, pose: 'man-sit', flip: true, paper: true }, { x: 210, y: 702, pose: 'woman-sit', flip: true }, { x: 320, y: 680, pose: 'man-sit', flip: true },
];

const WALLS = walls();
const BOOTH = booth();
const FURN = furniture();
const PEOPLE = [...STAND.map((p, i) => ({ ...p, h: ht(p.y), f: person(800 + i, p.pose, { paper: p.paper }) })),
  ...SIT.map((p, i) => ({ ...p, h: ht(p.y), f: person(900 + i, p.pose, { paper: p.paper }) }))]
  .sort((a, b) => a.y - b.y);

const ZONES: Zone[] = [
  ...PEOPLE.map((p, i) => ({ name: `h${i}`, hit: (u: number, w: number) => Math.abs(u - p.x) < 34 && w > p.y - p.h && w < p.y, ms: 1400, el: `h${i}` })),
  { name: 'plant', hit: (u, w) => Math.hypot(u - 2125, w - 680) < 140, ms: 2000, el: 'plant' },
  { name: 'canopy', hit: (u, w) => u > 1640 && u < 2190 && w > 100 && w < 360, ms: 1800, el: 'canopy' },
];

export default function HallInk() {
  const ref = useRef<HTMLDivElement>(null);
  useInk(ref, { w: W, h: H, zones: ZONES });
  return (
    <div className="ink ink-frame ink-hall" ref={ref}>
      <div className="ink-fade">
        <Layer d={0.15} w={W} h={H}>
          <g className="ink-wash" style={v({ '--dl': '1.4s' })}>
            {WALLS.washes.map((w, i) => <path key={i} className={w.o < 0.2 ? 'ink-beam' : undefined} d={w.d} fill={w.c} opacity={w.o} />)}
          </g>
          <g className="ink-fadein" style={v({ '--dl': '.9s' })}>
            <path className="ink-hatch soft" d={WALLS.tone} />
            <path className="ink-hatch" d={WALLS.dark} />
          </g>
          <Out d={WALLS.heavy} w={1.1} dl="0s" />
          <Out d={WALLS.light} w={.6} dl=".3s" split={false} />
          <path className="ink-fadein ink-hatch soft" d={FURN.tone} style={v({ '--dl': '1.1s' })} />
          <Out d={FURN.ink} w={.9} dl=".4s" />
          {PEOPLE.map((p, i) => <Person key={i} f={p.f} x={p.x} y={p.y} h={p.h} flip={p.flip} hot={`h${i}`} dl=".5s" idle={false} />)}
        </Layer>
        <Layer d={0.3} w={W} h={H}>
          <g className="ink-wash" style={v({ '--dl': '1.6s' })}>
            <path d={shape(BOOTH.faceL)} fill="#c8643c" opacity={0.35} />
            <path d={shape(BOOTH.faceR)} fill="#99452c" opacity={0.4} />
          </g>
          <g className="ink-canopy" data-hot="canopy">
            <g className="ink-wash" style={v({ '--dl': '1.6s' })}>
              <path d={shape(BOOTH.roofL)} fill="#2d5686" opacity={0.55} />
              <path d={shape(BOOTH.roofR)} fill="#2d5686" opacity={0.75} />
              <path d={shape(BOOTH.bandL)} fill="#2d5686" opacity={0.65} />
              <path d={shape(BOOTH.bandR)} fill="#2d5686" opacity={0.8} />
            </g>
          </g>
          <path className="ink-fadein ink-hatch soft" d={BOOTH.tone} style={v({ '--dl': '1s' })} />
          <Out d={BOOTH.heavy} w={1.1} dl=".2s" />
          <path className="ink-fill" d={shape(BOOTH.bezel)} fill="#3d3a35" />
          <g className="ink-plant" data-hot="plant">
            <path d={BOOTH.leafFill} fill={PAPER} />
            <g className="ink-wash" style={v({ '--dl': '1.8s' })}><path d={BOOTH.leafFill} fill="#8f9a5a" opacity={0.55} /></g>
            <Out d={BOOTH.leaves} w={.75} dl=".7s" />
          </g>
          <path className="ink-wash" d={shape(BOOTH.pot)} fill="#c8643c" opacity={0.55} style={v({ '--dl': '1.8s' })} />
        </Layer>
      </div>
    </div>
  );
}


