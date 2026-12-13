'use client';

import { useRef } from 'react';
import { arch, archShape, hatch, leaf, leafShape, line, poly, rect, rng } from './draw';
import { Out, PAPER, useInk, v, type Zone } from './kit';

/**
 * The hero's backdrop as a pen-and-ink etching, drawn in code (draw.ts) rather than painted: the civic building, the
 * tree, the pigeons, two passers-by and an auto-rickshaw are separate pieces, each in its own layer, so each can move
 * and react. Mitra stays the full-colour cut-out laid over it (Hero.tsx). The drawing sits in the 1600 × 900 frame the
 * art boxes use (art.ts) and fades out from the top-right corner into the cream paper (app/landing.css, .ink).
 *
 * Motion: the lines draw themselves in on load; the layers drift a little with the pointer (depth parallax); the
 * pigeons take off when the pointer comes near the parapet, the tree rustles and drops a leaf when it is touched, the
 * rickshaw shakes and puffs when it is. With reduced motion everything rests, fully drawn.
 */

const W = 1600;
const H = 900;

/* ---------------- the building (one seed: the same drawing every render) ---------------- */
function building() {
  const r = rng(11);
  let heavy = '';
  let light = '';
  let shade = '';
  let dark = '';
  let open = ''; // shapes the dark hatching is clipped to
  let wing = ''; // the receding side wing, lightly hatched all over
  let dome = '';
  let cover = ''; // paper under the building, so the far skyline does not show through it
  let stone = '';
  const awnings: string[] = [];
  const jali: string[] = [];
  const X0 = 760;
  const X1 = 1660;

  // corner, ground and plinth
  heavy += line(r, X0, 222, X0, 760) + line(r, 600, 760, X1, 760) + line(r, X0, 735, X1, 735);
  for (let x = X0 + 30; x < X1; x += 42 + r() * 10) light += line(r, x, 737, x, 758, 0.4);

  // ground-floor arcade
  for (let x = 784; x < X1; x += 120) {
    heavy += arch(r, x, 735, 88, 600);
    light += `M${x - 9} 600A53 53 0 0 1 ${x + 97} 600` + rect(r, x + 39, 538, 10, 12, 0.4);
    light += line(r, x + 84, 597, x + 124, 597) + line(r, x + 84, 604, x + 124, 604);
    for (const y of [640, 676, 712]) light += line(r, x + 94, y, x + 114, y, 0.4);
    open += archShape(x, 735, 88, 600);
    dark += hatch(r, x, 550, 88, 186, 62, 3.1) + hatch(r, x, 550, 88, 186, -28, 4.6);
  }

  // the band over the arcade, its dentils and the shadow under it
  heavy += line(r, X0, 505, X1, 505) + line(r, X0, 520, X1, 520);
  light += line(r, X0, 512, X1, 512);
  for (let x = X0 + 6; x < X1; x += 13) light += rect(r, x, 520, 6, 8, 0.25);
  shade += hatch(r, X0, 529, X1 - X0, 13, 18, 3.2);

  // first floor: pilasters, windows with louvred shutters, terracotta awnings
  for (const px of [898, 1018, 1278, 1398, 1518]) {
    light += line(r, px - 5, 300, px - 5, 505) + line(r, px + 5, 300, px + 5, 505) + rect(r, px - 8, 292, 16, 8, 0.3);
  }
  for (const cx of [838, 958, 1338, 1458, 1578]) {
    const x = cx - 28;
    heavy += arch(r, x, 482, 56, 372);
    light += arch(r, x + 6, 478, 44, 374) + line(r, x + 6, 402, x + 50, 402) + line(r, cx, 402, cx, 478);
    for (let y = 408; y < 476; y += 6) light += line(r, x + 9, y, cx - 3, y, 0.25) + line(r, cx + 3, y, x + 47, y, 0.25);
    open += archShape(x + 6, 402, 44, 374);
    dark += hatch(r, x + 6, 348, 44, 56, 55, 2.8);
    heavy += line(r, x - 7, 484, x + 63, 484);
    light += line(r, x - 4, 491, x + 60, 491);
    // the awning, over the top of the arch
    const aw: [number, number][] = [[cx - 34, 318], [cx + 34, 318], [cx + 44, 352], [cx - 44, 352]];
    awnings.push(`M${aw.map((p) => p.join(' ')).join('L')}Z`);
    heavy += poly(r, aw, true, 0.6);
    for (let i = -36; i <= 36; i += 8) light += line(r, cx + i * 0.82, 320, cx + i * 1.05, 350, 0.3);
    for (let i = -44; i < 44; i += 8) light += `M${cx + i} 352q4 6 8 0`;
    shade += hatch(r, cx - 40, 353, 80, 10, 30, 2.6);
  }

  // the jharokha: a projecting balcony with three openings, jali panels and a curved roof
  heavy += line(r, 1064, 336, 1064, 472) + line(r, 1236, 336, 1236, 472) + line(r, 1050, 472, 1250, 472) + line(r, 1056, 480, 1244, 480);
  light += line(r, 1066, 488, 1234, 488) + line(r, 1082, 496, 1218, 496) + line(r, 1100, 504, 1200, 504);
  for (const bx of [1084, 1150, 1216]) light += `M${bx - 8} 480Q${bx - 9} 502 ${bx} 516Q${bx + 9} 502 ${bx + 8} 480`;
  for (const ox of [1074, 1128, 1182]) {
    heavy += arch(r, ox, 472, 44, 396);
    light += rect(r, ox + 3, 434, 38, 36, 0.3);
    jali.push(`M${ox + 3} 434h38v36h-38Z`);
    for (let y = 440; y < 470; y += 7) for (let x = ox + 7; x < ox + 40; x += 8) light += `M${x} ${y}l3 3l-3 3l-3 -3Z`;
    open += archShape(ox, 432, 44, 396);
    dark += hatch(r, ox, 372, 44, 62, 58, 2.6) + hatch(r, ox, 372, 44, 62, -32, 3.8);
  }
  heavy += 'M1044 340Q1150 286 1256 340';
  light += 'M1052 346Q1150 296 1248 346' + line(r, 1150, 313, 1150, 296) + 'M1153 293a3 3 0 1 1 -6 0a3 3 0 1 1 6 0';
  for (let i = -90; i <= 90; i += 15) light += line(r, 1150 + i, 336 - (1 - (i / 104) ** 2) * 26, 1150 + i * 1.04, 344 - (1 - (i / 100) ** 2) * 24, 0.2);
  shade += hatch(r, 1238, 342, 18, 140, 62, 3) + hatch(r, 1060, 347, 180, 8, 10, 2.6);

  // upper cornice and its brackets
  heavy += line(r, X0, 270, X1, 270) + line(r, X0, 290, X1, 290);
  light += line(r, X0, 279, X1, 279);
  for (let x = X0 + 10; x < X1; x += 34) light += `M${x} 290v9q0 3 4 3`;
  shade += hatch(r, X0, 292, X1 - X0, 12, 16, 3.4);

  // parapet: piers and balusters
  heavy += line(r, X0, 228, X1, 228);
  light += line(r, X0, 236, X1, 236) + line(r, X0, 262, X1, 262);
  const piers = [X0 + 6, 900, 1020, 1280, 1400, 1520, 1640];
  for (const px of piers) light += rect(r, px - 7, 218, 14, 52, 0.3) + line(r, px - 10, 216, px + 10, 216);
  for (let x = X0 + 16; x < X1; x += 11) {
    if (piers.some((p) => Math.abs(p - x) < 11)) continue;
    light += `M${x} 238Q${x - 3} 249 ${x} 260M${x + 4} 238Q${x + 7} 249 ${x + 4} 260`;
  }

  // chhatris: pavilions on the roof, the big one over the jharokha
  const chhatri = (cx: number, base: number, s: number) => {
    const top = base - 72 * s;
    heavy += rect(r, cx - 60 * s, base - 14 * s, 120 * s, 14 * s, 0.4);
    for (const c of [-50, -17, 17, 50]) {
      light += line(r, cx + (c - 3) * s, base - 14 * s, cx + (c - 3) * s, top + 8 * s) + line(r, cx + (c + 3) * s, base - 14 * s, cx + (c + 3) * s, top + 8 * s);
    }
    for (const [a, b] of [[-47, -20], [-14, 14], [20, 47]]) light += `M${cx + a * s} ${top + 22 * s}Q${cx + ((a + b) / 2) * s} ${top + 8 * s} ${cx + b * s} ${top + 22 * s}`;
    open += `M${cx - 47 * s} ${base - 14 * s}V${top + 18 * s}H${cx + 47 * s}V${base - 14 * s}Z`;
    dark += hatch(r, cx - 47 * s, top + 12 * s, 94 * s, (base - top - 24 * s), 60, 3) + hatch(r, cx - 47 * s, top + 12 * s, 94 * s, (base - top - 24 * s), -30, 4.2);
    heavy += line(r, cx - 72 * s, top + 2 * s, cx + 72 * s, top + 2 * s) + line(r, cx - 62 * s, top + 10 * s, cx + 62 * s, top + 10 * s);
    light += line(r, cx - 72 * s, top + 2 * s, cx - 62 * s, top + 10 * s) + line(r, cx + 72 * s, top + 2 * s, cx + 62 * s, top + 10 * s);
    const d = `M${cx - 54 * s} ${top}C${cx - 64 * s} ${top - 36 * s} ${cx - 22 * s} ${top - 50 * s} ${cx} ${top - 66 * s}C${cx + 22 * s} ${top - 50 * s} ${cx + 64 * s} ${top - 36 * s} ${cx + 54 * s} ${top}`;
    heavy += d;
    dome += `${d}Z`;
    cover += `M${cx - 72 * s} ${top}H${cx + 72 * s}V${base}H${cx - 72 * s}Z${d}Z`;
    for (const k of [-34, -14, 10, 30]) light += `M${cx + k * s} ${top}Q${cx + k * 0.7 * s} ${top - 40 * s} ${cx} ${top - 64 * s}`;
    shade += hatch(r, cx + 4 * s, top - 64 * s, 62 * s, 64 * s, 72, 2.8);
    light += line(r, cx, top - 66 * s, cx, top - 92 * s) + `M${cx + 4 * s} ${top - 76 * s}a${4 * s} ${4 * s} 0 1 1 ${-8 * s} 0a${4 * s} ${4 * s} 0 1 1 ${8 * s} 0`;
  };
  chhatri(1150, 228, 1);
  chhatri(812, 228, 0.6);
  chhatri(1586, 228, 0.6);

  // the side wing, receding to the left (two openings below, two windows above)
  const top = (x: number) => 228 + (X0 - x) * 0.4595;
  const bot = (x: number) => 760 - (X0 - x) * 0.1622;
  const at = (x: number, t: number) => top(x) + t * (bot(x) - top(x));
  heavy += line(r, X0, 228, 612, top(612)) + line(r, 612, top(612), 612, bot(612)) + line(r, 612, bot(612), X0, 760);
  light += line(r, X0, 268, 612, at(612, 0.06)) + line(r, X0, 505, 612, at(612, 0.53)) + line(r, X0, 520, 612, at(612, 0.56));
  wing += `M${X0} 228L612 ${top(612)}L612 ${bot(612)}L${X0} 760Z`;
  for (const [xa, xb] of [[632, 668], [692, 730]]) {
    for (const [t0, t1, ta] of [[1, 0.74, 0.64], [0.46, 0.28, 0.21]]) {
      const m = (xa + xb) / 2;
      const d = `M${xa} ${at(xa, t0)}L${xa} ${at(xa, t1)}Q${m} ${at(m, ta) - 6} ${xb} ${at(xb, t1)}L${xb} ${at(xb, t0)}`;
      heavy += d;
      open += `${d}Z`;
      dark += hatch(r, xa, at(xb, ta) - 10, xb - xa, at(xa, t0) - at(xb, ta) + 14, 60, 3.2);
    }
  }
  const wingTone = hatch(r, 610, 222, 152, 540, 45, 4.4) + hatch(r, 610, 222, 152, 540, -40, 7);

  // a few loose strokes for the sky, as an etcher would leave
  let sky = '';
  for (let i = 0; i < 16; i++) {
    const y = 36 + r() * 160;
    const x = 860 + r() * 520;
    sky += line(r, x, y, x + 30 + r() * 80, y + (r() - 0.5) * 3, 0.6);
  }

  // masonry: short courses and joints on the walls, kept off the openings
  const blocked = (x: number) => [838, 958, 1338, 1458, 1578].some((c) => Math.abs(x - c) < 40) || (x > 1040 && x < 1262);
  for (let y = 306; y < 500; y += 13) {
    let x = X0 + 4 + r() * 24;
    while (x < X1 - 12) {
      const len = 14 + r() * 24;
      if (r() < 0.42 && !blocked(x) && !blocked(x + len)) {
        stone += line(r, x, y, x + len, y, 0.25);
        if (r() < 0.5) stone += line(r, x + len, y, x + len, y + 13, 0.2);
      }
      x += len + 6 + r() * 26;
    }
  }
  for (let x = 784; x < X1; x += 120) for (let y = 616; y < 734; y += 12) if (r() < 0.7) stone += line(r, x + 91 + r() * 4, y, x + 117 - r() * 4, y, 0.2);
  for (let x = X0; x < 1640; x += 26 + r() * 30) stone += line(r, x, 214 - r() * 2, x + 10 + r() * 14, 214 - r() * 2, 0.2);
  // tone: denser shade towards the ground and under the sills
  shade += hatch(r, X0, 690, X1 - X0, 44, 38, 4.2) + hatch(r, X0, 456, X1 - X0, 24, 38, 6.5);
  cover += `M${X0} 214H${X1}V760H${X0}Z${wing}`;

  return { heavy, light, shade, dark, open, wing, wingTone, dome, awnings, jali, sky, cover, stone };
}

