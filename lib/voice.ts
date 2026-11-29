import type { Health, Lang, Say } from './types';

/**
 * Browser-side voice layer. Everything here works with NO keys:
 *  - listening: browser speech recognition (Chrome, Edge, Android Chrome)
 *  - speaking: pre-recorded files in /public/audio, then browser speech synthesis
 * When the server reports Sarvam keys are set, it upgrades to the server providers,
 * and falls back to the browser ones if a server call fails.
 */

const BCP: Record<Lang, string> = { gu: 'gu-IN', hi: 'hi-IN', en: 'en-IN' };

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

function playUrl(url: string, rate: number, myToken: number): Promise<boolean> {
  return new Promise((resolve) => {
    const a = new Audio(url);
    currentAudio = a;
    a.playbackRate = rate;
    a.onended = () => resolve(true);
    a.onerror = () => resolve(false);
    a.play().catch(() => resolve(false));
    // if stopSpeaking() ran, the audio is paused and never ends; release the wait
    const iv = setInterval(() => {
      if (token !== myToken) {
        clearInterval(iv);
        resolve(true);
      }
    }, 150);
    a.addEventListener('ended', () => clearInterval(iv));
    a.addEventListener('error', () => clearInterval(iv));
  });
}

let manifest: Record<string, string[]> | null | undefined;
async function loadManifest(): Promise<Record<string, string[]> | null> {
  if (manifest !== undefined) return manifest;
  try {
    const r = await fetch('/audio/manifest.json', { cache: 'no-store' });
    manifest = r.ok ? ((await r.json()) as Record<string, string[]>) : null;
  } catch {
    manifest = null;
  }
  return manifest;
}

async function prerecorded(say: Say, lang: Lang, rate: number, myToken: number): Promise<boolean> {
  if (!say.fixed) return false;
  const m = await loadManifest();
  if (!m || !m[lang]?.includes(say.key)) return false;
  return playUrl(`/audio/${lang}/${say.key}.mp3`, rate, myToken);
}

async function serverSay(text: string, lang: Lang, slow: boolean, rate: number, myToken: number): Promise<boolean> {
  if (!health.tts) return false;
  try {
    const r = await fetch('/api/say', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, lang, slow }),
    });
    if (!r.ok) return false;
    const j = (await r.json()) as { audio?: string; mime?: string };
    if (!j.audio) return false;
    return await playUrl(`data:${j.mime ?? 'audio/wav'};base64,${j.audio}`, rate, myToken);
  } catch {
    return false;
  }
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

function browserSay(text: string, lang: Lang, rate: number, myToken: number): Promise<void> {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === 'undefined') return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = BCP[lang];
    const v = pickVoice(lang);
    if (v) u.voice = v;
    u.rate = rate;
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
  });
}

/** Speaks lines one after another. Returns true if it finished without being interrupted. */
export async function speakAll(
  items: Say[],
  lang: Lang,
  opts: { slow?: boolean; onItem?: (i: number, s: Say) => void } = {},
): Promise<boolean> {
  stopSpeaking();
  const myToken = token;
  const rate = opts.slow ? 0.75 : 0.95;
  for (let i = 0; i < items.length; i++) {
    if (token !== myToken) return false;
    const it = items[i];
    opts.onItem?.(i, it);
    const done =
      (await prerecorded(it, lang, rate, myToken)) ||
      (token === myToken && (await serverSay(it.text, lang, !!opts.slow, rate, myToken)));
    if (!done && token === myToken) await browserSay(it.text, lang, rate, myToken);
  }
  return token === myToken;
}

/* ------------------------------ listening ------------------------------ */

export interface ListenResult {
  text: string;
  error?: 'denied' | 'unsupported' | 'none';
}

let stopListenFn: (() => void) | null = null;
export function stopListening(): void {
  stopListenFn?.();
}

interface SRResult {
  isFinal: boolean;
  0: { transcript: string };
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
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) final += r[0].transcript;
        else interim += r[0].transcript;
      }
      last = final || interim;
      onPartial?.(last);
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') denied = true;
    };
    rec.onend = () => {
      stopListenFn = null;
      resolve(denied ? { text: '', error: 'denied' } : { text: (final || last).trim() });
    };
    stopListenFn = () => {
      try {
        rec.stop();
      } catch {
        /* ignore */
      }
    };
    try {
      rec.start();
    } catch {
      resolve({ text: '', error: 'none' });
    }
  });
}

async function listenServer(lang: Lang, longPause: boolean, field?: { skillId: string; fieldId: string }): Promise<ListenResult | null> {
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
    const finish = () => {
      if (ended) return;
      ended = true;
      stopListenFn = null;
      try {
        if (rec.state !== 'inactive') rec.stop();
      } catch {
        /* ignore */
      }
    };
    stopListenFn = finish;
    const silenceMs = longPause ? 1500 : 800;
    const tick = () => {
      if (ended) return;
      an.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const now = performance.now();
      if (rms > 0.02) {
        started = true;
        lastVoice = now;
      }
      if ((started && now - lastVoice > silenceMs) || now - t0 > 12000 || (!started && now - t0 > 6000)) finish();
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
        // Which field is being asked, so the server can look up (never be told) whether it takes long numbers.
        if (field) {
          fd.append('skillId', field.skillId);
          fd.append('fieldId', field.fieldId);
        }
        const r = await fetch('/api/stt', { method: 'POST', body: fd });
        // The clip was fine but held no words: that is an empty turn, not a broken service.
        if (r.status === 422 && ((await r.json().catch(() => ({}))) as { error?: string }).error === 'no_speech') return resolve({ text: '' });
        if (!r.ok) return resolve(null as unknown as ListenResult);
        const j = (await r.json()) as { text?: string };
        resolve({ text: (j.text ?? '').trim() });
      } catch {
        resolve(null as unknown as ListenResult);
      }
    };
    rec.start();
    requestAnimationFrame(tick);
  });
}

export async function listen(
  lang: Lang,
  opts: { longPause?: boolean; onPartial?: (t: string) => void; field?: { skillId: string; fieldId: string } } = {},
): Promise<ListenResult> {
  if (health.stt) {
    const r = await listenServer(lang, !!opts.longPause, opts.field);
    if (r) return r;
  }
  return listenBrowser(lang, opts.onPartial);
}
