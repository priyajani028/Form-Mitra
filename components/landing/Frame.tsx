import type { CSSProperties, ReactNode } from 'react';
import { srcSet } from './art';

/**
 * One pre-processed image from public/landing/, with its phone size; decorative (the scene frame carries the alt).
 * `layer` names it for the moving story (components/landing/story.ts).
 */
export function ArtImg({ name, sizes, eager, className, style, layer }: {
  name: string; sizes: string; eager?: boolean; className?: string; style?: CSSProperties; layer?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- art is already sized and encoded by scripts/landing-images.mjs; next/image would need a server image pipeline
    <img className={className} style={style} data-layer={layer} src={`/landing/${name}.webp`} srcSet={srcSet(name)} sizes={sizes} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async"
      // the first screen's art is the page's largest paint: fetch it ahead of the fonts (lowercase: React 18 has no fetchPriority prop)
      {...(eager ? { fetchpriority: 'high' } : {})} />
  );
}

/**
 * A scene's art frame: the backdrop and its picture layers form one image with one short alt; `children` are the
 * layers that carry real text (screens, captions), laid over the same frame so they line up with the art.
 * `.lp-view` crops the frame per screen size (see app/landing.css); the boxes stay in frame percent.
 * `backdrop` replaces the picture with a drawing built in code (the hero's pen-and-ink scene, components/landing/ink).
 */
export function Frame({ bg, backdrop, label, sizes, eager, className, layers, children }: {
  bg: string; backdrop?: ReactNode; label?: string; sizes: string; eager?: boolean; className?: string; layers?: ReactNode; children?: ReactNode;
}) {
  return (
    <div className={`lp-view${className ? ` ${className}` : ''}`}>
      <div className="lp-frame">
        <div className="lp-pic" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
          {backdrop ?? <ArtImg name={bg} sizes={sizes} eager={eager} className="lp-bg" />}
          {layers}
        </div>
        {children}
      </div>
    </div>
  );
}
