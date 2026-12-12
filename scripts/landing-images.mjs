// Turns the poster art in design/illustrations/source/poster into the web
// images in public/landing. Settings live in design/illustrations/landing-images.json.
import sharp from 'sharp';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const srcDir = path.join(root, 'design/illustrations/source/poster');
const outDir = path.join(root, 'public/landing');
const manifestPath = path.join(root, 'design/illustrations/landing-images.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const D = manifest.defaults;

const only = process.argv.slice(2);

async function loadRgb(name, crop) {
  let img = sharp(path.join(srcDir, `${name}.png`)).removeAlpha();
  const meta = await img.metadata();
  let w = meta.width, h = meta.height;
  if (crop) {
    const left = Math.round(w * crop.left), top = Math.round(h * crop.top);
    const cw = Math.round(w * crop.width), ch = Math.round(h * crop.height);
    img = img.extract({ left, top, width: cw, height: ch });
    w = cw; h = ch;
  }
  const data = await img.raw().toBuffer();
  return { data, w, h };
}

function cropFor(o) {
  if (o.x) return { left: o.x[0], top: 0, width: o.x[1] - o.x[0], height: 1 };
  if (o.crop === 'border') {
    // inset: one fraction for both sides, or [x, y] for a wide image whose border is the same in pixels on all four
    const i = o.inset ?? D.inset;
    const [ix, iy] = Array.isArray(i) ? i : [i, i];
    return { left: ix, top: iy, width: 1 - 2 * ix, height: 1 - 2 * iy };
  }
  return null;
}

// Cover the generator mark: copy the box around it from the same-size box directly
// to its left, feathered on all four sides. o.mark is the mark centre (fractions of the output image); o.watermark
// the box size, when a wide image needs a different one.
function patchWatermark({ data, w, h }, o) {
  const [cx, cy] = o.mark ?? D.mark;
  const [fw, fh] = o.watermark ?? D.watermark;
  const bw = Math.round(w * fw), bh = Math.round(h * fh), f = D.feather;
  const x0 = Math.round(cx * w - bw / 2), y0 = Math.round(cy * h - bh / 2);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const ramp = Math.min(1, (x + 0.5) / f, (bw - x - 0.5) / f, (y + 0.5) / f, (bh - y - 0.5) / f);
      const di = ((y0 + y) * w + x0 + x) * 3, si = di - bw * 3;
      for (let c = 0; c < 3; c++) data[di + c] = Math.round(data[si + c] * ramp + data[di + c] * (1 - ramp));
    }
  }
}

// Mark pixels reachable from the border through `ok` as true.
function floodBorder(w, h, ok) {
  const seen = new Uint8Array(w * h);
  const stack = [];
  const push = (i) => { if (!seen[i] && ok(i)) { seen[i] = 1; stack.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (stack.length) {
    const i = stack.pop(), x = i % w, y = (i - x) / w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (y > 0) push(i - w);
    if (y < h - 1) push(i + w);
  }
  return seen;
}

function creamAlpha({ data, w, h }, o) {
  const corner = o.bgCorners === 'top' ? [0, w - 1] : [0, w - 1, (h - 1) * w, h * w - 1];
  const bg = [0, 1, 2].map((c) => corner.reduce((s, i) => s + data[i * 3 + c], 0) / corner.length);
  const lim2 = (o.distance ?? D.cream.distance) ** 2;
  const near = (i) => {
    const dr = data[i * 3] - bg[0], dg = data[i * 3 + 1] - bg[1], db = data[i * 3 + 2] - bg[2];
    return dr * dr + dg * dg + db * db <= lim2;
  };
  const bgMask = floodBorder(w, h, near);
  // enclosed cream pockets (between an arm and a bag, say) go too when big enough
  const seen = new Uint8Array(w * h);
  for (let s0 = 0; s0 < w * h; s0++) {
    if (bgMask[s0] || seen[s0] || !near(s0)) continue;
    const region = [s0]; seen[s0] = 1;
    for (let k = 0; k < region.length; k++) {
      const i = region[k], x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < w * h && !seen[j] && !bgMask[j] && near(j)) { seen[j] = 1; region.push(j); }
      }
    }
    if (region.length >= D.cream.pocket) for (const i of region) bgMask[i] = 1;
  }
  const alpha = Uint8Array.from(bgMask, (v) => (v ? 0 : 255));
  // keep only the largest connected piece (drops a neighbour's sliver at a sheet edge)
  const label = new Int32Array(w * h);
  let best = 0, bestSize = 0, n = 0;
  for (let s0 = 0; s0 < w * h; s0++) {
    if (!alpha[s0] || label[s0]) continue;
    n++;
    const st = [s0]; label[s0] = n; let size = 0;
    while (st.length) {
      const i = st.pop(); size++;
      const x = i % w, y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (alpha[j] && !label[j]) { label[j] = n; st.push(j); }
      }
    }
    if (size > bestSize) { bestSize = size; best = n; }
  }
  return alpha.map((v, i) => (label[i] === best ? 255 : 0));
}

