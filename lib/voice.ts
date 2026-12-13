import type { Health, Lang, Say } from './types';
import { Lru } from './lru';
import { MAX_TURN_MS, NO_SPEECH_MS, SILENCE_MS, VOICE_RMS } from './thresholds';
import { turnLog, type AudioVia, type HeardTiming } from './turnlog';
import { browserRate, clipRate, rankBrowserVoices, sanitizePrefs, ttsPace, type Pace, type VoicePrefs } from './voiceCatalog';
import { markService } from './status';
import { breakers } from './breaker';

/**
 * Browser-side voice layer. Everything here works with NO keys:
 *  - listening: browser speech recognition (Chrome, Edge, Android Chrome)
 *  - speaking: pre-recorded files in /public/audio, then browser speech synthesis
 * When the server reports Sarvam keys are set, it upgrades to the server providers,
 * and falls back to the browser ones if a server call fails.
 */

const BCP: Record<Lang, string> = { gu: 'gu-IN', hi: 'hi-IN', en: 'en-IN' };
/** Sentences of server audio kept in memory (about 60-100 KB each): lines with the applicant's words in them, and fixed lines. */
const TTS_CACHE_SIZE = 40;
const TTS_FIXED_CACHE_SIZE = 60;
/** Server voice requests in flight at once: enough to stay ahead of playback without bursting the vendor's rate limit. */
const TTS_PARALLEL = 3;
/**
 * How long the browser waits for one line of server voice before it says that line in the browser voice: longer for a longer
 * line (a 45-word answer or a review row takes the vendor longer to make), never more than SAY_TIMEOUT_MAX_MS. A prefetch,
 * which nobody is waiting for yet, gets the most.
 */
export const SAY_TIMEOUT_MAX_MS = 8_000;
export const sayTimeoutMs = (text: string, prefetch = false): number => (prefetch ? SAY_TIMEOUT_MAX_MS : Math.min(SAY_TIMEOUT_MAX_MS, 2_500 + 15 * text.length));
/** How long the browser waits for the server's transcript before it listens with the browser's recogniser instead. */
export const STT_TIMEOUT_MS = 6_000;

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

/* ---------------------------- voice choice ---------------------------- */

/** Saved per device (localStorage), not per session: it is a preference, not personal data. */
const PREFS_KEY = 'formmitra.voice';
let prefs: VoicePrefs | null = null;

export function getVoicePrefs(): VoicePrefs {
  if (prefs) return prefs;
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null');
  } catch {
    /* storage blocked or unreadable: defaults */
  }
  prefs = sanitizePrefs(raw);
  return prefs;
}

export function setVoicePrefs(next: VoicePrefs): VoicePrefs {
  prefs = sanitizePrefs(next);
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* storage blocked: the choice lasts until the page closes */
  }
  return prefs;
}

/* ------------------------------ speaking ------------------------------ */

let token = 0;
let currentAudio: HTMLAudioElement | null = null;

