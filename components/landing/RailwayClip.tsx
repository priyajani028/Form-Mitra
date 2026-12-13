'use client';
/**
 * The real-world clip in the landing page's assisted scene (components/landing/scenes/Assisted.tsx): a silent looping
 * video with its own play and pause button. RailwayClip below is the whole file.
 */
import { useEffect, useRef, useState } from 'react';
import { PauseIcon, PlayIcon } from './icons';

const MEDIA = '/landing/media';

/**
 * The assisted scene's real-world clip (public/landing/media: Railwiki's YouTube Short of a station attendant at a
 * ticket machine), served from our own origin as a silent loop, like a GIF. It plays only while it is in view; with
 * reduced motion it starts as its poster with a play button. The button pauses or plays it at any time.
 */
export default function RailwayClip({ label, play, pause }: { label: string; play: string; pause: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  /** The visitor's own choice, once they press the button: it wins over playing by itself. */
  const chosen = useRef<boolean | null>(null);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.muted = true;
    const byItself = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const on = () => setPlaying(true);
    const off = () => setPlaying(false);
    v.addEventListener('play', on);
    v.addEventListener('pause', off);
    // Without IntersectionObserver it cannot know when it is in view, so it stays a poster until the button is pressed.
    const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting && (chosen.current ?? byItself)) void v.play().catch(() => setPlaying(false));
        else if (!v.paused) v.pause();
      },
      { threshold: 0.2 },
    );
    io?.observe(v);
    return () => {
      io?.disconnect();
      v.removeEventListener('play', on);
      v.removeEventListener('pause', off);
    };
  }, []);

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) {
      chosen.current = true;
      v.muted = true;
      void v.play().catch(() => setPlaying(false));
    } else {
      chosen.current = false;
      v.pause();
    }
  };

  return (
    <div className="lp-clip" data-playing={playing || undefined}>
      {/* The clip sits well below the fold, so with preload="none" nothing is fetched until it first plays. */}
      <video ref={video} muted loop playsInline preload="none" poster={`${MEDIA}/railway-poster.webp`} aria-label={label} disablePictureInPicture width={480} height={848}>
        <source src={`${MEDIA}/railway.webm`} type="video/webm" />
        <source src={`${MEDIA}/railway.mp4`} type="video/mp4" />
      </video>
      <button type="button" className="lp-clip-btn" onClick={toggle} aria-label={playing ? pause : play}>
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>
    </div>
  );
}
