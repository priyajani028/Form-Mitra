/**
 * Passers-by, queuers and people on benches for the etched scenes: drawn in local coordinates 100 units tall, feet at
 * y 0, facing right (flip for left). Faces stay blank, as in the paintings; the people the story is about (Mitra, the
 * citizen, the clerk) are never drawn here: they stay the full-colour cut-outs.
 *
 * Each figure is a few pieces drawn back to front (far arm, legs, body, cloth, near arm, head), each a smooth outline
 * over a paper fill, so a piece in front hides the lines behind it. Shade is laid on the far side only, in short
 * slanted strokes, the way an etcher models a figure; hair and dark cloth are hatched through.
 */
import { rng, type Rand } from './draw';

export type Pose = 'man' | 'woman' | 'man-sit' | 'woman-sit';
/** One piece: its paper fill, its outline, and its shading. */
export type Piece = { fill: string; ink: string; tone: string };
export type Fig = { parts: Piece[]; paper: string; paperInk: string };
/** A point; a third value 1 makes it a corner (hem, cuff, sole) rather than a curve. */
type Pt = [number, number, number?];

const f1 = (n: number) => n.toFixed(1);

/** A smooth outline through the points (Catmull-Rom as cubic curves), a little shaky like a pen. */
function smooth(r: Rand, pts: Pt[], closed = true, shake = 0.22): string {
  const q: [number, number][] = [];
  pts.forEach(([x, y, c]) => {
    const p: [number, number] = [x + (r() - 0.5) * shake, y + (r() - 0.5) * shake];
    q.push(p);
    if (c) q.push(p);
  });
  const n = q.length;
  const at = (i: number) => (closed ? q[(i + n) % n] : q[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${f1(q[0][0])} ${f1(q[0][1])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    if (p1 === p2) continue;
    d += `C${f1(p1[0] + (p2[0] - p0[0]) / 6)} ${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)} ${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])} ${f1(p2[1])}`;
  }
  return closed ? `${d}Z` : d;
}

/** Where a level line at y crosses the outline. */
function cross(pts: Pt[], y: number): number[] {
  const xs: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
  }
  return xs.sort((a, b) => a - b);
}

/**
 * Shade inside a piece: short strokes from its far (left) edge reaching `frac` of the way across, every `gap`, each
 * slanting by `slant`; `frac` 1 hatches it right through (hair, dark cloth). Kept inside by trimming at both edges.
 */
function shade(r: Rand, pts: Pt[], frac: number, gap: number, slant = 1.6, y0 = -Infinity, y1 = Infinity): string {
  const ys = pts.map((p) => p[1]);
  const top = Math.max(Math.min(...ys), y0);
  const bot = Math.min(Math.max(...ys), y1);
  let d = '';
  for (let y = top + gap * (0.4 + r() * 0.4); y < bot - Math.abs(slant) - 0.3; y += gap * (0.85 + r() * 0.3)) {
    const a = cross(pts, y);
    const b = cross(pts, y + slant);
    if (a.length < 2 || b.length < 2) continue;
    const xa = a[0] + 0.5;
    const span = Math.min(a[a.length - 1], b[b.length - 1]) - 0.5 - xa;
    if (span <= 0.6) continue;
    const reach = Math.min(span, span * frac * (0.75 + r() * 0.5));
    d += `M${f1(xa)} ${f1(y)}L${f1(Math.max(b[0] + 0.5, xa + reach))} ${f1(y + slant)}`;
  }
  return d;
}

const ell = (cx: number, cy: number, rx: number, ry: number) =>
  `M${f1(cx - rx)} ${f1(cy)}A${f1(rx)} ${f1(ry)} 0 1 0 ${f1(cx + rx)} ${f1(cy)}A${f1(rx)} ${f1(ry)} 0 1 0 ${f1(cx - rx)} ${f1(cy)}Z`;

/** Move every point by (dx, dy). */
const at = (pts: Pt[], dx: number, dy: number): Pt[] => pts.map(([x, y, c]) => [x + dx, y + dy, c]);

export function person(seed: number, pose: Pose, opts: { paper?: boolean } = {}): Fig {
  const r = rng(seed);
  const parts: Piece[] = [];
  const sit = pose === 'man-sit' || pose === 'woman-sit';
  const woman = pose === 'woman' || pose === 'woman-sit';
  // a little of each person's own: build, dress and colouring
  const wide = 0.94 + r() * 0.14;
  const alt = r() < 0.5; // kurta rather than shirt; salwar rather than sari
  const darkLegs = r() < 0.55;
  const darkTop = r() < 0.3;
  const cap = !woman && r() < 0.22;
  const lift = sit ? -2 : 0; // a seated body sits a touch higher on the bench
  const W = (pts: Pt[]): Pt[] => pts.map(([x, y, c]) => [x * wide, y + lift, c]);

  /** Add a piece; `extra` is detail drawn in its outline (folds, seams). */
  const piece = (pts: Pt[], o: { frac?: number; gap?: number; dark?: boolean; extra?: string; open?: boolean } = {}) => {
    const out = smooth(r, pts, !o.open);
    let tone = '';
    if (o.dark) tone = shade(r, pts, 1, 1.9, 1.2) + shade(r, pts, 0.55, 3.8, -2.4);
    else if (o.frac) tone = shade(r, pts, o.frac, o.gap ?? 2.4);
    parts.push({ fill: o.open ? '' : out, ink: out + (o.extra ?? ''), tone });
  };
  const curve = (pts: Pt[]) => smooth(r, pts, false, 0.18);

  // the far arm, behind everything
  if (!sit) {
    piece(W([[-9.6, -80.5], [-12.6, -74], [-13.6, -62], [-13.3, -51], [-12, -47.8], [-10.4, -49.5], [-10.5, -60], [-10.2, -70]]), { frac: 0.7, gap: 2 });
  }

  // legs and feet
  const shoe = (x: number, y = 0) => piece([[x - 1.2, y - 2.6], [x + 4.6, y - 2.8], [x + 7.6, y - 1], [x + 7.6, y + 0.3, 1], [x - 1.6, y + 0.3, 1]], { frac: 1, gap: 1.3 });
  if (!sit) {
    if (!woman) {
      const legs: Pt[] = alt
        ? [[-10, -31, 1], [-9.2, -16], [-8.4, -3, 1], [-2.4, -3, 1], [-1.2, -26], [1.2, -26], [2.4, -3, 1], [8.4, -3, 1], [9.2, -16], [10, -31, 1]]
        : [[-10.4, -47, 1], [-9.8, -26], [-8.6, -3, 1], [-2.4, -3, 1], [-1, -36], [0, -40, 1], [1, -36], [2.4, -3, 1], [8.6, -3, 1], [9.8, -26], [10.4, -47, 1]];
      piece(W(legs), darkLegs ? { dark: true } : { frac: 0.45, gap: 2.2, extra: curve([[-5.4, -34], [-5.6, -18], [-5.4, -4]]) + curve([[5.4, -34], [5.6, -18], [5.4, -4]]) });
      shoe(-8.6 * wide);
      shoe(2.4 * wide);
    } else if (alt) {
      piece(W([[-10, -33, 1], [-9, -14], [-7.4, -3, 1], [-2.2, -3, 1], [-1, -26], [1, -26], [2.2, -3, 1], [7.4, -3, 1], [9, -14], [10, -33, 1]]), {
        frac: 0.4, gap: 2.4,
        extra: 'M-7 -6.5l4 .6M-7.2 -5l4.2 .5M2.6 -6.5l4 .6M2.6 -5l4.2 .4' + curve([[-5, -28], [-6, -16], [-5.4, -8]]) + curve([[5.5, -28], [5, -16], [5.4, -8]]),
      });
      shoe(-7.4 * wide);
      shoe(2.2 * wide);
    } else {
      shoe(1.4 * wide, -0.4);
    }
  } else {
    // seated side on, on a bench 46 high: thigh along the seat, shin down to the floor
    const thigh: Pt[] = [[-10, -49, 1], [10, -50], [24, -50.5], [26, -46], [25, -41, 1], [8, -40.5], [-9, -40, 1]];
    const shin: Pt[] = [[17, -44], [25, -44], [23.8, -3, 1], [18, -3, 1]];
    if (!woman || alt) {
      piece(W(shin), darkLegs ? { dark: true } : { frac: 0.5, gap: 2.2 });
      piece(W(thigh), darkLegs ? { dark: true } : { frac: 0.3, gap: 2.2, extra: curve([[-2, -44], [10, -45.5], [22, -45]]) });
    }
    shoe(18 * wide);
  }

  // the body and its cloth
  if (!woman) {
    const hem = alt ? (sit ? -38 : -30) : -47;
    const body: Pt[] = sit
      ? [[-4, -84.5], [-10.4, -81.5, 1], [-12.2, -75], [-11.4, -62], [-10.8, alt ? -40 : -47, 1], [alt ? 20 : 10.4, alt ? -40 : -47, 1], [10.6, -60], [12.2, -75], [10.4, -81.5, 1], [4, -84.5]]
      : [[-4, -84.5], [-10.4, -81.5, 1], [-12.4, -75], [-11.6, -62], [alt ? -12.6 : -11, alt ? -45 : -49], [alt ? -13.4 : -10.6, hem, 1], [alt ? 13.4 : 10.6, hem, 1], [alt ? 12.6 : 11, alt ? -45 : -49], [11.6, -62], [12.4, -75], [10.4, -81.5, 1], [4, -84.5]];
    const detail =
      'M-4 -84.5L0 -79L4 -84.5' + curve([[0, -79], [0.4, -66], [0.2, alt ? -58 : hem + 1]]) +
      (alt && !sit ? curve([[-12.6, -40], [-12.2, -34], [-12.9, -30.5]]) + curve([[12.6, -40], [12.2, -34], [12.9, -30.5]]) : '') +
      (!alt ? `M3 -72h4.6v4.4h-4.6Z` : '') + curve([[-6, -76], [-7.4, -64], [-6.2, -52]]);
    piece(W(body), darkTop ? { dark: true, extra: detail } : { frac: 0.36, gap: 2.4, extra: detail });
  } else if (alt) {
    // salwar kameez: the kameez to the knee, the dupatta across the chest
    const body: Pt[] = sit
      ? [[-3.4, -85], [-9.4, -81.5, 1], [-10.8, -75], [-9.8, -62], [-10.4, -42, 1], [22, -42, 1], [9.6, -55], [10.8, -75], [9.4, -81.5, 1], [3.4, -85]]
      : [[-3.4, -85], [-9.4, -81.5, 1], [-10.8, -75], [-9.8, -62], [-11.6, -45], [-13.6, -32, 1], [13.6, -32, 1], [11.6, -45], [9.8, -62], [10.8, -75], [9.4, -81.5, 1], [3.4, -85]];
    piece(W(body), darkTop ? { dark: true } : { frac: 0.34, gap: 2.4, extra: sit ? '' : curve([[-4, -60], [-6, -46], [-8, -34]]) + curve([[4, -60], [6, -46], [8, -34]]) });
    piece(W([[-9.6, -81], [-4.4, -71.5], [4.4, -71.5], [9.8, -81], [10.8, -78.4], [5, -68.6], [-5, -68.6], [-10.6, -78.4]]), {
      frac: 0.25, gap: 1.8, extra: curve([[-7, -76], [0, -70.6], [7, -76]]),
    });
  } else {
    // sari: the blouse, the skirt with its pleats and border, the pallu over the shoulder
    const blouse: Pt[] = [[-3.4, -85], [-9.4, -81.5, 1], [-10.8, -75], [-9.4, -67], [-9, -62, 1], [9, -62, 1], [9.4, -67], [10.8, -75], [9.4, -81.5, 1], [3.4, -85]];
    piece(W(blouse), { frac: 0.5, gap: 1.8 });
    const skirt: Pt[] = sit
      ? [[-9.4, -63, 1], [-11, -48], [-10.4, -40, 1], [24, -42], [27.4, -36], [28, -1, 1], [14, -1, 1], [15, -30], [10, -40], [9.4, -63, 1]]
      : [[-9.4, -63, 1], [-11, -45], [-12.6, -20], [-14, -1, 1], [14.6, -1, 1], [13, -20], [11.4, -45], [9.4, -63, 1]];
    const border = sit
      ? curve([[14.2, -5], [21, -5.2], [28, -5]]) + curve([[14.2, -3], [21, -3.2], [28, -3]])
      : curve([[-13.8, -5.4], [0, -5.8], [14.4, -5.4]]) + curve([[-13.9, -3.4], [0, -3.8], [14.5, -3.4]]);
    let pleats = '';
    if (!sit) for (let k = 0; k < 4; k++) pleats += curve([[2 + k * 1.2, -58], [2.8 + k * 2, -30], [3 + k * 2.6, -6]]);
    let motif = '';
    for (let x = sit ? 15 : -13; x < (sit ? 27.5 : 14); x += 2.4) motif += `M${f1(x)} -3.6l1.2 -1.6l1.2 1.6`;
    piece(W(skirt), { frac: 0.3, gap: 2.4, extra: border + pleats + motif });
    // the pallu: from the near shoulder down across to the far hip, and behind the far shoulder
    piece(W([[6.6, -83.6], [10, -81], [5, -71], [-1, -62], [-10, -57.5], [-11.4, -61.2], [-4, -68.8], [2.4, -76]]), {
      frac: 0.3, gap: 1.6, extra: curve([[8, -80.4], [1, -67], [-10.4, -59]]) + curve([[4.6, -79], [-2, -68], [-9.8, -61]]),
    });
    piece(W([[-9.4, -81.5], [-12.6, -76], [-14, -60], [-13, -52], [-10.6, -52.6], [-10.4, -66]]), { frac: 0.9, gap: 1.6 });
  }

  // the near arm: hanging, or holding a form up to read
  const sleeve = woman ? 'M10.4 -54.4l2.8 .4M10.2 -55.8l2.9 .4' : 'M9.8 -70.6l3.6 .6';
  if (sit) piece(W([[8.4, -81], [11.6, -74], [13.6, -62], [19.4, -52.6], [21.4, -50.4], [18.4, -48.6], [11, -58.6], [9, -72]]), { frac: 0.4, gap: 2, extra: woman ? '' : 'M10.6 -70l3.4 -.6' });
  else if (opts.paper) piece(W([[9.6, -80.6], [13, -73], [14.4, -64], [19.6, -60.2], [21, -57.6], [18.8, -56.4], [12.6, -59.8], [10.6, -70]]), { frac: 0.4, gap: 2, extra: woman ? '' : 'M10.4 -71l3.4 -.4' });
  else piece(W([[9.6, -80.6], [12.8, -74], [13.6, -62], [13.3, -51], [12, -47.6], [10.4, -49.5], [10.5, -60], [10.2, -70]]), { frac: 0.35, gap: 2.2, extra: sleeve });

  // head and hair (the face left blank), the ear, the neck
  const hx = (sit ? 1.2 : 0.4) * wide;
  const hy = (woman ? -91.6 : -92.4) + lift;
  parts.push({ fill: `M${f1(hx - 2)} ${f1(hy + 4)}h4.4v6h-4.4Z`, ink: `M${f1(hx - 2)} ${f1(hy + 5)}v5M${f1(hx + 2.4)} ${f1(hy + 5)}v5`, tone: '' });
  const head = ell(hx, hy, woman ? 5.4 : 5.8, woman ? 6.4 : 6.8);
  parts.push({ fill: head, ink: head, tone: '' });
  const hair: Pt[] = woman
    ? at([[-5.8, 1], [-6, -3.4], [-3, -6.6], [2, -6.8], [5.4, -3.6], [3.4, -4.4], [-0.4, -3.6], [-2.8, -1.6], [-3.4, 3.4]], hx, hy)
    : cap
      ? at([[-6.2, -2.4, 1], [-5.6, -6.4], [0, -8.2], [5.6, -6], [6.2, -2.4, 1]], hx, hy)
      : at([[-6, 1.4], [-6.2, -3.4], [-2.6, -7.2], [2.6, -7], [5.6, -3.8], [4.4, -4.8], [0, -4.6], [-3, -2.6], [-3.6, 2]], hx, hy);
  piece(hair, cap ? { frac: 0.3, gap: 1.6, extra: `M${f1(hx - 6)} ${f1(hy - 3.6)}h12` } : { dark: true });
  if (woman && !alt) {
    const bun = ell(hx - 7.2, hy + 0.4, 3, 2.8);
    parts.push({ fill: bun, ink: bun, tone: shade(r, at([[-3, -2.8], [3, -2.8], [3, 2.8], [-3, 2.8]], hx - 7.2, hy + 0.4), 1, 1.1, 1) });
  }

  // a form in the hand
  let paper = '';
  let paperInk = '';
  if (opts.paper) {
    const s: Pt[] = sit ? [[17, -58], [29, -60], [30, -49], [18, -47.4]] : [[16.4, -69], [26, -71], [27.6, -56], [18, -54.4]];
    const pts = W(s);
    paper = `M${pts.map(([x, y]) => `${f1(x)} ${f1(y)}`).join('L')}Z`;
    paperInk = smooth(r, pts.map(([x, y]) => [x, y, 1] as Pt), true, 0.15);
    const [a, b, , d] = pts;
    for (let k = 1; k < 5; k++) {
      const t = k / 5.4;
      paperInk += `M${f1(a[0] + (d[0] - a[0]) * t + 1.6)} ${f1(a[1] + (d[1] - a[1]) * t)}L${f1(b[0] + (d[0] - a[0]) * t - 1.6 - (k === 4 ? 3 : 0))} ${f1(b[1] + (d[1] - a[1]) * t)}`;
    }
  }
  return { parts, paper, paperInk };
}