async function diffAlpha(o, a) {
  const crop = cropFor(o);
  const b = await loadRgb(o.diffWith, crop);
  const med = async (r) => sharp(r.data, { raw: { width: r.w, height: r.h, channels: 3 } }).median(D.diff.median).raw().toBuffer();
  const ma = await med(a), mb = await med(b);
  const { w, h } = a;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const m = Math.max(Math.abs(ma[i * 3] - mb[i * 3]), Math.abs(ma[i * 3 + 1] - mb[i * 3 + 1]), Math.abs(ma[i * 3 + 2] - mb[i * 3 + 2]));
    mask[i] = m > D.diff.threshold ? 1 : 0;
  }
  // close small gaps where the figure's colours match the empty scene
  const blurMask = async (m, thr) => {
    const b = await sharp(Buffer.from(m.map((v) => v * 255)), { raw: { width: w, height: h, channels: 1 } })
      .blur(D.diff.close).extractChannel(0).raw().toBuffer();
    return Uint8Array.from(b, (v) => (v > thr ? 1 : 0));
  };
  const grown = await blurMask(mask, 30);   // dilate
  const closed = await blurMask(grown, 225); // erode back
  for (let i = 0; i < w * h; i++) mask[i] = closed[i];
  // largest 8-connected region
  const label = new Int32Array(w * h);
  let best = 0, bestSize = 0, n = 0;
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || label[s]) continue;
    n++;
    let size = 0;
    const st = [s]; label[s] = n;
    while (st.length) {
      const i = st.pop(); size++;
      const x = i % w, y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (mask[j] && !label[j]) { label[j] = n; st.push(j); }
      }
    }
    if (size > bestSize) { bestSize = size; best = n; }
  }
  // fill holes inside the figure so same-coloured clothing stays solid
  const outside = floodBorder(w, h, (i) => label[i] !== best);
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) alpha[i] = outside[i] ? 0 : 255;
  return alpha;
}

async function feather(alpha, w, h, sigma) {
  return sharp(Buffer.from(alpha), { raw: { width: w, height: h, channels: 1 } }).blur(sigma).extractChannel(0).raw().toBuffer();
}

async function save(img, name, width, smWidth, kind) {
  const opts = kind === 'cutout' ? { quality: 82, alphaQuality: 90, effort: 6 } : { quality: 74, effort: 6 };
  const smOpts = kind === 'cutout' ? { quality: 80, alphaQuality: 90, effort: 6 } : { quality: 68, effort: 6 };
  const buf = await img.png().toBuffer();
  await sharp(buf).resize({ width, withoutEnlargement: true }).webp(opts).toFile(path.join(outDir, `${name}.webp`));
  await sharp(buf).resize({ width: smWidth, withoutEnlargement: true }).webp(smOpts).toFile(path.join(outDir, `${name}-sm.webp`));
}

async function build(o) {
  const rgb = await loadRgb(o.source, cropFor(o));
  patchWatermark(rgb, o);
  const { data, w, h } = rgb;
  const base = sharp(data, { raw: { width: w, height: h, channels: 3 } });
  if (o.kind === 'backdrop') return save(base, o.name, o.width, o.smWidth, o.kind);

  const raw = o.diffWith ? await diffAlpha(o, rgb) : creamAlpha(rgb, o);
  const soft = await feather(raw, w, h, D[o.diffWith ? 'diff' : 'cream'].alpha);
  let img = sharp(data, { raw: { width: w, height: h, channels: 3 } })
    .joinChannel(soft, { raw: { width: w, height: h, channels: 1 } });
  if (!o.diffWith) {
    // trim to content + padding (bounding box of visible alpha)
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (soft[y * w + x] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    const pad = D.cream.pad;
    const left = Math.max(0, x0 - pad), top = Math.max(0, y0 - pad);
    const right = Math.min(w - 1, x1 + pad), bottom = Math.min(h - 1, y1 + pad);
    const cw = right - left + 1, ch = bottom - top + 1;
    img = sharp(await img.png().toBuffer()).extract({ left, top, width: cw, height: ch });
    o.trim = { left: +(left / w).toFixed(5), top: +(top / h).toFixed(5), width: +(cw / w).toFixed(5), height: +(ch / h).toFixed(5) };
    if (o.sourceScreen) {
      // re-map the screen box from the source image to the trimmed output (fractions of the output)
      const [sx0, sy0, sx1, sy1] = o.sourceScreen;
      o.screen = [(sx0 * w - left) / cw, (sy0 * h - top) / ch, (sx1 * w - left) / cw, (sy1 * h - top) / ch].map((v) => +v.toFixed(4));
    }
  }
  return save(img, o.name, o.width, o.smWidth, o.kind);
}

mkdirSync(outDir, { recursive: true });
for (const o of manifest.outputs) {
  if (only.length && !only.includes(o.name)) continue;
  await build(o);
  console.log('built', o.name);
}
// trim offsets and the re-mapped screen box are written back into the manifest
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