/* ---------------- the tree, top right: branches and leaf clusters that sway on their own ---------------- */
function tree() {
  const r = rng(29);
  const limbs =
    'M1660 46C1580 58 1510 92 1418 152M1660 70C1590 82 1520 112 1452 146M1520 84C1500 64 1484 46 1466 24M1478 124C1440 116 1408 116 1376 126' +
    'M1660 228C1610 232 1566 252 1512 300M1660 250C1612 256 1572 274 1528 306M1600 238C1590 210 1580 196 1564 180';
  const bark = hatch(r, 1420, 40, 240, 120, 100, 7) + hatch(r, 1520, 220, 140, 80, 95, 7);
  const spots: { cx: number; cy: number; rad: number; n: number; o: string; sd: number }[] = [
    { cx: 1446, cy: 118, rad: 62, n: 34, o: '100% 30%', sd: 6.2 },
    { cx: 1540, cy: 54, rad: 58, n: 32, o: '100% 50%', sd: 5.4 },
    { cx: 1378, cy: 150, rad: 46, n: 24, o: '100% 20%', sd: 7 },
    { cx: 1526, cy: 270, rad: 56, n: 30, o: '100% 20%', sd: 5.8 },
    { cx: 1604, cy: 150, rad: 64, n: 36, o: '100% 50%', sd: 6.6 },
    { cx: 1494, cy: 186, rad: 44, n: 22, o: '80% 0%', sd: 5 },
  ];
  const clusters = spots.map((s) => {
    let ink = '';
    let fill = '';
    let shadeLeaves = '';
    for (let i = 0; i < s.n; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * s.rad;
      const x = s.cx + Math.cos(a) * d;
      const y = s.cy + Math.sin(a) * d * 0.8;
      const ang = (a * 180) / Math.PI + (r() - 0.5) * 70 + 25;
      const len = 17 + r() * 10;
      ink += leaf(r, x, y, len, ang);
      const shape = leafShape(x, y, len, ang);
      fill += shape;
      if (y > s.cy + 4 || r() < 0.2) shadeLeaves += shape;
    }
    const tone = hatch(r, s.cx - s.rad - 30, s.cy - s.rad - 30, 2 * s.rad + 60, 2 * s.rad + 60, 58, 2.8);
    return { ...s, ink, fill, shadeLeaves, tone };
  });
  const falling = [
    { x: 1430, y: 160, a: 100, fd: '0s' },
    { x: 1520, y: 110, a: 40, fd: '.35s' },
    { x: 1500, y: 300, a: 140, fd: '.7s' },
  ].map((l) => ({ ...l, ink: leaf(r, l.x, l.y, 20, l.a), fill: leafShape(l.x, l.y, 20, l.a) }));
  return { limbs, bark, clusters, falling };
}

