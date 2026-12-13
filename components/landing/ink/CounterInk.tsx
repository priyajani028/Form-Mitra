'use client';

import { useRef } from 'react';
import { arch, circ, ell, fillPoly, hatch, line, poly, rect, rng, shape } from './draw';
import { Layer, Out, PAPER, Person, useInk, v, type Zone } from './kit';
import { person } from './people';

/**
 * 5 · The counter room, etched (4:3, 1600 × 1200), in two parts: the room behind the clerk, and the desk in front of
 * him. The clerk himself stays the painting (both his looks, for the story's glance up), cut out along CLERK_CLIP; the
 * monitor drawn here covers the cut below his shoulders. His token slip is where art.ts expects it ('counter-card').
 */
const W = 1600;
const H = 1200;

/** The clerk's outline in the painting (percent of the frame): head, shoulders, the hand with the slip, his arm at left. */
export const CLERK_CLIP = 'polygon(15% 32.6%, 18.3% 33.2%, 20.6% 35%, 21.3% 38%, 21.2% 41.8%, 20.6% 45%, 20.3% 46.6%, 23.5% 48.4%, 25.9% 47.6%, 27.1% 40.9%, 30.8% 41.7%, 30.4% 46.6%, 31.3% 46.5%, 32.3% 48.4%, 32.4% 51.6%, 32.2% 55.5%, 30.6% 55.5%, 30.6% 51.5%, 29.6% 51.2%, 5% 52.4%, 4.8% 53%, 4.8% 79.5%, 2.4% 79.5%, 1.4% 66%, 1.6% 56%, 3.4% 51.2%, 6.2% 48.6%, 11.8% 46.6%, 12.3% 45.2%, 11.2% 43.5%, 10.8% 40.5%, 11.4% 37%, 12.8% 34.2%)';

function back() {
  const r = rng(301);
  let heavy = '';
  let light = '';
  let tone = '';
  let dark = '';
  const washes: { d: string; c: string; o: number }[] = [];
  // the corner of the room, and the right wall's warm plaster
  heavy += line(r, 640, 0, 640, 880, 0.5);
  washes.push({ d: 'M640 0H1600V1060H640Z', c: '#c8643c', o: 0.16 });
  tone += hatch(r, 640, 0, 960, 1000, 110, 14);
  // the small high window and the light falling from it across the walls
  heavy += rect(r, 320, 72, 232, 276, 0.4) + rect(r, 304, 60, 264, 300, 0.4);
  light += line(r, 436, 72, 436, 348) + line(r, 320, 210, 552, 210);
  washes.push({ d: 'M320 72H552V348H320Z', c: '#e8b853', o: 0.4 });
  washes.push({ d: 'M552 120L760 300L760 680L552 480Z', c: '#e8b853', o: 0.14 });
  // the blue steel cupboard, files stacked on it
  heavy += rect(r, 0, 252, 360, 720, 0.4) + line(r, 208, 252, 208, 960) + line(r, 20, 272, 340, 272);
  light += 'M196 560v40M220 560v40';
  washes.push({ d: 'M0 252H360V972H0Z', c: '#2d5686', o: 0.6 });
  tone += hatch(r, 0, 252, 360, 720, 78, 6);
  for (let i = 0; i < 9; i++) light += rect(r, 2 + (i % 2) * 6, 236 - i * 16, 170, 16, 0.2);
  for (let i = 0; i < 5; i++) light += rect(r, 180 + (i % 2) * 5, 262 - i * 13, 150, 13, 0.2);
  light += 'M60 100q30 -14 60 0M60 100l0 136M120 100l0 136';
  // the counter window: frame, bars, the ledge with its slot
  heavy += rect(r, 848, 156, 688, 588, 0.6) + rect(r, 896, 186, 608, 516, 0.5);
  dark += fillPoly(r, [[848, 156], [1536, 156], [1504, 186], [896, 186]], 80, 3) + fillPoly(r, [[848, 156], [896, 186], [896, 702], [848, 744]], 0, 3);
  for (const x of [944, 1000, 1056, 1112, 1168, 1224, 1280, 1336, 1392, 1448]) heavy += line(r, x, 186, x, 702, 0.3) + line(r, x + 9, 186, x + 9, 702, 0.3);
  for (const y of [288, 600]) heavy += line(r, 896, y, 1504, y, 0.3) + line(r, 896, y + 9, 1504, y + 9, 0.3);
  heavy += poly(r, [[800, 702], [1536, 702], [1536, 766], [800, 766]], true, 0.4) + line(r, 800, 792, 1536, 792);
  light += rect(r, 1072, 706, 160, 10, 0.2) + 'M1084 660Q1084 610 1150 606Q1216 610 1216 660';
  tone += fillPoly(r, [[800, 766], [1536, 766], [1536, 792], [800, 792]], 10, 2.6);
  // the hall beyond the bars: arched windows, a round window, a tube light
  light += arch(r, 930, 690, 100, 420) + arch(r, 1210, 690, 110, 440) + circ(1170, 440, 64) + circ(1170, 440, 54);
  light += rect(r, 1270, 228, 220, 14, 0.2) + 'M1300 228v-40M1460 228v-40';
  washes.push({ d: 'M1270 228h220v14h-220Z', c: '#e8b853', o: 0.7 });
  dark += hatch(r, 1420, 520, 84, 180, 80, 6);
  // the floor at the right, below the desk
  for (const x of [1300, 1400, 1500]) light += line(r, x, 1060, x - 60, 1200);
  light += line(r, 1240, 1100, 1600, 1080) + line(r, 1240, 1160, 1600, 1140);
  return { heavy, light, tone, dark, washes };
}

