/**
 * Pen-and-ink helpers for the landing's etched scenes. Every stroke is generated, not traced: a seeded random gives
 * each line a slight bow and overshoot, as a pen would, and the same seed gives the same drawing on server and client
 * (so hydration matches). Coordinates are SVG user units; output is rounded to one decimal to keep the markup small.
 */

export type Rand = () => number;

/** A small deterministic random (Park-Miller), 0 ≤ r < 1. */
export function rng(seed: number): Rand {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

const f = (n: number) => Math.round(n * 10) / 10;

/** One hand-drawn line: bowed a little, overshooting its ends by up to a couple of units. */
export function line(r: Rand, x1: number, y1: number, x2: number, y2: number, wobble = 1): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const o1 = (r() - 0.35) * 2 * wobble;
  const o2 = (r() - 0.35) * 2 * wobble;
  const sx = x1 - ux * o1;
  const sy = y1 - uy * o1;
  const ex = x2 + ux * o2;
  const ey = y2 + uy * o2;
  const bow = (r() - 0.5) * Math.min(len * 0.025, 3.2) * wobble;
  const mx = (sx + ex) / 2 - uy * bow;
  const my = (sy + ey) / 2 + ux * bow;
  return `M${f(sx)} ${f(sy)}Q${f(mx)} ${f(my)} ${f(ex)} ${f(ey)}`;
}

/** A polyline drawn as separate hand lines (each segment its own stroke, as when the pen lifts). */
export function poly(r: Rand, pts: [number, number][], closed = false, wobble = 1): string {
  let d = '';
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    d += line(r, a[0], a[1], b[0], b[1], wobble);
  }
  return d;
}

/** A rectangle outline. */
export function rect(r: Rand, x: number, y: number, w: number, h: number, wobble = 1): string {
  return poly(r, [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true, wobble);
}

/** A round arch opening: jambs from the base up to the spring line, then a half circle (slightly uneven). */
export function arch(r: Rand, x: number, base: number, w: number, spring: number): string {
  const rw = w / 2;
  const j = (r() - 0.5) * 1.2;
  return `${line(r, x, base, x, spring)}M${f(x)} ${f(spring)}A${f(rw + j)} ${f(rw - j)} 0 0 1 ${f(x + w)} ${f(spring)}${line(r, x + w, spring, x + w, base)}`;
}

/** The closed shape of an arch opening, for hatched shading clipped inside it. */
export function archShape(x: number, base: number, w: number, spring: number): string {
  return `M${f(x)} ${f(base)}L${f(x)} ${f(spring)}A${f(w / 2)} ${f(w / 2)} 0 0 1 ${f(x + w)} ${f(spring)}L${f(x + w)} ${f(base)}Z`;
}

/**
 * Hatching: parallel hand lines at an angle (degrees), spaced `gap`, filling the box [x, y, w, h]. Clip the result to
 * a shape with a clipPath, or keep it as a free block of shade.
 */
export function hatch(r: Rand, x: number, y: number, w: number, h: number, angle: number, gap: number, jitter = 0.35): string {
  const a = (angle * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  // normal to the strokes
  const nx = -uy;
  const ny = ux;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const reach = Math.hypot(w, h) / 2;
  let d = '';
  for (let t = -reach; t <= reach; t += gap * (1 + (r() - 0.5) * jitter)) {
    // a long stroke through (cx + n·t), cut to the box
    const px = cx + nx * t;
    const py = cy + ny * t;
    const seg = clipLine(px - ux * reach, py - uy * reach, px + ux * reach, py + uy * reach, x, y, x + w, y + h);
    if (!seg) continue;
    // pens skip: shorten each stroke a little at random
    const s0 = r() * 0.08;
    const s1 = 1 - r() * 0.08;
    const [x1, y1, x2, y2] = seg;
    d += line(r, x1 + (x2 - x1) * s0, y1 + (y2 - y1) * s0, x1 + (x2 - x1) * s1, y1 + (y2 - y1) * s1, 0.5);
  }
  return d;
}

/** Liang-Barsky: the part of a segment inside a box, or null. */
function clipLine(x1: number, y1: number, x2: number, y2: number, xmin: number, ymin: number, xmax: number, ymax: number): [number, number, number, number] | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - xmin, xmax - x1, y1 - ymin, ymax - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null;
      continue;
    }
    const t = q[i] / p[i];
    if (p[i] < 0) { if (t > t1) return null; if (t > t0) t0 = t; }
    else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [x1 + dx * t0, y1 + dy * t0, x1 + dx * t1, y1 + dy * t1];
}

