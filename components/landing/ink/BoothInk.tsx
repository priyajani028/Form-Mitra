'use client';

import { useRef } from 'react';
import { arch, ell, fillPoly, hatch, leaf, leafShape, line, poly, rect, rng, shape } from './draw';
import { Fan, Layer, Out, PAPER, Person, useInk, v, type Zone } from './kit';
import { person } from './people';

/**
 * 3 · The booth in the hall, etched (16:9, 1600 × 900), and 4 · the same hall seen from inside the booth, behind the
 * tablet in her hands. The tablet stand stands where art.ts puts its screen ('booth-tablet': 48.75-51.65% × 55.7-60.3%)
 * and her cut-out ('booth-citizen') touches it; the lit screen is the page's own layer.
 */
const W = 1600;
const H = 900;
const VP: [number, number] = [180, 520];

/** The hall: pillars, the back wall with its arched window and the light through it, the deep hall to the left. */
function hall(seed: number) {
  const r = rng(seed);
  let heavy = '';
  let light = '';
  let tone = '';
  let dark = '';
  const washes: { d: string; c: string; o: number }[] = [];
  // ceiling beams receding to the left
  for (const y of [40, 120, 190]) heavy += line(r, 1600, y - 30, VP[0] + (1600 - VP[0]) * 0.18, VP[1] - (VP[1] - y) * 0.18, 0.8);
  for (let x = 900; x > 220; x -= 150) light += line(r, x, (x - VP[0]) * -0.35 + 260, x, (x - VP[0]) * -0.35 + 300, 0.3);
  // the back wall on the right: plinth band, wainscot, base
  heavy += line(r, 820, 640, 1600, 640, 0.6) + line(r, 820, 500, 1600, 500, 0.6);
  light += line(r, 820, 508, 1600, 508, 0.6);
  tone += hatch(r, 820, 508, 780, 132, 80, 7);
  // the arched window, its bars, and the light it throws
  heavy += arch(r, 1250, 520, 210, 200) + arch(r, 1238, 532, 234, 200);
  light += line(r, 1320, 110, 1320, 520) + line(r, 1390, 110, 1390, 520) + line(r, 1250, 300, 1460, 300) + line(r, 1250, 410, 1460, 410);
  light += line(r, 1230, 532, 1470, 532) + line(r, 1226, 542, 1474, 542);
  washes.push({ d: `M1250 520L1250 200A105 105 0 0 1 1460 200L1460 520Z`, c: '#e8b853', o: 0.4 });
  washes.push({ d: shape([[1250, 520], [1460, 520], [1180, 900], [820, 900]]), c: '#e8b853', o: 0.14 });
  tone += hatch(r, 900, 0, 330, 500, 120, 9);
  // pillars: the big one at the front, two behind it, one at the left edge
  const pillar = (x: number, w: number, top: number, base: number) => {
    heavy += line(r, x, top, x, base) + line(r, x + w, top, x + w, base);
    heavy += rect(r, x - w * 0.08, base - 34, w * 1.16, 34, 0.4) + rect(r, x - w * 0.12, base - 8, w * 1.24, 10, 0.3);
    light += rect(r, x - w * 0.06, top, w * 1.12, 18, 0.3);
    tone += fillPoly(r, [[x + w * 0.72, top + 18], [x + w, top + 18], [x + w, base - 34], [x + w * 0.72, base - 34]], 75, 3.2);
  };
  pillar(660, 160, 0, 672);
  pillar(462, 96, 70, 612);
  pillar(300, 52, 180, 572);
  pillar(-40, 140, 0, 700);
  // the deep hall to the left: its far wall, and the queue there in silhouette
  heavy += line(r, 120, 560, 470, 560, 0.4);
  light += rect(r, 140, 330, 120, 230, 0.4);
  dark += hatch(r, 120, 430, 340, 130, 100, 7);
  // the floor: tiles in perspective, and the shine near the window
  for (let k = -12; k <= 16; k++) {
    const x = VP[0] + k * 70;
    const ex = VP[0] + (x - VP[0]) * 6;
    light += line(r, x + (ex - x) * 0.12, 560 + 340 * 0.12, ex, 900 + (VP[1] - 560) * -0.0, 0.5);
  }
  for (const y of [596, 618, 646, 682, 730, 790, 862]) light += line(r, 0, y, 1600, y, 0.6);
  return { heavy, light, tone, dark, washes };
}