/* ---------------- the street: two passers-by, the auto-rickshaw, the ground ---------------- */
function street() {
  const r = rng(47);
  let ground = '';
  for (let i = 0; i < 20; i++) {
    const y = 772 + r() * 110;
    const x = 1120 + r() * 460;
    ground += line(r, x, y, x + 18 + r() * 60, y + (r() - 0.5) * 2, 0.5);
  }
  const cast = hatch(r, 1140, 762, 500, 26, 14, 3.4);

  // a passer-by in local coordinates (feet at 0, facing right, about 70 tall)
  const person = (kind: 'man' | 'woman') => {
    const head = 'M5 -64a5 5 0 1 1 -10 0a5 5 0 1 1 10 0';
    if (kind === 'man') {
      return {
        body: head + poly(r, [[-6, -57], [6, -57], [9, -28], [-9, -28]], true, 0.3) + line(r, -6, -55, -10, -36, 0.3) + line(r, 6, -55, 11, -37, 0.3) + 'M-6 -66q6 -7 12 0',
        tone: line(r, -3, -54, -4, -31, 0.2) + line(r, 1, -54, 1, -31, 0.2) + line(r, 5, -54, 6, -31, 0.2),
        legA: 'M-3 -28L-4 0l4 0',
        legB: 'M3 -28L4 0l4 0',
      };
    }
    return {
      body: head + poly(r, [[-6, -57], [6, -57], [10, -8], [-10, -8]], true, 0.3) + line(r, 6, -56, -8, -30, 0.3) + line(r, 6, -55, 9, -66, 0.3) +
        'M-7 -72a7 4 0 1 0 14 0a7 4 0 1 0 -14 0M-5 -74q5 -10 10 0',
      tone: line(r, -7, -26, 8, -40, 0.2) + line(r, -8, -18, 9, -32, 0.2) + line(r, -9, -10, 10, -24, 0.2),
      legA: 'M-3 -8L-4 0l4 0',
      legB: 'M3 -8L4 0l4 0',
    };
  };

  // the auto-rickshaw, facing left, in local coordinates (wheels on y 170)
  const rk = {
    body:
      'M34 36Q40 8 92 6L178 6Q196 8 197 30L197 132' +
      poly(r, [[34, 36], [22, 84], [10, 112], [12, 132], [197, 132]], false, 0.4) +
      line(r, 34, 36, 197, 34, 0.4) + rect(r, 104, 36, 78, 70, 0.4) + line(r, 22, 84, 104, 86, 0.3) +
      'M36 70L54 80M18 96a5 5 0 1 0 0.1 0' + line(r, 96, 40, 96, 106, 0.3) +
      'M20 132Q44 108 70 132M136 132Q162 106 190 132',
    roof: hatch(r, 40, 8, 156, 26, 80, 2.4) + hatch(r, 40, 8, 156, 26, -10, 3.6),
    cabin: hatch(r, 104, 36, 78, 70, 60, 3) + hatch(r, 104, 36, 78, 70, -30, 4.2),
    front: hatch(r, 40, 40, 54, 44, 70, 4.6),
    wash: 'M22 84L10 112L12 132L197 132L197 106L104 106L104 86Z',
    shadow: hatch(r, 0, 166, 210, 12, 4, 3),
  };
  const wheel = (cx: number, cy: number, rad: number) =>
    `M${cx + rad} ${cy}a${rad} ${rad} 0 1 1 ${-2 * rad} 0a${rad} ${rad} 0 1 1 ${2 * rad} 0` +
    `M${cx + rad - 5} ${cy}a${rad - 5} ${rad - 5} 0 1 1 ${-2 * (rad - 5)} 0a${rad - 5} ${rad - 5} 0 1 1 ${2 * (rad - 5)} 0` +
    `M${cx + 5} ${cy}a5 5 0 1 1 -10 0a5 5 0 1 1 10 0` +
    [0, 72, 144, 216, 288].map((a) => {
      const t = (a * Math.PI) / 180;
      const f = (n: number) => n.toFixed(1); // rounded, so the server and the browser print the same path
      return `M${f(cx + Math.cos(t) * 5)} ${f(cy + Math.sin(t) * 5)}L${f(cx + Math.cos(t) * (rad - 5))} ${f(cy + Math.sin(t) * (rad - 5))}`;
    }).join('');
  return { ground, cast, man: person('man'), woman: person('woman'), rk, wheelF: wheel(44, 148, 22), wheelR: wheel(162, 146, 24) };
}

