import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * The desk's chime for new forms: a switch kept on this device, and a short two-note sound made in the browser (no file
 * to load). Browsers let sound start only after a tap or key press, so while the switch is on, every tap or key press
 * makes the audio context if there is none and wakes it. Turning the switch on makes it too, and plays the chime once.
 */
const SOUND_KEY = 'formmitra.deskSound';

/** The chime: two notes (Hz) this far apart, each rising from silence to a quiet peak and fading out (seconds). */
const NOTES_HZ = [660, 880];
const NOTE_GAP_S = 0.16;
const SILENT_GAIN = 0.0001;
const PEAK_GAIN = 0.12;
const RISE_S = 0.02;
const FADE_S = 0.35;
const STOP_S = 0.4;

function chime(ctx: AudioContext | null): void {
  if (!ctx) return;
  void ctx.resume().catch(() => {});
  const now = ctx.currentTime;
  NOTES_HZ.forEach((hz, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = hz;
    const at = now + i * NOTE_GAP_S;
    gain.gain.setValueAtTime(SILENT_GAIN, at);
    gain.gain.exponentialRampToValueAtTime(PEAK_GAIN, at + RISE_S);
    gain.gain.exponentialRampToValueAtTime(SILENT_GAIN, at + FADE_S);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + STOP_S);
  });
}

/** A new audio context, or null where the browser has none. */
function newAudioContext(): AudioContext | null {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctx ? new Ctx() : null;
}

/** The switch (`on`, `toggle`) and `chimeIfOn` for when forms arrive; `chimeIfOn` never changes, so a poll can hold it. */
export function useDeskSound(): { on: boolean; toggle: () => void; chimeIfOn: () => void } {
  const [on, setOn] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const onRef = useRef(false);
  onRef.current = on;

  useEffect(() => {
    try {
      setOn(window.localStorage.getItem(SOUND_KEY) === '1');
    } catch {
      /* no storage: sound stays off */
    }
  }, []);

  useEffect(() => {
    if (!on) return;
    const wake = () => {
      if (!audio.current) audio.current = newAudioContext();
      void audio.current?.resume().catch(() => {});
    };
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
    return () => {
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [on]);

  const toggle = () => {
    const next = !on;
    setOn(next);
    try {
      window.localStorage.setItem(SOUND_KEY, next ? '1' : '0');
    } catch {
      /* not kept */
    }
    if (next) {
      audio.current = audio.current ?? newAudioContext();
      chime(audio.current);
    }
  };

  const chimeIfOn = useCallback(() => {
    if (onRef.current) chime(audio.current);
  }, []);

  return { on, toggle, chimeIfOn };
}