export function stopSpeaking(): void {
  token++;
  // The interrupted reply's remaining lines are not needed: free their request slots for the next reply.
  cancelPendingSpeech();
  try {
    currentAudio?.pause();
  } catch {
    /* ignore */
  }
  currentAudio = null;
  sounding = null;
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

/* ---- how loud Mitra is right now, for her lips (components/Mitra.tsx) ----
   A clip's loudness is measured from a decoded copy of it, never by routing the playing audio through Web Audio,
   so the meter can never silence or delay speech. The browser's own voice cannot be listened to at all; for it
   the lips follow a syllable-like rhythm that restarts at each word it reports. */
const FRAME_S = 0.02;
let sounding: { audio: HTMLAudioElement | null; env: Float32Array | null } | null = null;
let wordAt = 0;
const envelopes = new Lru<string, Promise<Float32Array | null>>(24);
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
function envelopeOf(url: string): Promise<Float32Array | null> {
  let p = envelopes.get(url);
  if (!p) {
    p = (async () => {
      try {
        decoder ??= new OfflineAudioContext(1, 1, 22050);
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
        for (let i = 0; i < env.length; i++) env[i] = Math.min(1, env[i] / (peak * 0.7));
        return env;
      } catch {
        return null;
      }
    })();
    envelopes.set(url, p);
  }
  return p;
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

/** Plays one clip. `onStart` runs when sound actually starts. Resolves true when it ended or was stopped, false if it could not play. */
function playUrl(url: string, rate: number, myToken: number, onStart: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    let iv: ReturnType<typeof setInterval> | undefined;
    let settled = false;
    const a = new Audio(url);
    const me: { audio: HTMLAudioElement; env: Float32Array | null } = { audio: a, env: null };
    void envelopeOf(url).then((env) => {
      me.env = env;
    });
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (iv) clearInterval(iv);
      if (sounding === me) sounding = null;
      resolve(ok);
    };
    currentAudio = a;
    a.playbackRate = rate;
    a.addEventListener('playing', () => {
      sounding = me;
      wordAt = performance.now();
    });
    a.addEventListener('pause', () => {
      if (sounding === me) sounding = null;
    });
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

/*
 * Server voice audio, kept in memory so a repeated prompt plays at once. Keyed by everything that changes the sound.
 * Fixed lines (Say.fixed: no value of the applicant's in them) are kept across applicants; every other line (read-backs,
 * names, numbers, the model's words) is forgotten when a new applicant starts.
 */
const ttsCache = new Lru<string, Promise<string | null>>(TTS_CACHE_SIZE);
const ttsFixedCache = new Lru<string, Promise<string | null>>(TTS_FIXED_CACHE_SIZE);

/** One request for one line of server voice, from when it is asked for until it settles. */
interface TtsJob {
  url: Promise<string | null>;
  /** A prefetch: it waits behind the lines of the reply being spoken, and a newer prefetch drops it while it is still queued. */
  low: boolean;
  /** Belongs to the reply being spoken: stopSpeaking() drops it, queued or in flight. */
  reply: boolean;
  run: () => void;
  /** Resolves the line with null at once: removed from the queue, or aborted in flight. */
  cancel: () => void;
}
/** Requests not settled yet, by cache key. */
const ttsJobs = new Map<string, TtsJob>();
const ttsQueue: TtsJob[] = [];
let ttsActive = 0;

/**
 * Starts queued requests while a slot is free, first come first served, reply lines before prefetches. A prefetch never
 * takes the last slot, so the next reply's first line can always start at once.
 */
function pump(): void {
  for (;;) {
    const job = ttsQueue.find((j) => !j.low) ?? ttsQueue[0];
    if (!job || ttsActive >= (job.low ? TTS_PARALLEL - 1 : TTS_PARALLEL)) return;
    ttsQueue.splice(ttsQueue.indexOf(job), 1);
    ttsActive++;
    job.run();
  }
}

function ttsJob(key: string, cache: Lru<string, Promise<string | null>>, fetcher: (signal: AbortSignal, prefetch: boolean) => Promise<string | null>, prefetch: boolean): TtsJob {
  let resolveUrl: (u: string | null) => void = () => {};
  const url = new Promise<string | null>((r) => (resolveUrl = r));
  const ctl = new AbortController();
  let started = false;
  let settled = false;
  const settle = (u: string | null) => {
    if (settled) return;
    settled = true;
    if (ttsJobs.get(key) === job) ttsJobs.delete(key);
    // Failures are not kept, so the next try asks again. This runs at once on a cancel, because the next reply usually asks
    // for the same lines in the same tick and must send fresh requests rather than reuse a cancelled one.
    if (!u && cache.peek(key) === url) cache.delete(key);
    resolveUrl(u);
  };
  const job: TtsJob = {
    url,
    low: prefetch,
    reply: !prefetch,
    run: () => {
      started = true;
      // Still a prefetch when it starts (not taken over by a reply): it may take the longest wait.
      fetcher(ctl.signal, job.low)
        .then(settle, () => settle(null))
        .finally(() => {
          ttsActive--;
          pump();
        });
    },
    cancel: () => {
      if (started) ctl.abort();
      else if (ttsQueue.includes(job)) ttsQueue.splice(ttsQueue.indexOf(job), 1);
      settle(null);
    },
  };
  return job;
}

/**
 * Forgets the server voice audio of lines that may hold the applicant's words (read-backs carry names and numbers), and
 * drops every request still outstanding. Fixed lines stay: they hold nothing personal and are the same for the next person.
 * Runs when a new applicant starts (Start again, the idle wipe, or a fresh load of the page).
 */
export function clearSpeechCache(): void {
  for (const job of Array.from(ttsJobs.values())) job.cancel();
  ttsCache.clear();
}

/** Drops the interrupted reply's requests, queued or in flight, so the next reply is not stuck behind them. Prefetches carry on. */
function cancelPendingSpeech(): void {
  for (const job of Array.from(ttsJobs.values())) if (job.reply) job.cancel();
}

async function fetchSay(text: string, lang: Lang, slow: boolean, voice: string | undefined, pace: Pace, signal: AbortSignal, prefetch = false): Promise<string | null> {
  // Waited in the queue while the voice service came to be skipped (lib/breaker.ts): the browser voice says it.
  if (!breakers.tts.allow()) return null;
  // A line that takes too long is said in the browser voice instead: a stalled request must not hold up the reply.
  const ctl = new AbortController();
  let late = false;
  let status = 0;
  const timer = setTimeout(() => ((late = true), ctl.abort()), sayTimeoutMs(text, prefetch));
  const stop = () => ctl.abort();
  signal.addEventListener('abort', stop);
  try {
    const r = await fetch('/api/say', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang, slow, pace, ...(voice ? { voice } : {}) }),
      signal: ctl.signal,
    });
    status = r.status;
    // A refused key, used-up credit or a vendor error means the voice service is not reachable; a bad line is not that.
    markService('tts', r.ok || (r.status >= 400 && r.status < 500 && ![401, 402, 403, 429].includes(r.status)));
    if (!r.ok) return null;
    const j = (await r.json()) as { audio?: string; mime?: string };
    return j.audio ? `data:${j.mime ?? 'audio/wav'};base64,${j.audio}` : null;
  } catch {
    // No answer at all (no internet, server down); a line called off or cut short by the wait is not counted.
    if (!ctl.signal.aborted) markService('tts', false);
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    // No answer in time or at all, or a server error, counts against the voice service; a line called off does not. Once it
    // is skipped, its note shows (a line cut short by the wait alone does not show it).
    const hung = late || status >= 500 || (!status && !signal.aborted);
    if (hung || status) breakers.tts.report(!hung);
    if (hung && !breakers.tts.allow()) markService('tts', false);
  }
}