/* ---------------- far away: a dome, a clock tower and rooftops behind the building (lighter, slower) ---------------- */
function skyline() {
  const r = rng(61);
  let d = '';
  let tone = '';
  d += 'M928 222C924 196 944 176 966 166C988 176 1008 196 1004 222' + line(r, 966, 166, 966, 146) + 'M969 142a3 3 0 1 1 -6 0a3 3 0 1 1 6 0';
  d += line(r, 918, 222, 1014, 222) + 'M944 222Q946 200 966 186Q986 200 988 222';
  tone += hatch(r, 972, 178, 26, 42, 76, 3.2);
  d += rect(r, 1300, 122, 36, 100, 0.4) + rect(r, 1306, 136, 24, 24, 0.3) + 'M1325 148a7 7 0 1 1 -14 0a7 7 0 1 1 14 0M1318 148V142M1318 148l5 3';
  d += 'M1294 122L1318 92L1342 122' + line(r, 1318, 92, 1318, 74);
  for (let y = 170; y < 220; y += 14) d += rect(r, 1312, y, 12, 9, 0.2);
  tone += hatch(r, 1320, 166, 16, 56, 82, 3) + hatch(r, 1318, 96, 22, 26, 70, 3);
  const roofs: [number, number][][] = [
    [[846, 222], [846, 204], [884, 204], [884, 212], [908, 212], [908, 222]],
    [[1018, 222], [1018, 208], [1040, 208], [1040, 196], [1066, 196], [1066, 222]],
    [[1222, 222], [1222, 206], [1262, 206], [1262, 222]],
    [[1352, 222], [1352, 200], [1376, 200], [1376, 210], [1420, 210], [1420, 222]],
    [[1470, 222], [1470, 204], [1530, 204], [1530, 222]],
  ];
  for (const rf of roofs) d += poly(r, rf, false, 0.3);
  d += 'M1238 206v-10h10v10M1490 204q14 -16 28 0';
  // to the left, mostly lost in the fade: a block of flats and a minaret
  d += rect(r, 470, 300, 140, 430, 0.5);
  for (let y = 322; y < 700; y += 42) for (let x = 486; x < 600; x += 30) d += rect(r, x, y, 14, 20, 0.2);
  d += rect(r, 640, 130, 16, 120, 0.3) + line(r, 632, 170, 664, 170) + line(r, 632, 210, 664, 210) + 'M640 130Q648 104 656 130' + line(r, 648, 110, 648, 96);
  tone += hatch(r, 470, 300, 140, 430, 50, 6);
  return { d, tone };
}

