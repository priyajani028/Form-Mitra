'use client';
/**
 * A paper's picture: a photo or a drawing from public/docs, always stamped SAMPLE. Used by the paper tiles, the field's
 * "where to look" picture, a paper's panel and the card of a paper the form stopped at.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { GENERIC_PICTURE, getPicture, type Picture } from '@/lib/pictures';
import './DocPicture.css';

/** Draws the picture at its own shape. Children are placed in percent of the picture. */
export function DocPicture({ pic, style, children }: { pic: Picture; style?: CSSProperties; children?: ReactNode }) {
  const [broken, setBroken] = useState(false);
  const p = broken ? getPicture(GENERIC_PICTURE) : pic;
  const diag = Math.hypot(p.width, p.height);
  const len = diag * 0.55;
  const fs = len / 4.6;
  const turn = `rotate(${(-Math.atan2(p.height, p.width) * 180) / Math.PI} ${p.width / 2} ${p.height / 2})`;
  return (
    <div className="docpic" style={{ aspectRatio: `${p.width} / ${p.height}`, '--r': p.width / p.height, ...style } as CSSProperties}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small same-origin files; the box needs the plain image at its own shape */}
      <img src={p.src} alt="" draggable={false} onError={() => setBroken(true)} />
      <svg className="docpic-wm" viewBox={`0 0 ${p.width} ${p.height}`} aria-hidden="true">
        <g transform={turn}>
          <rect x={(p.width - len) / 2 - fs * 0.3} y={p.height / 2 - fs * 0.62} width={len + fs * 0.6} height={fs * 1.24} rx={fs * 0.14} strokeWidth={fs * 0.06} />
          <text x={p.width / 2} y={p.height / 2} fontSize={fs} textLength={len} lengthAdjust="spacingAndGlyphs" dominantBaseline="central" textAnchor="middle">SAMPLE</text>
        </g>
      </svg>
      {children}
    </div>
  );
}
