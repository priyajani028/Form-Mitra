import type { Health, Lang, Say } from './types';
import { Lru } from './lru';
import { MAX_TURN_MS, NO_SPEECH_MS, SILENCE_MS, VOICE_RMS } from './thresholds';
import { turnLog, type AudioVia, type HeardTiming } from './turnlog';
import { browserRate, clipRate, ttsPace } from './voices';

/**
 * Browser-side voice layer. Everything here works with NO keys:
 *  - listening: browser speech recognition (Chrome, Edge, Android Chrome)
 *  - speaking: pre-recorded files in /public/audio, then browser speech synthesis
 * When the server reports Sarvam keys are set, it upgrades to the server providers,
 * and falls back to the browser ones if a server call fails.
 */

const BCP: Record<Lang, string> = { gu: 'gu-IN', hi: 'hi-IN', en: 'en-IN' };
/** Sentences of server audio kept in memory (about 60-100 KB each). */
const TTS_CACHE_SIZE = 40;

let health: Health = { stt: false, tts: false, llm: false };
export const getHealth = (): Health => health;

export async function loadHealth(): Promise<Health> {
  try {
    const r = await fetch('/api/health', { cache: 'no-store' });
    if (r.ok) health = (await r.json()) as Health;
  } catch {
    /* offline or server down: stay on browser providers */
  }
  return health;
}

/* ------------------------------ speaking ------------------------------ */

let token = 0;
let currentAudio: HTMLAudioElement | null = null;

export function stopSpeaking(): void {
  token++;
  try {
    currentAudio?.pause();
  } catch {
    /* ignore */
  }
  currentAudio = null;
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

/** Plays one clip. `onStart` runs when sound actually starts. Resolves true when it ended or was stopped, false if it could not play. */
function playUrl(url: string, rate: number, myToken: number, onStart: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    let iv: ReturnType<typeof setInterval> | undefined;
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (iv) clearInterval(iv);
      resolve(ok);
    };
    const a = new Audio(url);
    currentAudio = a;
    a.playbackRate = rate;
    a.addEventListener('playing', onStart, { once: true });
    a.onended = () => done(true);
    a.onerror = () => done(false);
    a.play().catch(() => done(false));
    // if stopSpeaking() ran, the audio is paused and never ends; release the wait
    iv = setInterval(() => {
      if (token !== myToken) done(true);
    }, 150);
  });
}

let manifest: Promise<Record<string, string[]> | null> | undefined;
function loadManifest(): Promise<Record<string, string[]> | null> {
  manifest ??= fetch('/audio/manifest.json', { cache: 'no-store' })
    .then((r) => (r.ok ? (r.json() as Promise<Record<string, string[]>>) : null))
    .catch(() => null);
  return manifest;
}

/** The pre-recorded clip for a fixed sentence, if one exists. */
async function clipFor(say: Say, lang: Lang): Promise<string | null> {
  if (!say.fixed) return null;
  const m = await loadManifest();
  return m && m[lang]?.includes(say.key) ? `/audio/${lang}/${say.key}.mp3` : null;
}

/* Server voice audio, kept in memory so a repeated prompt plays at once. Keyed by everything that changes the sound. */
const ttsCache = new Lru<string, Promise<string | null>>(TTS_CACHE_SIZE);

async function fetchSay(text: string, lang: Lang, slow: boolean): Promise<string | null> {
  try {
    const r = await fetch('/api/say', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang, slow }),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { audio?: string; mime?: string };
    return j.audio ? `data:${j.mime ?? 'audio/wav'};base64,${j.audio}` : null;
  } catch {
    return null;
  }
}

/** Starts (or reuses) the request for one sentence. Failures are not kept, so the next try asks again. */
function serverAudio(text: string, lang: Lang, slow: boolean): { url: Promise<string | null>; cached: boolean } {
  const key = [lang, ttsPace('normal', slow), text].join('|');
  const hit = ttsCache.get(key);
  if (hit) return { url: hit, cached: true };
  const url = fetchSay(text, lang, slow);
  ttsCache.set(key, url);
  void url.then((u) => {
    if (!u && ttsCache.peek(key) === url) ttsCache.delete(key);
  });
  return { url, cached: false };
}

function pickVoice(lang: Lang): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null;
  const voices = speechSynthesis.getVoices();
  const want = BCP[lang].toLowerCase();
  const prefix = want.split('-')[0];
  return (
    voices.find((v) => v.lang.toLowerCase() === want) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(prefix)) ??
    null
  );
}