/** People in the hall beyond the window, waiting their turn (small, behind the bars). */
const BEYOND = [
  { x: 1080, y: 708, pose: 'man', flip: false }, { x: 1180, y: 712, pose: 'man', flip: true }, { x: 1286, y: 706, pose: 'woman', flip: true },
  { x: 1382, y: 708, pose: 'woman', flip: false }, { x: 1452, y: 700, pose: 'man', flip: false }, { x: 1494, y: 690, pose: 'man', flip: true },
] as const;
const PEOPLE = BEYOND.map((p, i) => ({ ...p, h: 200 - (i > 3 ? 20 : 0), f: person(700 + i, p.pose, { paper: i === 2 }) }));

function front() {
  const r = rng(331);
  let heavy = '';
  let light = '';
  let tone = '';
  let dark = '';
  // the desk: top, front, the drawers
  const top = [[0, 832], [1262, 856], [1240, 905], [0, 1000]] as [number, number][];
  const face = [[0, 1000], [1240, 905], [1240, 1200], [0, 1200]] as [number, number][];
  heavy += poly(r, top, true, 0.6) + poly(r, face, false, 0.6) + line(r, 1262, 856, 1262, 1200);
  for (const [y0, y1] of [[935, 1060], [1076, 1200]]) light += rect(r, 1050, y0, 176, y1 - y0, 0.3) + `M1110 ${(y0 + y1) / 2}h56`;
  tone += fillPoly(r, top, 4, 7) + fillPoly(r, face, 88, 4.4);
  // the monitor, blank, on its stand (it hides the clerk below the shoulders)
  const mon = [[72, 612], [496, 604], [496, 940], [78, 958]] as [number, number][];
  const scr = [[100, 636], [470, 630], [470, 902], [104, 916]] as [number, number][];
  heavy += poly(r, mon, true, 0.5) + poly(r, scr, true, 0.4);
  dark += fillPoly(r, mon, 70, 2.4);
  heavy += poly(r, [[244, 952], [344, 948], [356, 982], [234, 986]], true, 0.3) + ell(296, 990, 110, 14);
  light += 'M430 925h6M446 924h6M462 923h6';
  // the lamp: base, two arms, the shade and its light
  heavy += ell(552, 896, 54, 15) + line(r, 548, 884, 498, 690, 0.3) + line(r, 560, 884, 510, 690, 0.3) + line(r, 500, 688, 600, 552, 0.3) + line(r, 512, 692, 610, 560, 0.3);
  heavy += circ(504, 690, 10) + circ(606, 556, 9) + 'M600 540L644 520L726 616Q700 664 650 666Z';
  const shade = 'M600 540L644 520L726 616Q700 664 650 666Z';
  tone += fillPoly(r, [[600, 540], [644, 520], [726, 616], [650, 666]], 120, 3);
  // the trays of papers, the pen cup, the stack, the form, the pen
  for (const [y, h] of [[756, 60], [826, 70]]) heavy += poly(r, [[566, y], [812, y], [824, y + h], [556, y + h]], true, 0.3);
  for (let y = 770; y < 812; y += 8) light += line(r, 590, y, 800, y, 0.2);
  for (let y = 846; y < 890; y += 8) light += line(r, 586, y, 806, y, 0.2);
  heavy += poly(r, [[836, 768], [896, 768], [890, 886], [842, 886]], true, 0.3) + 'M850 768l-6 -50M866 768l4 -56M880 768l12 -44';
  tone += fillPoly(r, [[836, 768], [896, 768], [890, 886], [842, 886]], 80, 3);
  for (let i = 0; i < 7; i++) light += rect(r, 850, 914 - i * 7, 196, 7, 0.15);
  const form = [[520, 948], [808, 922], [840, 988], [544, 1012]] as [number, number][];
  heavy += poly(r, form, true, 0.3);
  for (let k = 1; k < 6; k++) light += line(r, 540 + k * 3, 952 + k * 10, 812 + k * 4, 928 + k * 10, 0.15);
  light += 'M700 980l40 -4l4 18l-40 4Z';
  heavy += line(r, 780, 872, 884, 890, 0.2) + line(r, 782, 878, 884, 894, 0.2);
  // the stamp and its ink pad
  heavy += rect(r, 72, 1066, 104, 48, 0.3) + 'M110 1066q-10 -40 4 -60q-12 -16 6 -24q18 8 6 24q14 20 4 60';
  heavy += poly(r, [[176, 1032], [300, 1024], [318, 1080], [192, 1092]], true, 0.3) + poly(r, [[230, 1060], [318, 1052], [330, 1094], [244, 1102]], true, 0.3);
  dark += fillPoly(r, [[230, 1060], [318, 1052], [330, 1094], [244, 1102]], 30, 2.2) + fillPoly(r, [[72, 1066], [176, 1066], [176, 1114], [72, 1114]], 80, 3);
  return { heavy, light, tone, dark, top, face, mon, scr, shade };
}