const QUEUE_FAR = [110, 150, 190, 236, 276, 322, 364, 404].map((x, i) => ({ x, y: 566 + (i % 3) * 3, h: 92 + (i % 3) * 6, f: person(600 + i, i % 3 === 1 ? 'woman' : 'man') }));

/** The booth: canopy, posts, counter; the tablet stand; the plant; the bench. */
function booth() {
  const r = rng(211);
  let heavy = '';
  let light = '';
  let tone = '';
  const FL: [number, number] = [845, 290];
  const FR: [number, number] = [1175, 300];
  const BR: [number, number] = [1372, 270];
  const AP: [number, number] = [1112, 165];
  const roofFront = [FL, FR, AP] as [number, number][];
  const roofSide = [FR, BR, AP] as [number, number][];
  heavy += poly(r, roofFront, true, 0.5) + poly(r, roofSide, true, 0.5);
  tone += fillPoly(r, roofFront, 100, 4.5) + fillPoly(r, roofSide, 20, 3.4);
  const bandF = [FL, FR, [FR[0], FR[1] + 55], [FL[0], FL[1] + 55]] as [number, number][];
  const bandS = [FR, BR, [BR[0], BR[1] + 52], [FR[0], FR[1] + 55]] as [number, number][];
  heavy += poly(r, bandF, true, 0.4) + poly(r, bandS, true, 0.4);
  light += line(r, FL[0], FL[1] + 10, FR[0], FR[1] + 10, 0.3) + line(r, FR[0], FR[1] + 10, BR[0], BR[1] + 10, 0.3);
  light += line(r, FL[0], FL[1] + 45, FR[0], FR[1] + 45, 0.3) + line(r, FR[0], FR[1] + 45, BR[0], BR[1] + 45, 0.3);
  tone += fillPoly(r, bandS, 80, 3.4);
  // posts
  for (const [x, y0, y1] of [[870, 345, 532], [1150, 355, 532], [1336, 322, 512], [1036, 300, 505]] as const) {
    heavy += line(r, x - 6, y0, x - 6, y1) + line(r, x + 6, y0, x + 6, y1);
  }
  // the counter: front, side, top, panels
  const cF = [[850, 532], [1162, 532], [1162, 770], [850, 770]] as [number, number][];
  const cS = [[1162, 532], [1352, 512], [1352, 742], [1162, 770]] as [number, number][];
  const cT = [[838, 522], [1040, 500], [1362, 502], [1162, 532], [850, 532]] as [number, number][];
  heavy += poly(r, cF, true, 0.5) + poly(r, cS, true, 0.5) + poly(r, cT, true, 0.4);
  for (const [x0, x1] of [[872, 952], [972, 1052], [1072, 1144]]) light += rect(r, x0, 562, x1 - x0, 180, 0.3);
  for (const [x0, x1] of [[1180, 1258], [1272, 1336]]) light += poly(r, [[x0, 548 - (x0 - 1162) * 0.1], [x1, 548 - (x1 - 1162) * 0.1], [x1, 735 - (x1 - 1162) * 0.15], [x0, 735 - (x0 - 1162) * 0.15]], true, 0.3);
  tone += fillPoly(r, cS, 85, 3.2) + fillPoly(r, cF, 92, 6.5);
  // the tablet stand (its screen is the page's lit layer, over this bezel)
  heavy += line(r, 800, 550, 800, 732, 0.2) + line(r, 806, 550, 806, 732, 0.2) + ell(803, 736, 42, 9) + 'M786 548l17 -8l17 8';
  const bezel = [[772, 497], [832, 493], [836, 548], [776, 552]] as [number, number][];
  // the plant beside the counter, and the bench by the window
  const pot = [[1246, 706], [1326, 706], [1314, 784], [1258, 784]] as [number, number][];
  heavy += poly(r, pot, true, 0.4) + line(r, 1240, 706, 1332, 706);
  tone += fillPoly(r, pot, 70, 3);
  let leaves = '';
  let leafFill = '';
  for (let i = 0; i < 11; i++) {
    const a = -150 + i * 12 + (r() - 0.5) * 10;
    const len = 70 + r() * 60;
    leaves += leaf(r, 1286, 704, len, a);
    leafFill += leafShape(1286, 704, len, a, 0.18);
  }
  heavy += rect(r, 1400, 610, 200, 14, 0.3) + line(r, 1420, 624, 1416, 720) + line(r, 1580, 624, 1584, 720);
  for (const y of [560, 576, 592]) light += line(r, 1400, y, 1600, y);
  return { heavy, light, tone, roof: [...roofFront, ...roofSide], roofFront, roofSide, bandF, bandS, cF, cS, bezel, leaves, leafFill, pot };
}