export function browserVoiceAvailable(lang: Lang): boolean {
  return pickVoice(lang) !== null;
}

function browserSay(text: string, lang: Lang, rate: number, myToken: number, onStart: () => void): Promise<void> {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === 'undefined') return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = BCP[lang];
    const v = pickVoice(lang);
    if (v) u.voice = v;
    u.rate = rate;
    u.onstart = onStart;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
    const iv = setInterval(() => {
      if (token !== myToken) {
        clearInterval(iv);
        resolve();
      }
    }, 150);
    u.addEventListener('end', () => clearInterval(iv));
    u.addEventListener('error', () => clearInterval(iv));
  });
}

/**
 * Speaks lines one after another. Returns true if it finished without being interrupted.
 * Order per line: pre-recorded clip, then the server voice, then the browser voice.
 * The server audio for every line is requested at once, so line 2 is usually ready when line 1 ends.
 * `onItem(i, say)` runs when line i starts to sound (or, if nothing could sound, when it is skipped).
 */
export async function speakAll(
  items: Say[],
  lang: Lang,
  opts: { slow?: boolean; onItem?: (i: number, s: Say) => void } = {},
): Promise<boolean> {
  stopSpeaking();
  const myToken = token;
  const slow = !!opts.slow;
  // A clip can only be stretched; when the server voice is on, a slow reply is made slow there instead.
  const clips = !(slow && health.tts);
  // The turn this reply answers, for the first-sound timing (none for the greeting or a re-prompt).
  const turn = turnLog.current();
  const plan = items.map((it) => {
    // A line may carry its own language (for example a name read in English inside a Gujarati session).
    const l = it.lang ?? lang;
    const clip = clips ? clipFor(it, l) : Promise.resolve(null);
    const audio = clip.then((c) => (c || !health.tts || !it.text ? null : serverAudio(it.text, l, slow)));
    return { it, l, clip, audio };
  });
  try {
    for (let i = 0; i < plan.length; i++) {
      if (token !== myToken) return false;
      const { it, l, clip, audio } = plan[i];
      let started = false;
      const start = (via?: AudioVia) => {
        if (started || token !== myToken) return;
        started = true;
        if (via) turnLog.markAudio(turn, via);
        opts.onItem?.(i, it);
      };
      const c = await clip;
      let done = !!c && token === myToken && (await playUrl(c, clipRate('normal', slow), myToken, () => start('clip')));
      if (!done && token === myToken) {
        const a = await audio;
        const url = await a?.url;
        if (url && token === myToken) done = await playUrl(url, 1, myToken, () => start(a?.cached ? 'cache' : 'server'));
      }
      if (!done && token === myToken) await browserSay(it.text, l, browserRate('normal', slow), myToken, () => start('browser'));
      if (!started && token === myToken) start();
    }
    return token === myToken;
  } finally {
    turnLog.settle(turn);
  }
}

/* ------------------------------ listening ------------------------------ */

export interface ListenResult {
  text: string;
  error?: 'denied' | 'unsupported' | 'none';
  /**
   * How sure the recogniser is, 0 to 1, when it says. Browser recognition gives one for final results
   * (0 means "not given" there). Sarvam's REST speech to text returns none (only a language probability,
   * and only when the language is not sent), so server turns leave it undefined.
   */
  confidence?: number;
  /** Stage marks for the turn log (timings only). Set when there is text. */
  timing?: HeardTiming;
}

/** One confidence for the turn: the lowest known value, ignoring 0, missing or out-of-range ones. */
export function combineConfidence(values: readonly (number | undefined)[]): number | undefined {
  const known = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1);
  return known.length ? Math.min(...known) : undefined;
}

let stopListenFn: (() => void) | null = null;
export function stopListening(): void {
  stopListenFn?.();
}

interface SRResult {
  isFinal: boolean;
  0: { transcript: string; confidence?: number };
}
interface SREvent {
  resultIndex: number;
  results: ArrayLike<SRResult>;
}
interface SRInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((e: SREvent) => void) | null;
  onspeechend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