/** An almond leaf at (x, y), pointing at `angle` degrees, with its midrib. */
export function leaf(r: Rand, x: number, y: number, len: number, angle: number): string {
  const a = (angle * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const w = len * (0.3 + r() * 0.12);
  const tx = x + ux * len;
  const ty = y + uy * len;
  const m1x = x + ux * len * 0.5 - uy * w;
  const m1y = y + uy * len * 0.5 + ux * w;
  const m2x = x + ux * len * 0.5 + uy * w;
  const m2y = y + uy * len * 0.5 - ux * w;
  return `M${f(x)} ${f(y)}Q${f(m1x)} ${f(m1y)} ${f(tx)} ${f(ty)}Q${f(m2x)} ${f(m2y)} ${f(x)} ${f(y)}M${f(x + ux * 2)} ${f(y + uy * 2)}L${f(x + ux * len * 0.78)} ${f(y + uy * len * 0.78)}`;
}

/** The filled outline of the same leaf (no midrib), for hatched shading. */
export function leafShape(x: number, y: number, len: number, angle: number, width = 0.36): string {
  const a = (angle * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const w = len * width;
  return `M${f(x)} ${f(y)}Q${f(x + ux * len * 0.5 - uy * w)} ${f(y + uy * len * 0.5 + ux * w)} ${f(x + ux * len)} ${f(y + uy * len)}Q${f(x + ux * len * 0.5 + uy * w)} ${f(y + uy * len * 0.5 - ux * w)} ${f(x)} ${f(y)}Z`;
}

/** Hatching clipped to a convex polygon (a figure's shirt, a wall face): strokes at `angle`, spaced `gap`. */
export function fillPoly(r: Rand, pts: [number, number][], angle: number, gap: number, wobble = 0.35): string {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0;
  const h = Math.max(...ys) - y0;
  const a = (angle * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  const nx = -uy;
  const ny = ux;
  const cx = x0 + w / 2;
  const cy = y0 + h / 2;
  const reach = Math.hypot(w, h) / 2 + 1;
  let d = '';
  for (let t = -reach; t <= reach; t += gap * (1 + (r() - 0.5) * wobble)) {
    const px = cx + nx * t;
    const py = cy + ny * t;
    const seg = clipConvex(px - ux * reach, py - uy * reach, px + ux * reach, py + uy * reach, pts);
    if (!seg) continue;
    const [x1, y1, x2, y2] = seg;
    if (Math.hypot(x2 - x1, y2 - y1) < gap * 0.6) continue;
    const s0 = r() * 0.06;
    const s1 = 1 - r() * 0.06;
    d += `M${f(x1 + (x2 - x1) * s0)} ${f(y1 + (y2 - y1) * s0)}L${f(x1 + (x2 - x1) * s1)} ${f(y1 + (y2 - y1) * s1)}`;
  }
  return d;
}

/** Cyrus-Beck: the part of a segment inside a convex polygon (either winding), or null. */
function clipConvex(x1: number, y1: number, x2: number, y2: number, pts: [number, number][]): [number, number, number, number] | null {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  const sgn = area > 0 ? 1 : -1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    // inward normal
    const nx = -(q[1] - p[1]) * sgn;
    const ny = (q[0] - p[0]) * sgn;
    const num = nx * (x1 - p[0]) + ny * (y1 - p[1]);
    const den = nx * dx + ny * dy;
    if (den === 0) {
      if (num < 0) return null;
      continue;
    }
    const t = -num / den;
    if (den > 0) { if (t > t0) t0 = t; } else if (t < t1) t1 = t;
    if (t0 > t1) return null;
  }
  return [x1 + dx * t0, y1 + dy * t0, x1 + dx * t1, y1 + dy * t1];
}

/** A closed shape from points (for paper fills and clip paths). */
export function shape(pts: [number, number][]): string {
  return `M${pts.map((p) => `${f(p[0])} ${f(p[1])}`).join('L')}Z`;
}

/** A circle as a path. */
export function circ(cx: number, cy: number, rad: number): string {
  return `M${f(cx + rad)} ${f(cy)}a${f(rad)} ${f(rad)} 0 1 1 ${f(-2 * rad)} 0a${f(rad)} ${f(rad)} 0 1 1 ${f(2 * rad)} 0`;
}

/** An ellipse as a path. */
export function ell(cx: number, cy: number, rx: number, ry: number): string {
  return `M${f(cx + rx)} ${f(cy)}a${f(rx)} ${f(ry)} 0 1 1 ${f(-2 * rx)} 0a${f(rx)} ${f(ry)} 0 1 1 ${f(2 * rx)} 0`;
}