const HALL = hall(201);
const BOOTH = booth();

const ZONES: Zone[] = [
  { name: 'fans', hit: (u, w) => u < 520 && w < 360, ms: 2600, el: 'fan' },
  { name: 'plant', hit: (u, w) => u > 1200 && u < 1360 && w > 540 && w < 800, ms: 2000, el: 'plant' },
  { name: 'canopy', hit: (u, w) => u > 840 && u < 1380 && w > 150 && w < 360, ms: 1800, el: 'canopy' },
  { name: 'queue', hit: (u, w) => u < 440 && w > 440 && w < 600, ms: 1600, el: 'far' },
];

function HallLayers({ fans = true }: { fans?: boolean }) {
  return (
    <>
      <Layer d={0.2} w={W} h={H}>
        <g className="ink-wash" style={v({ '--dl': '1.6s' })}>
          {HALL.washes.map((w, i) => <path key={i} className="ink-beam" d={w.d} fill={w.c} opacity={w.o} />)}
        </g>
        <g className="ink-fadein" style={v({ '--dl': '1s' })}>
          <path className="ink-hatch soft" d={HALL.tone} />
          <path className="ink-hatch" d={HALL.dark} />
        </g>
        <Out d={HALL.heavy} w={1.2} dl="0s" />
        <Out d={HALL.light} w={0.8} dl=".3s" />
        {QUEUE_FAR.map((p, i) => <Person key={i} f={p.f} x={p.x} y={p.y} h={p.h} hot="far" dl=".5s" />)}
        {fans ? (
          <>
            <Fan cx={330} cy={150} top={0} rad={90} hot="fan" />
            <Fan cx={190} cy={300} top={220} rad={52} hot="fan" />
          </>
        ) : null}
      </Layer>
    </>
  );
}

export default function BoothInk() {
  const ref = useRef<HTMLDivElement>(null);
  useInk(ref, { w: W, h: H, zones: ZONES });
  return (
    <div className="ink ink-frame" ref={ref}>
      <div className="ink-fade">
        <HallLayers />
        <Layer d={0.5} w={W} h={H}>
          <g className="ink-canopy" data-hot="canopy">
            <g className="ink-wash" style={v({ '--dl': '1.8s' })}>
              <path d={shape(BOOTH.roofFront)} fill="#2d5686" opacity={0.55} />
              <path d={shape(BOOTH.roofSide)} fill="#2d5686" opacity={0.75} />
              <path d={shape(BOOTH.bandF)} fill="#2d5686" opacity={0.65} />
              <path d={shape(BOOTH.bandS)} fill="#2d5686" opacity={0.8} />
              <path d="M845 300L1175 310L1372 280L1372 286L1175 316L845 306ZM845 336L1175 346L1372 316L1372 322L1175 352L845 342Z" fill="#e8b853" />
            </g>
          </g>
          <g className="ink-wash" style={v({ '--dl': '1.9s' })}>
            <path d={shape(BOOTH.cF)} fill="#c8643c" opacity={0.28} />
            <path d={shape(BOOTH.cS)} fill="#99452c" opacity={0.32} />
          </g>
          <path className="ink-fadein ink-hatch soft" d={BOOTH.tone} style={v({ '--dl': '1.2s' })} />
          <Out d={BOOTH.heavy} w={1.2} dl=".2s" />
          <Out d={BOOTH.light} w={0.8} dl=".5s" />
          <path className="ink-fill" d={shape(BOOTH.bezel)} fill="#3d3a35" />
          <g className="ink-plant" data-hot="plant">
            <g className="ink-wash" style={v({ '--dl': '2s' })}><path d={BOOTH.leafFill} fill="#8f9a5a" opacity={0.55} /></g>
            <Out d={BOOTH.leaves} w={1} dl=".8s" />
          </g>
          <path className="ink-wash" d={shape(BOOTH.pot)} fill="#c8643c" opacity={0.55} style={v({ '--dl': '2s' })} />
        </Layer>
      </div>
    </div>
  );
}