/** The bell on the desk, its own piece: it rings when touched. */
const BELL = { dome: 'M420 1006Q420 948 456 946Q492 948 492 1006Z', base: ell(456, 1010, 44, 10), knob: circ(456, 940, 7), ring: 'M396 960q-12 18 0 40M380 952q-18 26 0 56M516 960q12 18 0 40M532 952q18 26 0 56' };

const BACK = back();
const FRONT = front();

const BACK_ZONES: Zone[] = PEOPLE.map((p, i) => ({ name: `w${i}`, hit: (u: number, w: number) => Math.abs(u - p.x) < 40 && w > p.y - p.h && w < p.y, ms: 1400, el: `w${i}` }));
const FRONT_ZONES: Zone[] = [
  { name: 'ring', hit: (u, w) => Math.hypot(u - 456, w - 980) < 70, ms: 1300 },
  { name: 'flicker', hit: (u, w) => Math.hypot(u - 640, w - 600) < 110, ms: 1600 },
  { name: 'riffle', hit: (u, w) => u > 520 && u < 1060 && w > 740 && w < 1020, ms: 1400 },
];

/** The room behind the clerk. */
export function CounterBack() {
  const ref = useRef<HTMLDivElement>(null);
  useInk(ref, { w: W, h: H, zones: BACK_ZONES });
  return (
    <div className="ink ink-frame" ref={ref}>
      <div className="ink-fade">
        <Layer d={0.25} w={W} h={H}>
          <g className="ink-wash" style={v({ '--dl': '1.6s' })}>
            {BACK.washes.map((w, i) => <path key={i} d={w.d} fill={w.c} opacity={w.o} />)}
          </g>
          <g className="ink-fadein" style={v({ '--dl': '1s' })}>
            <path className="ink-hatch soft" d={BACK.tone} />
            <path className="ink-hatch" d={BACK.dark} />
          </g>
          {PEOPLE.map((p, i) => <Person key={i} f={p.f} x={p.x} y={p.y} h={p.h} flip={p.flip} hot={`w${i}`} dl=".4s" />)}
          <Out d={BACK.heavy} w={1.7} dl="0s" />
          <Out d={BACK.light} w={0.8} dl=".3s" />
        </Layer>
      </div>
    </div>
  );
}

/** The desk in front of the clerk: monitor, lamp, trays, bell, stamp. */
export function CounterFront() {
  const ref = useRef<HTMLDivElement>(null);
  useInk(ref, { w: W, h: H, zones: FRONT_ZONES });
  return (
    <div className="ink ink-frame ink-front" ref={ref}>
      <div className="ink-fade">
        <Layer d={0.5} w={W} h={H}>
          <path d={shape(FRONT.top)} fill={PAPER} />
          <path d={shape(FRONT.face)} fill={PAPER} />
          <g className="ink-wash" style={v({ '--dl': '1.6s' })}>
            <path d={shape(FRONT.top)} fill="#c8643c" opacity={0.3} />
            <path d={shape(FRONT.face)} fill="#99452c" opacity={0.3} />
          </g>
          <path className="ink-fill" d={shape(FRONT.mon)} fill="#4a4741" />
          <g className="ink-fadein" style={v({ '--dl': '1s' })}>
            <path className="ink-hatch soft" d={FRONT.tone} />
            <path className="ink-hatch" d={FRONT.dark} />
          </g>
          {/* the blank screen over the shading: the desk's real screen sits here in the story */}
          <path className="ink-fill" d={shape(FRONT.scr)} fill="#fffdf8" />
          <g className="ink-lamp">
            <path className="ink-wash ink-glow" d="M650 666L726 616L900 900L560 940Z" fill="#e8b853" opacity={0.35} style={v({ '--dl': '1.8s' })} />
            <path className="ink-wash" d={FRONT.shade} fill="#e8b853" style={v({ '--dl': '1.8s' })} />
          </g>
          <Out d={FRONT.heavy} w={1.6} dl=".1s" />
          <Out d={FRONT.light} w={0.8} dl=".4s" />
          <g className="ink-papers"><path d="M856 866h188v6h-188Z" fill="#fffdf8" /><path d="M856 866h188v6h-188Z" strokeWidth={0.8} /></g>
          <g className="ink-bell">
            <path className="ink-wash" d={`${BELL.dome}${BELL.knob}`} fill="#e8b853" style={v({ '--dl': '1.8s' })} />
            <path d={BELL.base} fill="#99452c" opacity={0.5} />
            <path d={`${BELL.dome}${BELL.base}${BELL.knob}`} strokeWidth={1.5} />
            <path className="ink-ding" d={BELL.ring} strokeWidth={1.6} />
          </g>
        </Layer>
      </div>
    </div>
  );
}
