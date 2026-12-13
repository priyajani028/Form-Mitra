import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import manifest from '../public/docs/index.json';
import en from '../i18n/en.json';
import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import { SKILLS, paperKind } from '../lib/skills';
import { GENERIC_PICTURE, cleanBox, getPicture, hasPicture, pictureId, pictureOf, whereZoom } from '../lib/pictures';
import { altsOf, mustHave } from '../lib/papers';

const DOCS = join(__dirname, '..', 'public', 'docs');
const PICTURES = manifest as Record<string, { file: string; width: number; height: number }>;
const DICTS = { en, gu, hi } as unknown as Record<string, Record<string, string>>;

/**
 * Papers that deliberately use the generic picture until they get one of their own.
 * Add a document id here only on purpose; better, add its picture to public/docs/index.json.
 */
const GENERIC_OK = new Set<string>([]);

/** Natural size of an SVG, PNG, JPEG or WebP file, read from its header. */
function imageSize(file: string): { width: number; height: number } | null {
  const b = readFileSync(file);
  if (file.endsWith('.svg')) {
    const tag = b.toString('utf8').match(/<svg\b[^>]*>/)?.[0] ?? '';
    const w = Number(tag.match(/\swidth="([\d.]+)"/)?.[1]);
    const h = Number(tag.match(/\sheight="([\d.]+)"/)?.[1]);
    return w > 0 && h > 0 ? { width: w, height: h } : null;
  }
  if (b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
      }
      i += 2 + b.readUInt16BE(i + 2);
    }
    return null;
  }
  if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = b.toString('ascii', 12, 16);
    if (chunk === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (chunk === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L') {
      const bits = b.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  return null;
}

describe('document pictures', () => {
  it('has a generic picture for papers without their own', () => {
    expect(hasPicture(GENERIC_PICTURE)).toBe(true);
    expect(getPicture('no_such_paper').id).toBe(GENERIC_PICTURE);
    expect(getPicture('constructor').id).toBe(GENERIC_PICTURE);
    expect(pictureOf([], 'no_such_paper').id).toBe(GENERIC_PICTURE);
  });

  it('lists every picture with a file that exists, is small and has the stated size', () => {
    for (const [id, p] of Object.entries(PICTURES)) {
      expect(id, id).toMatch(/^[a-z0-9_]+$/);
      expect(p.file, id).toMatch(/^[a-z0-9_-]+\.(svg|png|jpe?g|webp)$/);
      const file = join(DOCS, p.file);
      expect(existsSync(file), `public/docs/${p.file}`).toBe(true);
      expect(statSync(file).size, `${p.file} is too big: shrink it`).toBeLessThan(p.file.endsWith('.svg') ? 80_000 : 400_000);
      const size = imageSize(file);
      expect(size, `${p.file}: cannot read its size`).not.toBeNull();
      // The highlight box is placed by this ratio, so it must match the file.
      expect(Math.abs(size!.width / size!.height - p.width / p.height), `${p.file}: width/height in index.json`).toBeLessThan(0.01);
    }
  });

  it('has no picture files missing from the manifest', () => {
    const listed = new Set(Object.values(PICTURES).map((p) => p.file));
    for (const f of readdirSync(DOCS)) if (f !== 'index.json') expect(listed.has(f), `public/docs/${f} is not in index.json`).toBe(true);
  });

  it('keeps drawings free of scripts and outside links, and marked SAMPLE', () => {
    for (const p of Object.values(PICTURES)) {
      if (!p.file.endsWith('.svg')) continue;
      const svg = readFileSync(join(DOCS, p.file), 'utf8');
      expect(svg, p.file).not.toMatch(/<script|<foreignObject|href="(https?:)?\/\/|url\((https?:)?\/\//i);
      expect(svg, p.file).toContain('viewBox=');
      // A saved drawing must never pass as a real paper: the SAMPLE mark is in the file, not only on screen.
      expect(svg, `${p.file} has no SAMPLE mark`).toMatch(/>SAMPLE</);
    }
  });
});

describe('where to look, in every skill', () => {
  it('points each field at one of its own papers, inside the picture', () => {
    for (const s of SKILLS) {
      const docs = new Set(s.documents.map((d) => d.id));
      for (const f of s.fields) {
        expect((f as unknown as Record<string, unknown>).visual, `${s.id}:${f.id} still has "visual"`).toBeUndefined();
        if (!f.where) continue;
        const at = `${s.id}:${f.id}`;
        expect(docs.has(f.where.doc), `${at}: "${f.where.doc}" is not one of the skill's documents`).toBe(true);
        expect(f.where.box, at).toHaveLength(4);
        const [x, y, w, h] = f.where.box;
        for (const v of f.where.box) expect(Number.isFinite(v), at).toBe(true);
        expect(x, at).toBeGreaterThanOrEqual(0);
        expect(y, at).toBeGreaterThanOrEqual(0);
        expect(w, at).toBeGreaterThan(0);
        expect(h, at).toBeGreaterThan(0);
        expect(x + w, at).toBeLessThanOrEqual(100);
        expect(y + h, at).toBeLessThanOrEqual(100);
        expect(cleanBox(f.where.box), `${at}: box`).toEqual(f.where.box);
      }
    }
  });

  it('knows where the value is on every paper that may be brought in its place, or the paper is a must', () => {
    for (const s of SKILLS) {
      for (const f of s.fields) {
        if (!f.where) continue;
        const at = `${s.id}:${f.id}`;
        const d = s.documents.find((x) => x.id === f.where!.doc)!;
        const offered = altsOf(d);
        const boxed = Object.keys(f.where.alts ?? {});
        // Each alternative shows this value, at a known spot; a kind that does not is not offered for this form. With no
        // alternative at all the paper is a must (needed for the form) or optional (the value is said without it).
        expect([...boxed].sort(), `${at}: a box for each alternative of ${d.id}, and nothing else`).toEqual([...offered].sort());
        const boxes = Object.values(f.where.alts ?? {}).filter((a) => a.box);
        expect(!!f.where.askAltKey, `${at}: askAltKey goes with alternatives that show the value`).toBe(boxes.length > 0);
        if (!offered.length) expect(d.required === false || mustHave(s, d), `${at}: ${d.id} is neither a must nor optional`).toBe(true);
        for (const [kind, alt] of Object.entries(f.where.alts ?? {})) {
          const where = `${at} on ${kind}`;
          expect(paperKind(kind), `${where}: not a kind in skills/papers.json`).not.toBeNull();
          expect(hasPicture(paperKind(kind)!.picture), `${where}: no picture`).toBe(true);
          // The person's own choice, not shown on that kind (docs/papers-sources.md): asked by its own question, with no box.
          if (!alt.box) {
            expect(Object.keys(alt), where).toEqual(['choice']);
            for (const [lang, dict] of Object.entries(DICTS)) expect(dict[alt.choice!], `${lang}:${alt.choice}`).toBeTypeOf('string');
            continue;
          }
          expect(alt.box, where).toHaveLength(4);
          for (const v of alt.box) expect(Number.isFinite(v), where).toBe(true);
          const [x, y, w, h] = alt.box;
          expect(x, where).toBeGreaterThanOrEqual(0);
          expect(y, where).toBeGreaterThanOrEqual(0);
          expect(w, where).toBeGreaterThan(0);
          expect(h, where).toBeGreaterThan(0);
          expect(x + w, where).toBeLessThanOrEqual(100);
          expect(y + h, where).toBeLessThanOrEqual(100);
          expect(cleanBox(alt.box), `${where}: box`).toEqual(alt.box);
        }
        if (f.where.askAltKey) {
          for (const [lang, dict] of Object.entries(DICTS)) {
            const q = dict[f.where.askAltKey];
            expect(q, `${lang}:${f.where.askAltKey}`).toBeTypeOf('string');
            expect(q, `${lang}:${f.where.askAltKey} names the paper`).toContain('{paper}');
          }
        }
      }
    }
  });

  it('has a picture for every paper, or uses the generic one on purpose', () => {
    for (const s of SKILLS) {
      for (const d of s.documents) {
        const at = `${s.id}:${d.id}`;
        if (d.picture !== undefined) expect(hasPicture(d.picture), `${at}: picture "${d.picture}" is not in public/docs/index.json`).toBe(true);
        else if (!GENERIC_OK.has(d.id)) expect(hasPicture(d.id), `${at}: add a picture to public/docs/index.json, or set "picture"`).toBe(true);
        expect(pictureId(s.documents, d.id)).toBe(d.picture ?? d.id);
      }
    }
  });

  it('zooms gently and keeps the box in view on a phone and a tablet', () => {
    const frames = [[314, 150], [314, 219], [520, 280], [700, 260]];
    for (const s of SKILLS) {
      // The paper's own box, and its box on each paper that may be brought in its place.
      const spots = s.fields.flatMap((f) =>
        f.where
          ? [
              { at: `${s.id}:${f.id}`, pic: pictureOf(s.documents, f.where.doc), box: f.where.box },
              ...Object.entries(f.where.alts ?? {}).flatMap(([kind, a]) => (a.box ? [{ at: `${s.id}:${f.id} on ${kind}`, pic: getPicture(paperKind(kind)!.picture), box: a.box }] : [])),
            ]
          : [],
      );
      for (const { at: spot, pic, box } of spots) {
        const ratio = pic.width / pic.height;
        for (const [W, H] of frames) {
          const z = whereZoom(box, ratio, W, H);
          expect(z.scale).toBeGreaterThanOrEqual(1);
          expect(z.scale).toBeLessThanOrEqual(3);
          // Where the box lands in the frame (0..1 on each side), after the picture is fitted and zoomed.
          const sw = Math.min(1, (H * ratio) / W);
          const sh = Math.min(1, W / ratio / H);
          const place = (p: number, origin: number, shift: number, size: number) => {
            const lead = (1 - size) / 2;
            const o = lead + (origin / 100) * size;
            return o + (shift / 100) * size + z.scale * (lead + (p / 100) * size - o);
          };
          const [x, y, w, h] = box;
          const at = `${spot} in ${W}x${H}`;
          expect(place(x, z.originX, z.shiftX, sw), at).toBeGreaterThanOrEqual(-1e-9);
          expect(place(x + w, z.originX, z.shiftX, sw), at).toBeLessThanOrEqual(1 + 1e-9);
          expect(place(y, z.originY, z.shiftY, sh), at).toBeGreaterThanOrEqual(-1e-9);
          expect(place(y + h, z.originY, z.shiftY, sh), at).toBeLessThanOrEqual(1 + 1e-9);
        }
      }
    }
  });
});
