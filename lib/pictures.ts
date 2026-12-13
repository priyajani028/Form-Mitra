/**
 * Pictures of papers, for "show where it is" and the paper tiles.
 * public/docs/index.json maps a picture id to its file (SVG, PNG, JPEG or WebP in public/docs/)
 * and its natural size. Swapping a drawing for a photo is a change to that file only.
 * A spot on a picture is a WhereBox (lib/types.ts); cleanBox keeps one inside the picture and whereZoom zooms to it.
 */
import manifest from '../public/docs/index.json';
import type { SkillDoc, WhereBox } from './types';
export interface Picture {
  id: string;
  src: string;
  width: number;
  height: number;
}

// TEMP re-export: callers move in the cross-area pass
// (components/Widgets.tsx names the box type Box; it is WhereBox.)
export type Box = WhereBox;

type Entry = { file: string; width: number; height: number };
const PICTURES = manifest as Record<string, Entry>;
const DIR = '/docs/';

/** Shown for a paper that has no picture of its own. */
export const GENERIC_PICTURE = 'generic';

export function hasPicture(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(PICTURES, id);
}

/** The picture with this id, or the generic paper. */
export function getPicture(id: string): Picture {
  const key = hasPicture(id) ? id : GENERIC_PICTURE;
  const e = PICTURES[key];
  return { id: key, src: DIR + e.file, width: e.width, height: e.height };
}

/** The picture id of a paper: its `picture` when set, else its own id. */
export function pictureId(documents: SkillDoc[], docId: string): string {
  return documents.find((d) => d.id === docId)?.picture ?? docId;
}

export function pictureOf(documents: SkillDoc[], docId: string): Picture {
  return getPicture(pictureId(documents, docId));
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Keeps a box inside the picture, whatever a skill file says. */
export function cleanBox(box: readonly number[]): WhereBox {
  const n = (i: number) => (Number.isFinite(box[i]) ? box[i] : 0);
  const x = clamp(n(0), 0, 99);
  const y = clamp(n(1), 0, 99);
  return [x, y, clamp(n(2), 1, 100 - x), clamp(n(3), 1, 100 - y)];
}

export interface Zoom {
  scale: number;
  /** transform-origin, in percent of the picture: the centre of the box. */
  originX: number;
  originY: number;
  /** translate, in percent of the picture. */
  shiftX: number;
  shiftY: number;
}

export const NO_ZOOM: Zoom = { scale: 1, originX: 50, originY: 50, shiftX: 0, shiftY: 0 };

/**
 * A gentle zoom that brings the box to the middle of a frame of frameW x frameH, where the picture
 * (width / height = ratio) is fitted whole and centred. The picture never leaves a gap on a side it covers.
 */
export function whereZoom(box: readonly number[], ratio: number, frameW: number, frameH: number, maxScale = 3): Zoom {
  if (!(frameW > 0 && frameH > 0 && ratio > 0)) return NO_ZOOM;
  const [bx, by, bw, bh] = cleanBox(box).map((v) => v / 100);
  // The picture's share of the frame, after fitting it whole.
  const sw = Math.min(1, (frameH * ratio) / frameW);
  const sh = Math.min(1, frameW / ratio / frameH);
  const fit = Math.min(0.8 / (bw * sw), 0.6 / (bh * sh));
  const scale = clamp(fit, 1, maxScale);
  const axis = (centre: number, size: number) => {
    const lead = (1 - size) / 2;
    const at = lead + centre * size;
    // Shifts that put the picture's near or far edge on the frame's edge.
    const near = -at - scale * (lead - at);
    const far = 1 - at - scale * (lead + size - at);
    const shift = clamp(0.5 - at, Math.min(near, far), Math.max(near, far));
    return (shift / size) * 100;
  };
  const cx = bx + bw / 2;
  const cy = by + bh / 2;
  return { scale, originX: cx * 100, originY: cy * 100, shiftX: axis(cx, sw), shiftY: axis(cy, sh) };
}
