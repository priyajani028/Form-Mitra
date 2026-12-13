/**
 * How loud Mitra is right now, for her lips (components/Mitra.tsx: isSpeaking, speechLevel). A clip's loudness is measured
 * from a decoded copy of it, never by routing the playing audio through Web Audio, so the meter can never silence or delay
 * speech. The browser's own voice cannot be listened to at all; for it the lips follow a syllable-like rhythm that restarts
 * at each word it reports. speak.ts tells this module what is sounding (startSounding, wordStarted, stopSounding, silence).
 */
import { Lru } from '../lru';

/** One loudness value per 20 ms of a clip. */
const FRAME_S = 0.02;
/** Clips whose loudness is kept, decoded. */
const ENVELOPE_CACHE_SIZE = 24;
const DECODE_SAMPLE_RATE = 22050;
/** Loudness is measured against this share of the clip's peak, so the mouth opens fully before the loudest moment. */
const PEAK_SHARE = 0.7;

/** A line that is sounding: a clip's audio element and loudness, or both null for the browser voice. */
export interface Sounding {
  audio: HTMLAudioElement | null;
  env: Float32Array | null;
}

let sounding: Sounding | null = null;
/** When the browser voice last started a word. */
let wordAt = 0;
const envelopes = new Lru<string, Promise<Float32Array | null>>(ENVELOPE_CACHE_SIZE);
let decoder: OfflineAudioContext | null = null;

/** The bytes of a clip: a server-voice line is a data: URL, read here directly (the page's CSP keeps fetch to its own server). */
async function bytesOf(url: string): Promise<ArrayBuffer> {
  if (!url.startsWith('data:')) return (await fetch(url)).arrayBuffer();
  const bin = atob(url.slice(url.indexOf(',') + 1));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

/** Loudness every 20 ms, 0..1 against the clip's own peak, so quiet and loud voices move the lips alike. */
export function envelopeOf(url: string): Promise<Float32Array | null> {
  let p = envelopes.get(url);
  if (!p) {
    p = (async () => {
      try {
        decoder ??= new OfflineAudioContext(1, 1, DECODE_SAMPLE_RATE);
        const buf = await decoder.decodeAudioData(await bytesOf(url));
        const ch = buf.getChannelData(0);
        const step = Math.max(1, Math.round(buf.sampleRate * FRAME_S));
        const env = new Float32Array(Math.ceil(ch.length / step));
        let peak = 1e-4;
        for (let i = 0; i < env.length; i++) {
          let s = 0;
          const end = Math.min(ch.length, (i + 1) * step);
          for (let j = i * step; j < end; j++) s += ch[j] * ch[j];
          env[i] = Math.sqrt(s / Math.max(1, end - i * step));
          peak = Math.max(peak, env[i]);
        }
        for (let i = 0; i < env.length; i++) env[i] = Math.min(1, env[i] / (peak * PEAK_SHARE));
        return env;
      } catch {
        return null;
      }
    })();
    envelopes.set(url, p);
  }
  return p;
}

/** A line starts to sound: the lips follow it from now. */
export function startSounding(line: Sounding): void {
  sounding = line;
  wordAt = performance.now();
}

/** The browser voice started a new word: its rhythm starts again. */
export function wordStarted(): void {
  wordAt = performance.now();
}

/** This line stopped sounding (paused, ended or failed). A line that took over since is left alone. */
export function stopSounding(line: Sounding): void {
  if (sounding === line) sounding = null;
}

/** Nothing is sounding: speech was stopped. */
export function silence(): void {
  sounding = null;
}

/** True while a line is actually sounding (not in the pauses between lines). */
export function isSpeaking(): boolean {
  return sounding !== null;
}

/** 0..1: how open Mitra's mouth should be right now. */
export function speechLevel(now = performance.now()): number {
  if (!sounding) return 0;
  const { audio, env } = sounding;
  if (audio && env) return env[Math.min(env.length - 1, Math.floor(audio.currentTime / FRAME_S))] ?? 0;
  // about six syllables a second, uneven like speech, each word starting from a half-open mouth
  const t = (now - wordAt) / 1000;
  return Math.max(0, 0.38 + 0.42 * Math.sin(t * 19.5) + 0.22 * Math.sin(t * 7.3 + 1));
}