const audioKey = (text: string, lang: Lang, slow: boolean, voice: string | undefined, pace: Pace) => [lang, voice ?? '', ttsPace(pace, slow), text].join('|');

/**
 * Starts (or reuses) the request for one sentence. A reply line that is still waiting as a prefetch is taken over by the
 * reply: it goes ahead of the other prefetches, and stops with the reply.
 */
/** `patient`: nothing else waits on this line (the print page), so it gets the longest wait rather than the browser voice. */
function serverAudio(text: string, lang: Lang, slow: boolean, voice: string | undefined, pace: Pace, opts: { fixed?: boolean; prefetch?: boolean; patient?: boolean } = {}): { url: Promise<string | null>; cached: boolean } {
  const key = audioKey(text, lang, slow, voice, pace);
  const hit = ttsFixedCache.get(key) ?? ttsCache.get(key);
  if (hit) {
    const job = ttsJobs.get(key);
    if (job && !opts.prefetch && job.low && ttsQueue.includes(job)) {
      job.low = false;
      job.reply = true;
      pump();
    }
    return { url: hit, cached: true };
  }
  // The voice service is being skipped (lib/breaker.ts): nothing is asked for, and the browser voice says the line at once.
  if (!breakers.tts.allow()) return { url: Promise.resolve(null), cached: false };
  const cache = opts.fixed ? ttsFixedCache : ttsCache;
  const job = ttsJob(key, cache, (signal, low) => fetchSay(text, lang, slow, voice, pace, signal, low || !!opts.patient), !!opts.prefetch);
  cache.set(key, job.url);
  ttsJobs.set(key, job);
  ttsQueue.push(job);
  pump();
  return { url: job.url, cached: false };
}

