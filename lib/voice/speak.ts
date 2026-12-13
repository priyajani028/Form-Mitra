/**
 * Speaking. speakAll() says lines one after another, each from a pre-recorded clip, else the server voice, else the browser
 * voice, in the chosen voice and speed. Also the holding line (speakHold), the voice sample (previewVoice), the lines made
 * ready before they are needed (prefetchSpeech), and stopSpeaking(), which interrupts all of it.
 * speechGen counts interruptions: a line that sees it change was stopped, and the lines after it are not said.
 */
import type { Lang, Say } from '../types';
import { LOCALE } from '../i18n';
import { turnLog, type AudioVia } from '../turnlog';
import { browserRate, clipRate, type Pace, type VoicePrefs } from '../voiceCatalog';
import { getHealth } from './health';
import { getVoicePrefs, pickVoice } from './prefs';
import { envelopeOf, silence, startSounding, stopSounding, wordStarted, type Sounding } from './lipSync';
import { cancelPendingSpeech, cancelPrefetches, readyAudio, serverAudio } from './serverAudio';

/** How often a line checks whether it was stopped: a paused clip never ends by itself. */
const STOP_POLL_MS = 150;

/** Goes up at every stopSpeaking(). */
let speechGen = 0;
let currentAudio: HTMLAudioElement | null = null;

export function stopSpeaking(): void {
  speechGen++;
  // The interrupted reply's remaining lines are not needed: free their request slots for the next reply.
  cancelPendingSpeech();
  try {
    currentAudio?.pause();
  } catch {
    /* ignore */
  }
  currentAudio = null;
  silence();
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

/** Plays one clip. `onStart` runs when sound actually starts. Resolves true when it ended or was stopped, false if it could not play. */
function playUrl(url: string, rate: number, gen: number, onStart: () => void): Promise<boolean> {
  return new Promise((resolve) => {
    let iv: ReturnType<typeof setInterval> | undefined;
    let settled = false;
    const a = new Audio(url);
    const me: Sounding = { audio: a, env: null };
    void envelopeOf(url).then((env) => {
      me.env = env;
    });
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (iv) clearInterval(iv);
      stopSounding(me);
      resolve(ok);
    };
    currentAudio = a;
    a.playbackRate = rate;
    a.addEventListener('playing', () => startSounding(me));
    a.addEventListener('pause', () => stopSounding(me));
    a.addEventListener('playing', onStart, { once: true });
    a.onended = () => done(true);
    a.onerror = () => done(false);
    a.play().catch(() => done(false));
    // if stopSpeaking() ran, the audio is paused and never ends; release the wait
    iv = setInterval(() => {
      if (speechGen !== gen) done(true);
    }, STOP_POLL_MS);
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

/** Whether a line plays from a pre-recorded clip: a clip can only be stretched, so a slower reply skips it when the server voice is on. */
const clipsAllowed = (slow: boolean, p: VoicePrefs) => !(getHealth().tts && (slow || p.pace !== 'normal'));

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
  cancelPrefetches();
  if (!getHealth().tts) return;
  const p = getVoicePrefs();
  for (const b of batches) {
    const slow = !!b.slow;
    for (const it of b.say) {
      const l = it.lang ?? b.lang;
      if (!it.text) continue;
      const clip = clipsAllowed(slow, p) ? clipFor(it, l) : Promise.resolve(null);
      void clip.then((c) => {
        if (!c && getHealth().tts) serverAudio(it.text, l, slow, p.server[l], p.pace, { fixed: it.fixed, prefetch: true });
      });
    }
  }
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
  const gen = speechGen;
  const turn = turnLog.current();
  const p = getVoicePrefs();
  const l = item.lang ?? lang;
  let sounded = false;
  const mark = (via: AudioVia) => () => {
    sounded = true;
    turnLog.markHold(turn, via);
  };
  const live = () => speechGen === gen && !skip?.aborted;
  const clip = clipsAllowed(false, p) ? await clipFor(item, l) : null;
  if (!live()) return false;
  if (clip && (await playUrl(clip, clipRate(p.pace, false), gen, mark('clip')))) return sounded;
  if (!live()) return false;
  if (getHealth().tts) {
    const url = await readyAudio(item.text, l, p.server[l], p.pace);
    if (url && live()) await playUrl(url, 1, gen, mark('cache'));
    return sounded;
  }
  await browserSay(item.text, l, browserRate(p.pace, false), p.browser[l], gen, mark('browser'));
  return sounded;
}

function browserSay(text: string, lang: Lang, rate: number, uri: string | undefined, gen: number, onStart: () => void): Promise<void> {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === 'undefined') return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = LOCALE[lang];
    const v = pickVoice(lang, uri);
    if (v) u.voice = v;
    u.rate = rate;
    const me: Sounding = { audio: null, env: null };
    const quiet = () => stopSounding(me);
    u.onstart = () => {
      startSounding(me);
      onStart();
    };
    u.onboundary = (e) => {
      if (e.name === 'word') wordStarted();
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
      if (speechGen !== gen) {
        clearInterval(iv);
        quiet();
        resolve();
      }
    }, STOP_POLL_MS);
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
  const gen = speechGen;
  // The turn this reply answers, for the first-sound timing (none for the greeting or a re-prompt).
  const turn = turnLog.current();
  try {
    return await speakLines(items, lang, !!opts.slow, getVoicePrefs(), gen, !!opts.patient, (i, it, via) => {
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
  return speakLines([{ key: 'voice.sample_line', text, fixed: false }], lang, false, trial, speechGen, false, () => {});
}

async function speakLines(
  items: Say[],
  lang: Lang,
  slow: boolean,
  p: VoicePrefs,
  gen: number,
  patient: boolean,
  onStart: (i: number, s: Say, via?: AudioVia) => void,
): Promise<boolean> {
  // A clip can only be stretched; when the server voice is on, a slower reply is made slower there instead.
  const clips = clipsAllowed(slow, p);
  const plan = items.map((it) => {
    // A line may carry its own language (for example a name read in English inside a Gujarati session).
    const l = it.lang ?? lang;
    const clip = clips ? clipFor(it, l) : Promise.resolve(null);
    const audio = clip.then((c) => (c || !getHealth().tts || !it.text ? null : serverAudio(it.text, l, slow, p.server[l], p.pace, { fixed: it.fixed, patient })));
    return { it, l, clip, audio };
  });
  for (let i = 0; i < plan.length; i++) {
    if (speechGen !== gen) return false;
    const { it, l, clip, audio } = plan[i];
    let started = false;
    const start = (via?: AudioVia) => {
      if (started || speechGen !== gen) return;
      started = true;
      onStart(i, it, via);
    };
    const c = await clip;
    let done = !!c && speechGen === gen && (await playUrl(c, clipRate(p.pace, slow), gen, () => start('clip')));
    if (!done && speechGen === gen) {
      // A listed clip that failed to play falls back to the server voice, then the browser.
      const a = (await audio) ?? (c && getHealth().tts && it.text ? serverAudio(it.text, l, slow, p.server[l], p.pace, { fixed: it.fixed, patient }) : null);
      const url = await a?.url;
      if (url && speechGen === gen) done = await playUrl(url, 1, gen, () => start(a?.cached ? 'cache' : 'server'));
    }
    if (!done && speechGen === gen) await browserSay(it.text, l, browserRate(p.pace, slow), p.browser[l], gen, () => start('browser'));
    if (!started && speechGen === gen) start();
  }
  return speechGen === gen;
}