/* ---------------- small things that make the place lived in ---------------- */
function extras() {
  const r = rng(83);
  // a pennant on the big pavilion's finial
  const pole = line(r, 1150, 66, 1150, 22, 0.3);
  const flag = 'M1151 24Q1172 20 1194 30Q1172 34 1151 42Z';
  // a kite (Uttarayan), its tail and its string down out of the picture
  const kite = 'M1012 92L1032 116L1012 146L992 116ZM992 116L1032 116M1012 92L1012 146' + 'M1012 146q-6 10 2 18q8 8 0 18q-6 8 2 16';
  const kiteFill = 'M1012 92L1032 116L1012 116L992 116Z';
  const kiteString = 'M1012 130Q1060 260 1120 330';
  // a street lamp at the corner and two potted plants by the arcade
  const lamp = line(r, 1566, 762, 1566, 612, 0.3) + line(r, 1572, 762, 1572, 612, 0.3) + rect(r, 1558, 744, 22, 18, 0.3) +
    poly(r, [[1556, 612], [1582, 612], [1588, 590], [1550, 590]], true, 0.3) + 'M1550 590L1569 576L1588 590' + line(r, 1569, 576, 1569, 566);
  const lampTone = hatch(r, 1556, 592, 26, 18, 70, 2.6);
  let plants = '';
  let plantFill = '';
  for (const [px, n] of [[1490, 16], [1630, 14]] as const) {
    plants += poly(r, [[px - 14, 740], [px + 14, 740], [px + 10, 762], [px - 10, 762]], true, 0.3);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * (0.1 + r() * 0.8);
      const x = px + Math.cos(a) * (4 + r() * 12);
      const y = 738 + Math.sin(a) * (6 + r() * 22);
      const ang = (a * 180) / Math.PI + (r() - 0.5) * 50;
      plants += leaf(r, x, y, 10 + r() * 6, ang);
      plantFill += leafShape(x, y, 13, ang);
    }
  }
  // a cyclist, local coordinates (wheels on y 0)
  const wheel = (cx: number) => `M${cx + 14} -14a14 14 0 1 1 -28 0a14 14 0 1 1 28 0M${cx} -14L${cx} -27M${cx} -14L${cx + 12} -8M${cx} -14L${cx - 12} -8M${cx} -14L${cx + 9} -24M${cx} -14L${cx - 9} -24`;
  const bike = poly(r, [[-22, -14], [-4, -14], [14, -34], [-8, -34], [-22, -14]], false, 0.2) + line(r, -4, -14, -8, -36, 0.2) + line(r, 14, -34, 22, -14, 0.2) +
    'M14 -34L12 -42L19 -43M-12 -37h8';
  const rider = 'M14 -70a5 5 0 1 1 -10 0a5 5 0 1 1 10 0M5 -73q4 -7 10 -1' + poly(r, [[-10, -40], [2, -64], [10, -62], [0, -38]], true, 0.2) +
    line(r, 6, -60, 16, -44, 0.2) + 'M-6 -40L4 -26L-2 -14';
  const riderTone = line(r, -6, -42, 3, -60, 0.2) + line(r, -3, -40, 6, -58, 0.2);
  return { pole, flag, kite, kiteFill, kiteString, lamp, lampTone, plants, plantFill, bike, rider, riderTone, wheelR: wheel(-22), wheelF: wheel(22) };
}