/** Whether a line plays from a pre-recorded clip: a clip can only be stretched, so a slower reply skips it when the server voice is on. */
const clipsAllowed = (slow: boolean, p: VoicePrefs) => !(health.tts && (slow || p.pace !== 'normal'));

export interface PrefetchBatch {
  say: Say[];
  lang: Lang;
  slow?: boolean;
}

/**
 * Asks the server voice for lines Mitra will probably say next (both answers to a yes/no question, the reply the offline
 * rules expect while the model works, the greeting), so they play at once when they come. Never plays anything. Each call
 * replaces the prefetches still waiting from the one before, which are for a moment that has passed; requests already sent
 * finish and are kept. Lines with a pre-recorded clip, and everything when the server voice is off, need nothing.
 */
export function prefetchSpeech(batches: PrefetchBatch[]): void {
  for (const job of [...ttsQueue]) if (job.low) job.cancel();
  if (!health.tts) return;
  const p = getVoicePrefs();
  for (const b of batches) {
    const slow = !!b.slow;
    for (const it of b.say) {
      const l = it.lang ?? b.lang;
      if (!it.text) continue;
      const clip = clipsAllowed(slow, p) ? clipFor(it, l) : Promise.resolve(null);
      void clip.then((c) => {
        if (!c && health.tts) serverAudio(it.text, l, slow, p.server[l], p.pace, { fixed: it.fixed, prefetch: true });
      });
    }
  }
}

/** The audio for a line if it is ready right now (within a few ms), without asking the server for it. */
async function readyAudio(text: string, lang: Lang, voice: string | undefined, pace: Pace): Promise<string | null> {
  const key = audioKey(text, lang, false, voice, pace);
  const hit = ttsFixedCache.peek(key) ?? ttsCache.peek(key);
  if (!hit) return null;
  return Promise.race([hit, new Promise<null>((r) => setTimeout(() => r(null), 30))]);
}

/**
 * Says a short holding line ("Okay…") while the model is still working, once per turn (the screen decides when). It plays
 * only if its sound is ready at once: a clip, server audio already in memory (prefetched), or the browser voice when there is
 * no server voice. Otherwise it is skipped, so it never adds a wait of its own, and never switches voices mid-conversation.
 * `skip` aborted before it starts to sound (the reply is ready) skips it too; once sounding, it is short and ends by itself.
 * It is interrupted like any line, and does not count as the reply's first sound. Resolves when it has ended or was skipped:
 * true if it sounded.
 */
export async function speakHold(item: Say, lang: Lang, skip?: AbortSignal): Promise<boolean> {
  const myToken = token;
  const turn = turnLog.current();
  const p = getVoicePrefs();
  const l = item.lang ?? lang;
  let sounded = false;
  const mark = (via: AudioVia) => () => {
    sounded = true;
    turnLog.markHold(turn, via);
  };
  const live = () => token === myToken && !skip?.aborted;
  const clip = clipsAllowed(false, p) ? await clipFor(item, l) : null;
  if (!live()) return false;
  if (clip && (await playUrl(clip, clipRate(p.pace, false), myToken, mark('clip')))) return sounded;
  if (!live()) return false;
  if (health.tts) {
    const url = await readyAudio(item.text, l, p.server[l], p.pace);
    if (url && live()) await playUrl(url, 1, myToken, mark('cache'));
    return sounded;
  }
  await browserSay(item.text, l, browserRate(p.pace, false), p.browser[l], myToken, mark('browser'));
  return sounded;
}

/** The chosen browser voice for a language if it is still installed, else the best one (natural or online first). */
function pickVoice(lang: Lang, uri?: string): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null;
  const voices = speechSynthesis.getVoices();
  return (uri ? voices.find((v) => v.voiceURI === uri) : undefined) ?? rankBrowserVoices(voices, BCP[lang])[0] ?? null;
}

export function browserVoiceAvailable(lang: Lang): boolean {
  return pickVoice(lang) !== null;
}

export interface BrowserVoiceInfo {
  uri: string;
  name: string;
  lang: string;
}

/** This device's voices for a language, best first. Empty when the browser has none (or no speech synthesis). */
export function browserVoices(lang: Lang): BrowserVoiceInfo[] {
  if (typeof speechSynthesis === 'undefined') return [];
  return rankBrowserVoices(speechSynthesis.getVoices(), BCP[lang])
    .slice(0, 15)
    .map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang }));
}

