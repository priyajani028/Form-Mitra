/**
 * Listening for one turn (listen). With the server's speech to text on, the microphone is recorded until the person stops
 * (recordUntilSilence) and the clip is sent to /api/stt (transcribe); when that fails or is skipped, the browser's own
 * recogniser listens instead (listenBrowser). stopListening() ends the turn at once.
 */
import type { Lang } from '../types';
import { LOCALE } from '../i18n';
import { MAX_TURN_MS, NO_SPEECH_MS, SILENCE_MS, VOICE_RMS } from '../thresholds';
import type { HeardTiming } from '../turnlog';
import { markService } from '../status';
import { breakers } from '../breaker';
import { getHealth } from './health';

/** How long the browser waits for the server's transcript before it listens with the browser's recogniser instead. */
export const STT_TIMEOUT_MS = 6_000;
/** Samples per level reading of the microphone. */
const LEVEL_FFT_SIZE = 1024;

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

/** The field being asked, so the server can look up (never be told) whether it takes long numbers. */
type AskedField = { skillId: string; fieldId: string };

/** One confidence for the turn: the lowest known value, ignoring 0, missing or out-of-range ones. */
export function combineConfidence(values: readonly (number | undefined)[]): number | undefined {
  const known = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 1);
  return known.length ? Math.min(...known) : undefined;
}

/** Ends the listening in progress, if any. */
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
    rec.lang = LOCALE[lang];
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

/** One recorded turn: the audio (null when no speech was heard), and the turn log's marks. */
interface Recording {
  clip: Blob | null;
  /** The last moment speech was heard, and when the turn was closed. */
  marks: () => { speechEnd: number; eos: number };
}

/**
 * Records the microphone until the person stops: `silenceMs` of quiet after speech, MAX_TURN_MS in all, NO_SPEECH_MS with
 * no speech at all, or stopListening(). A frame louder than VOICE_RMS counts as speech. `onEnd` runs once when speech was
 * heard and the turn is closed.
 */
function recordUntilSilence(stream: MediaStream, silenceMs: number, onEnd?: () => void): Promise<Recording> {
  const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/mp4';
  const rec = new MediaRecorder(stream, { mimeType: mime });
  const chunks: Blob[] = [];
  rec.ondataavailable = (e) => chunks.push(e.data);

  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  const src = ctx.createMediaStreamSource(stream);
  const an = ctx.createAnalyser();
  an.fftSize = LEVEL_FFT_SIZE;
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
    rec.onstop = () => {
      stream.getTracks().forEach((tr) => tr.stop());
      void ctx.close();
      resolve({
        clip: started && chunks.length ? new Blob(chunks, { type: mime }) : null,
        marks: () => ({ speechEnd: lastVoice, eos: eosAt }),
      });
    };
    rec.start();
    requestAnimationFrame(tick);
  });
}

/**
 * The words of a recorded turn from /api/stt, or null when the server could not give them in STT_TIMEOUT_MS (the browser's
 * recogniser then listens instead). A clip that held no words is an empty turn, not a broken service.
 */
async function transcribe(clip: Blob, lang: Lang, field: AskedField | undefined, marks: Recording['marks']): Promise<ListenResult | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), STT_TIMEOUT_MS);
  let status = 0;
  try {
    const fd = new FormData();
    fd.append('file', clip, clip.type.includes('webm') ? 'turn.webm' : 'turn.m4a');
    fd.append('lang', lang);
    if (field) {
      fd.append('skillId', field.skillId);
      fd.append('fieldId', field.fieldId);
    }
    const r = await fetch('/api/stt', { method: 'POST', body: fd, signal: ctl.signal });
    status = r.status;
    // Any answer but a server error means the speech service is up (lib/breaker.ts).
    breakers.stt.report(status < 500);
    if (r.status === 422 && ((await r.json().catch(() => ({}))) as { error?: string }).error === 'no_speech') return { text: '' };
    markService('stt', r.ok);
    if (!r.ok) return null;
    const j = (await r.json()) as { text?: string };
    // Sarvam's REST response has no confidence field, so none is passed on.
    const text = (j.text ?? '').trim();
    return { text, timing: text ? { ...marks(), stt: performance.now(), via: 'server' } : undefined };
  } catch {
    markService('stt', false);
    // No answer in time or at all counts against the speech service.
    if (!status) breakers.stt.report(false);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** One turn through the server's speech to text, or null when it cannot be used (the browser's recogniser listens instead). */
async function listenServer(lang: Lang, silenceMs: number, field?: AskedField, onEnd?: () => void): Promise<ListenResult | null> {
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return null;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch {
    return { text: '', error: 'denied' };
  }
  const recording = await recordUntilSilence(stream, silenceMs, onEnd);
  if (!recording.clip) return { text: '' };
  return transcribe(recording.clip, lang, field, recording.marks);
}

/**
 * Listens for one turn. `silenceMs` (see silenceMsFor in lib/thresholds.ts) applies where the app detects silence itself.
 * `onEnd` runs once when the person has finished speaking (before the words are transcribed); `onListen` runs when the
 * server could not transcribe the clip and the browser's recogniser listens again instead.
 */
export async function listen(
  lang: Lang,
  opts: { silenceMs?: number; onPartial?: (t: string) => void; field?: AskedField; onEnd?: () => void; onListen?: () => void } = {},
): Promise<ListenResult> {
  // A speech service that hung or failed twice in a row is skipped for a while: the browser's recogniser listens at once.
  if (getHealth().stt && breakers.stt.allow()) {
    const r = await listenServer(lang, opts.silenceMs ?? SILENCE_MS.default, opts.field, opts.onEnd);
    if (r) return r;
    opts.onListen?.();
  }
  return listenBrowser(lang, opts.onPartial, opts.onEnd);
}