const SKY = skyline();
const EX = extras();
const BLD = building();
/** The low sun's outline and the haze lines across it. */
const SUN = (() => {
  const r = rng(17);
  let d = 'M926 250a66 66 0 1 1 -132 0a66 66 0 1 1 132 0';
  for (const y of [236, 254, 272, 290]) d += line(r, 760, y, 960, y + 2, 0.5);
  return d;
})();
const TREE = tree();
const ST = street();

/** Pigeons on the parapet: where each sits, and where it flies off to. */
const BIRDS = [
  { x: 1296, flip: false, fx: -360, fy: -230, bd: '0s' },
  { x: 1318, flip: true, fx: -300, fy: -280, bd: '.12s' },
  { x: 1348, flip: false, fx: -420, fy: -200, bd: '.05s' },
  { x: 1384, flip: true, fx: -260, fy: -320, bd: '.2s' },
  { x: 1412, flip: false, fx: -340, fy: -260, bd: '.28s' },
];
const SIT = 'M-8 -3Q-6 -11 2 -10Q4 -15 8 -13Q11 -12 10 -9L13 -8L9 -7Q10 -2 4 0L-6 0Q-11 -1 -8 -3ZM-8 -3L-14 -1M-2 0L-2 3M2 0L2 3';
const FLY = 'M-11 1Q-6 -7 0 0Q6 -7 11 1';