/** 4 · Inside the booth, looking out over its counter at the hall (behind the tablet in her hands). */
function inside() {
  const r = rng(233);
  let heavy = '';
  let light = '';
  let tone = '';
  const canopy = [[0, 0], [1600, 0], [1600, 118], [0, 118]] as [number, number][];
  heavy += line(r, 0, 118, 1600, 118) + line(r, 0, 150, 1600, 150);
  for (const [x0, x1] of [[0, 560], [1600, 1040]]) heavy += line(r, x0, 0, x1, 118, 0.4);
  heavy += line(r, 800, 0, 800, 118, 0.3);
  tone += fillPoly(r, canopy, 100, 5.5);
  // posts at either side
  for (const x of [150, 1410]) heavy += line(r, x, 150, x, 720) + line(r, x + 46, 150, x + 46, 720);
  tone += fillPoly(r, [[176, 150], [196, 150], [196, 720], [176, 720]], 80, 3) + fillPoly(r, [[1436, 150], [1456, 150], [1456, 720], [1436, 720]], 80, 3);
  // the counter top in the foreground and its front below
  const top = [[0, 700], [1600, 700], [1600, 760], [0, 760]] as [number, number][];
  heavy += poly(r, top, true, 0.4) + line(r, 0, 772, 1600, 772);
  for (let x = 40; x < 1600; x += 380) light += rect(r, x, 800, 320, 140, 0.3);
  tone += fillPoly(r, top, 4, 6) + fillPoly(r, [[0, 772], [1600, 772], [1600, 900], [0, 900]], 92, 5);
  return { heavy, light, tone, canopy, top };
}
const IN = inside();

const IN_ZONES: Zone[] = [{ name: 'fans', hit: (u, w) => u < 520 && w < 380, ms: 2600, el: 'fan' }];

export function InHandInk() {
  const ref = useRef<HTMLDivElement>(null);
  useInk(ref, { w: W, h: H, zones: IN_ZONES });
  return (
    <div className="ink ink-frame ink-inside" ref={ref}>
      <div className="ink-fade">
        <HallLayers />
        <Layer d={0.6} w={W} h={H}>
          <path d="M0 0H1600V150H0ZM0 700H1600V900H0Z" fill={PAPER} />
          <g className="ink-wash" style={v({ '--dl': '1.8s' })}>
            <path d={shape(IN.canopy)} fill="#2d5686" opacity={0.6} />
            <path d="M0 118H1600V126H0ZM0 142H1600V150H0Z" fill="#e8b853" />
            <path d="M0 700H1600V900H0Z" fill="#c8643c" opacity={0.22} />
          </g>
          <path className="ink-fadein ink-hatch soft" d={IN.tone} style={v({ '--dl': '1.2s' })} />
          <Out d={IN.heavy} w={1.3} dl="0s" />
          <Out d={IN.light} w={0.8} dl=".4s" />
        </Layer>
      </div>
    </div>
  );
}