/** Browsers load their voice list late; runs `fn` when it changes. Returns the unsubscribe. */
export function onBrowserVoicesChanged(fn: () => void): () => void {
  if (typeof speechSynthesis === 'undefined') return () => {};
  speechSynthesis.addEventListener('voiceschanged', fn);
  return () => speechSynthesis.removeEventListener('voiceschanged', fn);
}

function browserSay(text: string, lang: Lang, rate: number, uri: string | undefined, myToken: number, onStart: () => void): Promise<void> {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === 'undefined') return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = BCP[lang];
    const v = pickVoice(lang, uri);
    if (v) u.voice = v;
    u.rate = rate;
    const me = { audio: null, env: null };
    const quiet = () => {
      if (sounding === me) sounding = null;
    };
    u.onstart = () => {
      sounding = me;
      wordAt = performance.now();
      onStart();
    };
    u.onboundary = (e) => {
      if (e.name === 'word') wordAt = performance.now();
    };
    u.onend = () => {
      quiet();
      resolve();
    };
    u.onerror = () => {
      quiet();
      resolve();
    };
    speechSynthesis.speak(u);
    const iv = setInterval(() => {
      if (token !== myToken) {
        clearInterval(iv);
        quiet();
        resolve();
      }
    }, 150);
    u.addEventListener('end', () => clearInterval(iv));
    u.addEventListener('error', () => clearInterval(iv));
  });
}

/**
 * Speaks lines one after another. Returns true if it finished without being interrupted.
 * Order per line: pre-recorded clip, then the server voice, then the browser voice, each in the chosen voice and speed.
 * The server audio for every line is requested at once, so line 2 is usually ready when line 1 ends.
 * `onItem(i, say)` runs when line i starts to sound (or, if nothing could sound, when it is skipped).
 */
export async function speakAll(
  items: Say[],
  lang: Lang,
  opts: { slow?: boolean; patient?: boolean; onItem?: (i: number, s: Say) => void } = {},
): Promise<boolean> {
  stopSpeaking();
  const myToken = token;
  // The turn this reply answers, for the first-sound timing (none for the greeting or a re-prompt).
  const turn = turnLog.current();
  try {
    return await speakLines(items, lang, !!opts.slow, getVoicePrefs(), myToken, !!opts.patient, (i, it, via) => {
      if (via) turnLog.markAudio(turn, via);
      opts.onItem?.(i, it);
    });
  } finally {
    turnLog.settle(turn);
  }
}

/** Says one line with a voice and speed that are not saved yet: the "Hear a sample" button. Clips are skipped. */
export function previewVoice(text: string, lang: Lang, choice: { server?: string; browser?: string; pace: Pace }): Promise<boolean> {
  stopSpeaking();
  const p = getVoicePrefs();
  const trial: VoicePrefs = {
    server: { ...p.server, [lang]: choice.server },
    browser: { ...p.browser, [lang]: choice.browser },
    pace: choice.pace,
  };
  return speakLines([{ key: 'voice.sample_line', text, fixed: false }], lang, false, trial, token, false, () => {});
}