const svgProps = { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': true, focusable: false } as const;

const ZONES: Zone[] = [
  { name: 'fly', hit: (u, w) => Math.hypot(u - 1355, w - 226) < 140, ms: 7800 },
  { name: 'rustle', hit: (u, w) => u > 1340 && w < 340, ms: 2800 },
  { name: 'honk', hit: (u, w) => u > 1310 && w > 700, ms: 1900 },
];

/** Evening birds for the footer's sunset, crossing slowly. */
const FLOCK = [[0, 0], [-26, 10], [24, 12], [-50, 22], [48, 26], [-12, 30]] as const;

/**
 * The hero's place, or (`footer`) the same building at sunset under Mitra waving: a low sun and evening birds, and the
 * drawing plays when it scrolls into view rather than at load.
 */
export default function HeroInk({ variant = 'hero' }: { variant?: 'hero' | 'footer' }) {
  const root = useRef<HTMLDivElement>(null);
  const footer = variant === 'footer';
  const pre = footer ? 'ink-f-' : 'ink-';
  useInk(root, { w: W, h: H, zones: ZONES, lazy: footer, auto: { name: 'fly', at: footer ? 3200 : 4600, ms: 7800 } });

  return (
    <div className={`ink${footer ? ' ink-dusk' : ' ink-play'}`} ref={root}>
      <div className="ink-fade">
        {/* the far skyline and the kite, slowest (at dusk: the low sun and birds going home) */}
        <div className="ink-layer" style={v({ '--d': 0.15 })}>
          <svg {...svgProps}>
            {footer ? (
              <g>
                <circle className="ink-wash" cx={860} cy={250} r={66} fill="#e8b853" style={v({ '--dl': '1.4s' })} />
                <path className="ink-fadein ink-thin" d={SUN} style={v({ '--dl': '1.2s' })} />
                <g className="ink-flock">
                  {FLOCK.map(([dx, dy], i) => <path key={i} className="ink-solid thin" d={`M${1000 + dx - 9} ${120 + dy}q5 -6 9 0q4 -6 9 0`} />)}
                </g>
              </g>
            ) : null}
            <g className="ink-fadein ink-far" style={v({ '--dl': '1.2s' })}>
              <path d={SKY.d} />
              <path className="ink-hatch soft" d={SKY.tone} />
            </g>
            <path className="ink-fadein ink-thin" d={EX.kiteString} style={v({ '--dl': '2.6s' })} />
            <g className="ink-kite">
              <path className="ink-wash" d={EX.kiteFill} fill="#c8643c" style={v({ '--dl': '2.8s' })} />
              <Out d={EX.kite} w={1.1} dl="1.8s" />
            </g>
          </svg>
        </div>

        {/* sky strokes and the building */}
        <div className="ink-layer" style={v({ '--d': 0.35 })}>
          <svg {...svgProps}>
            <defs>
              <clipPath id={`${pre}open`}><path d={BLD.open} /></clipPath>
              <clipPath id={`${pre}wing`}><path d={BLD.wing} /></clipPath>
              <clipPath id={`${pre}dome`}><path d={BLD.dome} /></clipPath>
            </defs>
            <path className="ink-fadein ink-thin" d={BLD.sky} style={v({ '--dl': '2.2s' })} />
            <path d={BLD.cover} fill={PAPER} />
            <g className="ink-wash" style={v({ '--dl': '2.4s' })}>
              {BLD.awnings.map((d) => <path key={d} d={d} fill="#c8643c" transform="translate(2 2)" />)}
              {BLD.jali.map((d) => <path key={d} d={d} fill="#2d5686" opacity={0.75} transform="translate(-2 1)" />)}
            </g>
            <g className="ink-fadein" style={v({ '--dl': '1.6s' })}>
              <path className="ink-hatch" d={BLD.dark} clipPath={`url(#${pre}open)`} />
              <path className="ink-hatch soft" d={BLD.wingTone} clipPath={`url(#${pre}wing)`} />
            </g>
            <g className="ink-fadein" style={v({ '--dl': '1.9s' })}>
              <path className="ink-hatch soft" d={BLD.shade} />
            </g>
            <Out d={BLD.heavy} w={1.7} dl="0s" />
            <Out d={BLD.light} w={0.9} dl=".5s" />
            <path className="ink-fadein ink-stone" d={BLD.stone} style={v({ '--dl': '1.7s' })} />
            <Out d={EX.pole} w={1.1} dl="1.4s" />
            <g className="ink-flag">
              <path className="ink-wash" d={EX.flag} fill="#c8643c" style={v({ '--dl': '2.6s' })} />
              <Out d={EX.flag} w={1.1} dl="1.6s" />
            </g>
          </svg>
        </div>

        {/* pigeons on the parapet */}
        <div className="ink-layer" style={v({ '--d': 0.35 })}>
          <svg {...svgProps}>
            {BIRDS.map((b) => (
              <g key={b.x} transform={`translate(${b.x} 228)`} className="ink-fadein" style={v({ '--dl': '2s' })}>
                <g className="ink-bird" style={v({ '--fx': `${b.fx}px`, '--fy': `${b.fy}px`, '--bd': b.bd })}>
                  <path className="sit" d={SIT} transform={b.flip ? 'scale(-1 1)' : undefined} />
                  <g className="fly"><path className="wing" d={FLY} /></g>
                </g>
              </g>
            ))}
          </svg>
        </div>

        {/* the street and the two passers-by */}
        <div className="ink-layer" style={v({ '--d': 0.7 })}>
          <svg {...svgProps}>
            <g className="ink-fadein" style={v({ '--dl': '1.4s' })}>
              <path className="ink-thin" d={ST.ground} />
              <path className="ink-hatch soft" d={ST.cast} />
            </g>
            <g className="ink-fadein" style={v({ '--dl': '1.5s' })}>
              <path d={EX.plantFill} fill={PAPER} />
              <path className="ink-solid thin" d={EX.plants} />
              <path className="ink-solid thin" d={EX.lamp} />
              <path className="ink-hatch" d={EX.lampTone} />
            </g>
            <g transform="translate(1110 806)" className="ink-fadein" style={v({ '--dl': '2.2s' })}>
              <g className="ink-ride">
                <g className="ink-wheel spin"><path className="ink-solid thin" d={EX.wheelR} /></g>
                <g className="ink-wheel spin"><path className="ink-solid thin" d={EX.wheelF} /></g>
                <path className="ink-solid" d={EX.bike} />
                <path className="ink-solid" d={EX.rider} />
                <path className="ink-hatch" d={EX.riderTone} />
              </g>
            </g>
            {([['man', 1150, 'ink-walk-r'], ['woman', 1600, 'ink-walk-l']] as const).map(([k, x, cls]) => {
              const p = ST[k];
              return (
                <g key={k} transform={`translate(${x} 772)`} className="ink-fadein" style={v({ '--dl': '2.2s' })}>
                  <g className={`ink-walker ${cls}`}>
                    <g className="ink-bob" transform={cls === 'ink-walk-l' ? 'scale(-1 1)' : undefined}>
                      <path className="ink-solid" d={p.body} />
                      <path className="ink-hatch" d={p.tone} />
                      <path className="ink-solid ink-leg" d={p.legA} />
                      <path className="ink-solid ink-leg b" d={p.legB} />
                    </g>
                  </g>
                </g>
              );
            })}
          </svg>
        </div>

        {/* the auto-rickshaw */}
        <div className="ink-layer" style={v({ '--d': 0.95 })}>
          <svg {...svgProps}>
            <g transform="translate(1322 736) scale(.84)">
              <path className="ink-hatch soft ink-fadein" d={ST.rk.shadow} style={v({ '--dl': '2s' })} />
              <g className="ink-rick">
                <path className="ink-wash" d={ST.rk.wash} fill="#e8b853" transform="translate(-2 2)" style={v({ '--dl': '2.4s' })} />
                <g className="ink-fadein" style={v({ '--dl': '1.8s' })}>
                  <path className="ink-hatch" d={ST.rk.roof} />
                  <path className="ink-hatch" d={ST.rk.cabin} />
                  <path className="ink-hatch soft" d={ST.rk.front} />
                </g>
                <Out d={ST.rk.body} w={1.6} dl="1s" />
                <g className="ink-wheel"><Out d={ST.wheelF} w={1.3} dl="1.2s" /></g>
                <g className="ink-wheel"><Out d={ST.wheelR} w={1.3} dl="1.2s" /></g>
                <path className="ink-beep" d="M4 84q-8 10 0 20M-4 80q-12 14 0 28M-12 76q-16 18 0 36" />
              </g>
              {[0, 1, 2].map((i) => (
                <circle key={i} className="ink-puff" cx={204} cy={140} r={7 + i * 2} style={v({ '--pd': `${i * 0.25}s` })} />
              ))}
            </g>
          </svg>
        </div>

        {/* the tree, nearest */}
        <div className="ink-layer" style={v({ '--d': 1.2 })}>
          <svg {...svgProps}>
            <g className="ink-wash" style={v({ '--dl': '2.6s' })}>
              {TREE.clusters.map((c) => <ellipse key={c.cx} cx={c.cx + 6} cy={c.cy + 4} rx={c.rad * 0.9} ry={c.rad * 0.7} fill="#8f9a5a" opacity={0.35} />)}
            </g>
            <Out d={TREE.limbs} w={3} dl=".9s" />
            <path className="ink-hatch ink-fadein" d={TREE.bark} style={v({ '--dl': '1.8s' })} />
            <defs>
              {TREE.clusters.map((c, i) => <clipPath key={c.cx} id={`${pre}leaf-${i}`}><path d={c.shadeLeaves} /></clipPath>)}
            </defs>
            {TREE.clusters.map((c, i) => (
              <g key={c.cx} className="ink-cluster" style={v({ '--sd': `${c.sd}s`, transformOrigin: c.o })}>
                <path d={c.fill} fill={PAPER} />
                <path className="ink-hatch ink-fadein" d={c.tone} clipPath={`url(#${pre}leaf-${i})`} style={v({ '--dl': '2s' })} />
                <Out d={c.ink} w={0.9} dl="1.2s" />
              </g>
            ))}
            {TREE.falling.map((l) => (
              <g key={l.x} className="ink-fall" style={v({ '--fd': l.fd })}>
                <path d={l.fill} fill={PAPER} />
                <path className="ink-solid" d={l.ink} />
              </g>
            ))}
          </svg>
        </div>
      </div>

    </div>
  );
}
