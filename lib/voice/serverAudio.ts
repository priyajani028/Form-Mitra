/**
 * The server voice, from the browser's side: one request to /api/say per line, at most TTS_PARALLEL at once with the reply's
 * lines ahead of prefetches, and the audio kept in memory so a repeated line plays at once. Keyed by everything that changes
 * the sound. Fixed lines (Say.fixed: no value of the applicant's in them) are kept across applicants; every other line
 * (read-backs, names, numbers, the model's words) is forgotten when a new applicant starts (clearSpeechCache).
 * Entry points: serverAudio() asks for a line, readyAudio() takes one only if it is already in memory.
 */
import type { Lang } from '../types';
import { Lru } from '../lru';
import { ttsPace, type Pace } from '../voiceCatalog';
import { markService } from '../status';
import { breakers } from '../breaker';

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
const SAY_TIMEOUT_BASE_MS = 2_500;
const SAY_TIMEOUT_PER_CHAR_MS = 15;
export const sayTimeoutMs = (text: string, prefetch = false): number =>
  prefetch ? SAY_TIMEOUT_MAX_MS : Math.min(SAY_TIMEOUT_MAX_MS, SAY_TIMEOUT_BASE_MS + SAY_TIMEOUT_PER_CHAR_MS * text.length);
/** How long "ready right now" may take: a line in memory settles within a few ms. */
const READY_WAIT_MS = 30;
/**
 * Statuses from /api/say that mean the voice service cannot be used (a refused key, used-up credit, too many calls), unlike
 * other 4xx answers, which are about one bad line.
 */
const SERVICE_REFUSED = [401, 402, 403, 429];

const ttsCache = new Lru<string, Promise<string | null>>(TTS_CACHE_SIZE);
const ttsFixedCache = new Lru<string, Promise<string | null>>(TTS_FIXED_CACHE_SIZE);

/** One request for one line of server voice, from when it is asked for until it settles. */
interface TtsJob {
  url: Promise<string | null>;
  /**
   * A prefetch waits behind the lines of the reply being spoken, and a newer prefetch drops it while it is still queued.
   * Otherwise it belongs to the reply being spoken: stopSpeaking() drops it, queued or in flight.
   */
  prefetch: boolean;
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
    const job = ttsQueue.find((j) => !j.prefetch) ?? ttsQueue[0];
    if (!job || ttsActive >= (job.prefetch ? TTS_PARALLEL - 1 : TTS_PARALLEL)) return;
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
    prefetch,
    run: () => {
      started = true;
      // Still a prefetch when it starts (not taken over by a reply): it may take the longest wait.
      fetcher(ctl.signal, job.prefetch)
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
export function cancelPendingSpeech(): void {
  for (const job of Array.from(ttsJobs.values())) if (!job.prefetch) job.cancel();
}

/** Drops the prefetches still waiting in the queue: they are for a moment that has passed. Requests already sent finish. */
export function cancelPrefetches(): void {
  for (const job of [...ttsQueue]) if (job.prefetch) job.cancel();
}

/**
 * Tells the skip switch (lib/breaker.ts) and the service note (lib/status.ts) how one /api/say call ended, in this order:
 * no answer at all (no internet, server down) marks the service down, unless the line was called off or cut short by the
 * wait; no answer in time or at all, or a server error, counts against the service, and a line called off counts as nothing;
 * once the service is skipped, its note shows (a line cut short by the wait alone does not show it).
 */
function reportOutcome(o: { status: number; failed: boolean; aborted: boolean; late: boolean; calledOff: boolean }): void {
  if (o.failed && !o.aborted) markService('tts', false);
  const hung = o.late || o.status >= 500 || (!o.status && !o.calledOff);
  if (hung || o.status) breakers.tts.report(!hung);
  if (hung && !breakers.tts.allow()) markService('tts', false);
}

async function fetchSay(text: string, lang: Lang, slow: boolean, voice: string | undefined, pace: Pace, signal: AbortSignal, prefetch = false): Promise<string | null> {
  // Waited in the queue while the voice service came to be skipped (lib/breaker.ts): the browser voice says it.
  if (!breakers.tts.allow()) return null;
  // A line that takes too long is said in the browser voice instead: a stalled request must not hold up the reply.
  const ctl = new AbortController();
  let late = false;
  let status = 0;
  let failed = false;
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
    // Reachable on a 2xx, or on a 4xx about this one line (a bad line is not a broken service); the SERVICE_REFUSED statuses
    // and server errors (5xx) mark it down. This note is set now, before the audio is read; the rest of the outcome is
    // reported when the call is over.
    markService('tts', r.ok || (r.status >= 400 && r.status < 500 && !SERVICE_REFUSED.includes(r.status)));
    if (!r.ok) return null;
    const j = (await r.json()) as { audio?: string; mime?: string };
    return j.audio ? `data:${j.mime ?? 'audio/wav'};base64,${j.audio}` : null;
  } catch {
    failed = true;
    return null;
  } finally {
    const aborted = ctl.signal.aborted;
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    reportOutcome({ status, failed, aborted, late, calledOff: signal.aborted });
  }
}

const audioKey = (text: string, lang: Lang, slow: boolean, voice: string | undefined, pace: Pace) => [lang, voice ?? '', ttsPace(pace, slow), text].join('|');

/**
 * Starts (or reuses) the request for one sentence. A reply line that is still waiting as a prefetch is taken over by the
 * reply: it goes ahead of the other prefetches, and stops with the reply. `patient`: nothing else waits on this line (the
 * print page), so it gets the longest wait rather than the browser voice.
 */
export function serverAudio(text: string, lang: Lang, slow: boolean, voice: string | undefined, pace: Pace, opts: { fixed?: boolean; prefetch?: boolean; patient?: boolean } = {}): { url: Promise<string | null>; cached: boolean } {
  const key = audioKey(text, lang, slow, voice, pace);
  const hit = ttsFixedCache.get(key) ?? ttsCache.get(key);
  if (hit) {
    const job = ttsJobs.get(key);
    if (job && !opts.prefetch && job.prefetch && ttsQueue.includes(job)) {
      job.prefetch = false;
      pump();
    }
    return { url: hit, cached: true };
  }
  // The voice service is being skipped (lib/breaker.ts): nothing is asked for, and the browser voice says the line at once.
  if (!breakers.tts.allow()) return { url: Promise.resolve(null), cached: false };
  const cache = opts.fixed ? ttsFixedCache : ttsCache;
  const job = ttsJob(key, cache, (signal, prefetch) => fetchSay(text, lang, slow, voice, pace, signal, prefetch || !!opts.patient), !!opts.prefetch);
  cache.set(key, job.url);
  ttsJobs.set(key, job);
  ttsQueue.push(job);
  pump();
  return { url: job.url, cached: false };
}

/** The audio for a line if it is ready right now (within a few ms), without asking the server for it. */
export async function readyAudio(text: string, lang: Lang, voice: string | undefined, pace: Pace): Promise<string | null> {
  const key = audioKey(text, lang, false, voice, pace);
  const hit = ttsFixedCache.peek(key) ?? ttsCache.peek(key);
  if (!hit) return null;
  return Promise.race([hit, new Promise<null>((r) => setTimeout(() => r(null), READY_WAIT_MS))]);
}