function listenBrowser(lang: Lang, onPartial?: (t: string) => void): Promise<ListenResult> {
  const w = window as unknown as { SpeechRecognition?: new () => SRInstance; webkitSpeechRecognition?: new () => SRInstance };
  const SR = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!SR) return Promise.resolve({ text: '', error: 'unsupported' });
  return new Promise((resolve) => {
    const rec = new SR();
    rec.lang = BCP[lang];
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.continuous = false;
    let final = '';
    let last = '';
    let denied = false;
    const confidences: (number | undefined)[] = [];
    // The recogniser's own end of speech, after its own silence wait (which cannot be measured here).
    let speechEndAt: number | undefined;
    let lastResultAt: number | undefined;
    rec.onspeechend = () => {
      speechEndAt ??= performance.now();
    };
    rec.onresult = (e) => {
      lastResultAt = performance.now();
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          final += r[0].transcript;
          confidences.push(r[0].confidence);
        } else interim += r[0].transcript;
      }
      last = final || interim;
      onPartial?.(last);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') denied = true;
    };
    rec.onend = () => {
      clearTimeout(maxTurn);
      clearTimeout(noSpeech);
      stopListenFn = null;
      if (denied) return resolve({ text: '', error: 'denied' });
      const text = (final || last).trim();
      const now = performance.now();
      resolve({
        text,
        // Only final results carry a confidence; text from an interim result has none.
        confidence: final ? combineConfidence(confidences) : undefined,
        timing: text ? { eos: speechEndAt ?? lastResultAt ?? now, stt: now, via: 'browser' } : undefined,
      });
    };
    stopListenFn = () => {
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    };
    // Chrome ends the turn at its own end of speech (see SILENCE_MS); these only bound it, as on the server path.
    const stop = () => stopListenFn?.();
    const maxTurn = setTimeout(stop, MAX_TURN_MS);
    const noSpeech = setTimeout(() => {
      if (!last) stop();
    }, NO_SPEECH_MS);
    try {
      rec.start();
    } catch {
      clearTimeout(maxTurn);
      clearTimeout(noSpeech);
      resolve({ text: '', error: 'none' });
    }
  });
}

async function listenServer(lang: Lang, silenceMs: number): Promise<ListenResult | null> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return null;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    return { text: '', error: 'denied' };
  }
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/mp4';
  const rec = new MediaRecorder(stream, { mimeType: mime });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => chunks.push(e.data);

  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = 1024;
  src.connect(an);
  const buf = new Float32Array(an.fftSize);

  return new Promise((resolve) => {
    let started = false;
    const t0 = performance.now();
    let lastVoice = t0;
    let ended = false;
    let eosAt = 0;
    const finish = () => {
      if (ended) return;
      ended = true;
      eosAt = performance.now();
      stopListenFn = null;
      try {
        if (rec.state !== 'inactive') rec.stop();
      } catch {
        /* ignore */
      }
    };
    stopListenFn = finish;
    const tick = () => {
      if (ended) return;
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const now = performance.now();
      if (rms > VOICE_RMS) {
        started = true;
        lastVoice = now;
      }
      if ((started && now - lastVoice > silenceMs) || now - t0 > MAX_TURN_MS || (!started && now - t0 > NO_SPEECH_MS)) finish();
      else requestAnimationFrame(tick);
    };
    rec.onstop = async () => {
      stream.getTracks().forEach((tr) => tr.stop());
      void ctx.close();
      if (!started || !chunks.length) return resolve({ text: '' });
      try {
        const fd = new FormData();
        fd.append('file', new Blob(chunks, { type: mime }), mime.includes('webm') ? 'turn.webm' : 'turn.m4a');
        fd.append('lang', lang);
        const r = await fetch('/api/stt', { method: 'POST', body: fd });
        // The clip was fine but held no words: that is an empty turn, not a broken service.
        if (r.status === 422 && ((await r.json().catch(() => ({}))) as { error?: string }).error === 'no_speech') return resolve({ text: '' });
        if (!r.ok) return resolve(null as unknown as ListenResult);
        const j = (await r.json()) as { text?: string };
        // Sarvam's REST response has no confidence field, so none is passed on.
        const text = (j.text ?? '').trim();
        resolve({ text, timing: text ? { speechEnd: lastVoice, eos: eosAt, stt: performance.now(), via: 'server' } : undefined });
      } catch {
        resolve(null as unknown as ListenResult);
      }
    };
    rec.start();
    requestAnimationFrame(tick);
  });
}

/** Listens for one turn. `silenceMs` (see silenceMsFor in lib/thresholds.ts) applies where the app detects silence itself. */
export async function listen(
  lang: Lang,
  opts: { silenceMs?: number; onPartial?: (t: string) => void } = {},
): Promise<ListenResult> {
  if (health.stt) {
    const r = await listenServer(lang, opts.silenceMs ?? SILENCE_MS.default);
    if (r) return r;
  }
  return listenBrowser(lang, opts.onPartial);
}