async function speakLines(
  items: Say[],
  lang: Lang,
  slow: boolean,
  p: VoicePrefs,
  myToken: number,
  patient: boolean,
  onStart: (i: number, s: Say, via?: AudioVia) => void,
): Promise<boolean> {
  // A clip can only be stretched; when the server voice is on, a slower reply is made slower there instead.
  const clips = clipsAllowed(slow, p);
  const plan = items.map((it) => {
    // A line may carry its own language (for example a name read in English inside a Gujarati session).
    const l = it.lang ?? lang;
    const clip = clips ? clipFor(it, l) : Promise.resolve(null);
    const audio = clip.then((c) => (c || !health.tts || !it.text ? null : serverAudio(it.text, l, slow, p.server[l], p.pace, { fixed: it.fixed, patient })));
    return { it, l, clip, audio };
  });
  for (let i = 0; i < plan.length; i++) {
    if (token !== myToken) return false;
    const { it, l, clip, audio } = plan[i];
    let started = false;
    const start = (via?: AudioVia) => {
      if (started || token !== myToken) return;
      started = true;
      onStart(i, it, via);
    };
    const c = await clip;
    let done = !!c && token === myToken && (await playUrl(c, clipRate(p.pace, slow), myToken, () => start('clip')));
    if (!done && token === myToken) {
      // A listed clip that failed to play falls back to the server voice, then the browser.
      const a = (await audio) ?? (c && health.tts && it.text ? serverAudio(it.text, l, slow, p.server[l], p.pace, { fixed: it.fixed, patient }) : null);
      const url = await a?.url;
      if (url && token === myToken) done = await playUrl(url, 1, myToken, () => start(a?.cached ? 'cache' : 'server'));
    }
    if (!done && token === myToken) await browserSay(it.text, l, browserRate(p.pace, slow), p.browser[l], myToken, () => start('browser'));
    if (!started && token === myToken) start();
  }
  return token === myToken;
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

function listenBrowser(lang: Lang, onPartial?: (t: string) => void, onEnd?: () => void): Promise<ListenResult> {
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
      onEnd?.();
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
    const stop = () => {
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    };
    stopListenFn = stop;
    // Chrome ends the turn at its own end of speech (see SILENCE_MS); these only bound it, as on the server path.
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

async function listenServer(lang: Lang, silenceMs: number, field?: { skillId: string; fieldId: string }, onEnd?: () => void): Promise<ListenResult | null> {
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
      // The person has finished: the screen shows that Mitra is working while the clip is sent and transcribed.
      if (started) onEnd?.();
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
      // A transcript that has not come back in time is given up: the browser's recogniser listens instead.
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), STT_TIMEOUT_MS);
      let status = 0;
      try {
        const fd = new FormData();
        fd.append('file', new Blob(chunks, { type: mime }), mime.includes('webm') ? 'turn.webm' : 'turn.m4a');
        fd.append('lang', lang);
        // Which field is being asked, so the server can look up (never be told) whether it takes long numbers.
        if (field) {
          fd.append('skillId', field.skillId);
          fd.append('fieldId', field.fieldId);
        }
        const r = await fetch('/api/stt', { method: 'POST', body: fd, signal: ctl.signal });
        status = r.status;
        breakers.stt.report(status < 500);
        // The clip was fine but held no words: that is an empty turn, not a broken service.
        if (r.status === 422 && ((await r.json().catch(() => ({}))) as { error?: string }).error === 'no_speech') return resolve({ text: '' });
        markService('stt', r.ok);
        if (!r.ok) return resolve(null as unknown as ListenResult);
        const j = (await r.json()) as { text?: string };
        // Sarvam's REST response has no confidence field, so none is passed on.
        const text = (j.text ?? '').trim();
        resolve({ text, timing: text ? { speechEnd: lastVoice, eos: eosAt, stt: performance.now(), via: 'server' } : undefined });
      } catch {
        markService('stt', false);
        // No answer in time or at all counts against the speech service (lib/breaker.ts).
        if (!status) breakers.stt.report(false);
        resolve(null as unknown as ListenResult);
      } finally {
        clearTimeout(timer);
      }
    };
    rec.start();
    requestAnimationFrame(tick);
  });
}

/**
 * Listens for one turn. `silenceMs` (see silenceMsFor in lib/thresholds.ts) applies where the app detects silence itself.
 * `onEnd` runs once when the person has finished speaking (before the words are transcribed); `onListen` runs when the
 * server could not transcribe the clip and the browser's recogniser listens again instead.
 */
export async function listen(
  lang: Lang,
  opts: { silenceMs?: number; onPartial?: (t: string) => void; field?: { skillId: string; fieldId: string }; onEnd?: () => void; onListen?: () => void } = {},
): Promise<ListenResult> {
  // A speech service that hung or failed twice in a row is skipped for a while: the browser's recogniser listens at once.
  if (health.stt && breakers.stt.allow()) {
    const r = await listenServer(lang, opts.silenceMs ?? SILENCE_MS.default, opts.field, opts.onEnd);
    if (r) return r;
    opts.onListen?.();
  }
  return listenBrowser(lang, opts.onPartial, opts.onEnd);
}
