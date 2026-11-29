'use client';
/* eslint-disable @next/next/no-img-element -- pre-sized WebP frames that must stack pixel for pixel */
import { useEffect, useRef } from 'react';
import type { Mood } from '@/lib/types';
import { isSpeaking, speechLevel } from '@/lib/voice';

/**
 * "Mitra" is the Form Mitra helper: a rendered character (public/mitra/mitra.webp) that is animated as one piece, so
 * nothing can come apart. She breathes (an up-and-down move only, so the picture stays sharp) and blinks.
 *
 * Face: small frames made from the same picture are laid exactly over it (public/mitra, each placed by the
 * percentages in globals.css): closed eyes, raised brows, a half-open and a closed mouth. The picture's own mouth is
 * the open one. While her voice sounds (anywhere in the app: lib/voice's isSpeaking), her lips follow how loud it is
 * (speechLevel) and her brows lift on stressed words; she nods, and in the conversation a ring pulses.
 *
 * Moods are body language plus a small sign beside her, as the old paper-form Mitra had:
 *   listening: leans in, lips closed, brows up, sound waves · thinking: tilts back, lips closed, brows up, dots ·
 *   pointing: leans towards the content · thumbs / happy: a small lift and a green tick ·
 *   confused: rocks, brows up, a question mark · hello, idle, asking: her open smile.
 * Kept calm and official on purpose: this is a government-forms helper, so no hearts or sparkles.
 *
 * Where she appears decides the framing (globals.css, "Mitra" block): on the welcome halo she stands in front of the
 * circle with her head above it; elsewhere she is a head-and-shoulders portrait in a round frame.
 */

/** A mouth shape is held at least this long, so fast speech reads as lips moving rather than flicker. */
const HOLD_MS = 70;

function useLipSync(root: React.RefObject<HTMLDivElement>) {
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let raf = 0;
    let level = 0;
    let swapAt = 0;
    let lastBrow = 0;
    let browUntil = 0;
    const set = (k: 'mouth' | 'brow' | 'speaking', v: string | undefined) => {
      if (el.dataset[k] === v) return;
      if (v === undefined) delete el.dataset[k];
      else el.dataset[k] = v;
    };
    const frame = (now: number) => {
      if (!isSpeaking()) {
        set('speaking', undefined);
        set('mouth', undefined);
        set('brow', undefined);
        raf = 0;
        return;
      }
      set('speaking', '');
      const target = speechLevel(now);
      level += (target - level) * (target > level ? 0.65 : 0.35);
      if (now - swapAt >= HOLD_MS) {
        const mouth = level < 0.16 ? 'closed' : level < 0.5 ? 'half' : 'open';
        if (el.dataset.mouth !== mouth) {
          set('mouth', mouth);
          swapAt = now;
        }
      }
      // a brief lift of the brows on a stressed word, not more than every few seconds
      if (level > 0.8 && now - lastBrow > 2800) {
        lastBrow = now;
        browUntil = now + 600;
      }
      set('brow', now < browUntil ? 'up' : undefined);
      raf = requestAnimationFrame(frame);
    };
    const poll = window.setInterval(() => {
      if (!raf && isSpeaking()) raf = requestAnimationFrame(frame);
    }, 80);
    return () => {
      window.clearInterval(poll);
      cancelAnimationFrame(raf);
    };
  }, [root]);
}

export default function Mitra({ mood }: { mood: Mood }) {
  const root = useRef<HTMLDivElement>(null);
  useLipSync(root);
  return (
    <div ref={root} className={`mitra m-${mood}`} role="img" aria-label="Mitra">
      <div className="mi-frame">
        <div className="mi-pose">
          <div className="mi-move">
            <div className="mi-fig">
              <img src="/mitra/mitra.webp" alt="" draggable={false} />
              <img className="mi-part mi-brows-up" src="/mitra/brows-up.webp" alt="" draggable={false} />
              <img className="mi-part mi-mouth-half" src="/mitra/mouth-half.webp" alt="" draggable={false} />
              <img className="mi-part mi-mouth-closed" src="/mitra/mouth-closed.webp" alt="" draggable={false} />
              <img className="mi-part mi-blink" src="/mitra/blink.webp" alt="" draggable={false} />
            </div>
          </div>
        </div>
      </div>
      <svg className="mi-x mi-sound" viewBox="0 0 40 40" aria-hidden="true">
        <path d="M10 10 Q18 20 10 30" />
        <path d="M18 4 Q30 20 18 36" />
      </svg>
      <svg className="mi-x mi-dots" viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="8" cy="20" r="4.5" />
        <circle cx="20" cy="20" r="4.5" />
        <circle cx="32" cy="20" r="4.5" />
      </svg>
      <svg className="mi-x mi-q" viewBox="0 0 40 40" aria-hidden="true">
        <path d="M13 13 Q13 5 20 5 Q27 5 27 12 Q27 17 20 20 L20 25 M20 33 L20 33.1" />
      </svg>
      <svg className="mi-x mi-check" viewBox="0 0 40 40" aria-hidden="true">
        <circle cx="20" cy="20" r="18" />
        <path d="M11 20.5 L17.5 27 L29.5 14" />
      </svg>
    </div>
  );
}
