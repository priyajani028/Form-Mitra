import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAY_TIMEOUT_MAX_MS, clearSpeechCache, combineConfidence, getVoicePrefs, isSpeaking, loadHealth, prefetchSpeech, previewVoice, setVoicePrefs, speakAll, speakHold, sayTimeoutMs, speechLevel, stopSpeaking } from '../lib/voice';
import { turnLog } from '../lib/turnlog';
import { BREAKER_PAUSE_MS, breakers } from '../lib/breaker';
import { markService, servicesDown } from '../lib/status';
import type { Say } from '../lib/types';

/** A shared event log, so order across the fake network, the fake player and callbacks can be checked. */
let log: string[] = [];
let sayBodies: { text: string; lang: string; slow?: boolean; voice?: string; pace?: string }[] = [];
let inFlight = 0;
let maxInFlight = 0;
const textOf = (src: string) => (src.startsWith('data:') ? Buffer.from(src.split(',')[1] ?? '', 'base64').toString() : src);

class FakeAudio extends EventTarget {
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  playbackRate = 1;
  constructor(public src: string) {
    super();
  }
  play() {
    if (this.src.includes('broken')) {
      setTimeout(() => this.onerror?.(), 0);
      return Promise.resolve();
    }
    setTimeout(() => {
      log.push(`play:${textOf(this.src)}@${this.playbackRate}`);
      this.dispatchEvent(new Event('playing'));
      setTimeout(() => this.onended?.(), 15);
    }, 0);
    return Promise.resolve();
  }
  pause() {}
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeAll(async () => {
  vi.stubGlobal('Audio', FakeAudio);
  // Storage blocked (as in some private windows): every access throws, and the voice layer must carry on.
  const blocked = () => {
    throw new Error('storage blocked');
  };
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked });
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/health') return json({ stt: false, tts: true, llm: false });
    if (url === '/audio/manifest.json') return json({ gu: ['goodclip', 'brokenclip'], hi: [], en: [] });
    if (url === '/api/say') {
      const b = JSON.parse(String(init?.body));
      sayBodies.push(b);
      log.push(`say:${b.text}`);
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      const wait = b.text.startsWith('hang') ? 1e9 : b.text.startsWith('slow') ? 300 : b.text.startsWith('mid') ? 40 : 10;
      try {
        // Honours the abort signal like the real fetch does.
        await new Promise<void>((res, rej) => {
          const t = setTimeout(res, wait);
          init?.signal?.addEventListener('abort', () => (clearTimeout(t), log.push(`abort:${b.text}`), rej(new DOMException('aborted', 'AbortError'))));
        });
      } finally {
        inFlight--;
      }
      if (b.text.startsWith('broken')) return json({ error: 'vendor' }, 502);
      return json({ audio: Buffer.from(b.text).toString('base64'), mime: 'audio/mpeg' });
    }
    return json({}, 404);
  });
  await loadHealth();
});

beforeEach(() => {
  log = [];
  sayBodies = [];
  maxInFlight = 0;
  // Lines that hang or fail (502) in one test must not leave the voice service skipped for the next.
  breakers.tts.reset();
});

const lines = (...texts: string[]): Say[] => texts.map((text, i) => ({ key: `k${i}`, text, fixed: false }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const asked = () => sayBodies.map((b) => b.text);

describe('speaking with the server voice', () => {
  it('asks for every line at once, then plays them in order at natural speed', async () => {
    const done = await speakAll(lines('one', 'two', 'three'), 'gu', { onItem: (i) => log.push(`item:${i}`) });
    expect(done).toBe(true);
    const firstPlay = log.findIndex((l) => l.startsWith('play:'));
    expect(log.slice(0, firstPlay).filter((l) => l.startsWith('say:'))).toHaveLength(3);
    expect(log.filter((l) => !l.startsWith('say:'))).toEqual(['play:one@1', 'item:0', 'play:two@1', 'item:1', 'play:three@1', 'item:2']);
  });

  it('keeps at most three requests in flight, and still plays every line in order', async () => {
    await speakAll(lines('r1', 'r2', 'r3', 'r4', 'r5', 'r6'), 'en');
    expect(sayBodies).toHaveLength(6);
    expect(maxInFlight).toBe(3);
    expect(log.filter((l) => l.startsWith('play:'))).toEqual(['play:r1@1', 'play:r2@1', 'play:r3@1', 'play:r4@1', 'play:r5@1', 'play:r6@1']);
  });

  it('drops the interrupted reply\'s requests so the next reply is not stuck behind them', async () => {
    const old = speakAll(lines('slow a', 'slow b', 'slow c', 'slow d', 'slow e'), 'gu');
    await new Promise((r) => setTimeout(r, 5));
    const t0 = Date.now();
    await speakAll(lines('fresh reply'), 'gu'); // speakAll interrupts the old reply first
    expect(await old).toBe(false);
    const asked = sayBodies.map((b) => b.text);
    expect(asked).toEqual(['slow a', 'slow b', 'slow c', 'fresh reply']); // d and e were queued: never sent
    expect(log.filter((l) => l.startsWith('abort:'))).toEqual(['abort:slow a', 'abort:slow b', 'abort:slow c']);
    expect(log).toContain('play:fresh reply@1');
    expect(Date.now() - t0).toBeLessThan(200); // did not wait for the 300 ms stale requests
    // Aborted lines are not cached as failures or successes: asking again sends a new request.
    await speakAll(lines('slow a'), 'gu');
    expect(sayBodies.filter((b) => b.text === 'slow a')).toHaveLength(2);
  });

  it('sends fresh requests when the same lines are spoken again in the same tick as the stop', async () => {
    const same = () => lines('mid a', 'mid b', 'mid c', 'mid d', 'mid e');
    const old = speakAll(same(), 'hi');
    await new Promise((r) => setTimeout(r, 5));
    stopSpeaking(); // as repeat() does: stop, then speak again at once
    const again = speakAll(same(), 'hi');
    expect(await old).toBe(false);
    expect(await again).toBe(true);
    // Every line is heard in the server voice (no silent browser fallback), from new requests.
    expect(log.filter((l) => l.startsWith('play:'))).toEqual(['play:mid a@1', 'play:mid b@1', 'play:mid c@1', 'play:mid d@1', 'play:mid e@1']);
    expect(sayBodies.map((b) => b.text)).toEqual(['mid a', 'mid b', 'mid c', 'mid a', 'mid b', 'mid c', 'mid d', 'mid e']);
  });

  it('plays a repeated prompt from memory without asking the server again', async () => {
    await speakAll(lines('again'), 'hi');
    expect(sayBodies).toHaveLength(1);
    await speakAll(lines('again'), 'hi');
    expect(sayBodies).toHaveLength(1);
    expect(log.filter((l) => l.startsWith('play:'))).toEqual(['play:again@1', 'play:again@1']);
    await speakAll(lines('again'), 'en');
    expect(sayBodies).toHaveLength(2);
  });

  it('forgets the previous applicant\'s audio when the memory is cleared', async () => {
    await speakAll(lines('Your name is Aarav Patel'), 'en');
    await speakAll(lines('Your name is Aarav Patel'), 'en');
    expect(sayBodies).toHaveLength(1);
    clearSpeechCache();
    await speakAll(lines('Your name is Aarav Patel'), 'en');
    expect(sayBodies).toHaveLength(2);
  });

  it('plays a pre-recorded clip first, and the server voice when the clip fails', async () => {
    await speakAll([{ key: 'goodclip', text: 'clip line', fixed: true }, { key: 'brokenclip', text: 'clip gone', fixed: true }], 'gu');
    expect(sayBodies.map((b) => b.text)).toEqual(['clip gone']);
    expect(log.filter((l) => l.startsWith('play:'))).toEqual(['play:/audio/gu/goodclip.mp3@1', 'play:clip gone@1']);
  });

  it('makes a slow reply slow at the server instead of stretching it', async () => {
    await speakAll(lines('slowly please'), 'en', { slow: true });
    expect(sayBodies[0]).toMatchObject({ text: 'slowly please', slow: true });
    expect(log).toContain('play:slowly please@1');
  });

  it('still reports a line it could not play, and does not keep the failure', async () => {
    const items: number[] = [];
    await speakAll(lines('broken one', 'fine'), 'gu', { onItem: (i) => items.push(i) });
    expect(items).toEqual([0, 1]);
    await speakAll(lines('broken one'), 'gu');
    expect(sayBodies.filter((b) => b.text === 'broken one')).toHaveLength(2);
  });

  it('speaks each line in its own language when it has one', async () => {
    await speakAll([{ key: 'a', text: 'ગુજરાતી', fixed: false }, { key: 'b', text: 'Aarav', fixed: false, lang: 'en' }], 'gu');
    expect(sayBodies.map((b) => b.lang)).toEqual(['gu', 'en']);
  });

  it('marks the first sound of a reply for the turn it answers', async () => {
    const turn = turnLog.begin();
    turnLog.markInterpret(turn, 'fast', 'yes_no');
    await speakAll(lines('timed reply', 'second line'), 'gu');
    const last = turnLog.recent().at(-1)!;
    expect(last).toMatchObject({ input: 'typed', via: 'fast', reason: 'yes_no', audioVia: 'server' });
    expect(last.ttsFirstMs).toBeGreaterThanOrEqual(0);
    expect(Object.values(last).join(' ')).not.toContain('timed reply');
  });

  it('stops when interrupted and says so', async () => {
    const p = speakAll(lines('long a', 'long b'), 'gu');
    setTimeout(stopSpeaking, 5);
    expect(await p).toBe(false);
  });
});

describe('making the next lines ready (audit Tier 1 #12)', () => {
  it('keeps fixed lines across applicants, and forgets lines with the applicant\'s words', async () => {
    const fixed: Say[] = [{ key: 'q', text: 'a fixed question', fixed: true }];
    await speakAll(fixed, 'en');
    await speakAll(lines('Your name is Riya Shah'), 'en');
    clearSpeechCache();
    await speakAll(fixed, 'en');
    await speakAll(lines('Your name is Riya Shah'), 'en');
    expect(asked().filter((t) => t === 'a fixed question')).toHaveLength(1);
    expect(asked().filter((t) => t === 'Your name is Riya Shah')).toHaveLength(2);
  });
  it('asks for prefetched lines without playing them, and the reply then plays them from memory', async () => {
    prefetchSpeech([{ say: lines('pre one', 'pre two'), lang: 'gu' }]);
    await sleep(40);
    expect(asked()).toEqual(['pre one', 'pre two']);
    expect(log.some((l) => l.startsWith('play:'))).toBe(false);
    const turn = turnLog.begin();
    turnLog.markInterpret(turn, 'fast', 'yes_no');
    await speakAll(lines('pre one'), 'gu');
    expect(asked()).toHaveLength(2);
    expect(turnLog.recent().at(-1)).toMatchObject({ audioVia: 'cache' });
  });
  it('lets a prefetch in flight finish through an interruption, and the reply uses it', async () => {
    prefetchSpeech([{ say: lines('mid prefetched'), lang: 'hi' }]);
    await sleep(5);
    stopSpeaking();
    await speakAll(lines('mid prefetched'), 'hi');
    expect(asked()).toEqual(['mid prefetched']);
    expect(log).not.toContain('abort:mid prefetched');
    expect(log).toContain('play:mid prefetched@1');
  });
  it('never gives prefetches the last slot, and a newer prefetch drops the ones still waiting', async () => {
    prefetchSpeech([{ say: lines('slow p1', 'slow p2', 'slow p3', 'slow p4'), lang: 'en' }]);
    await sleep(5);
    expect(maxInFlight).toBe(2);
    const t0 = Date.now();
    await speakAll(lines('reply now'), 'en');
    expect(Date.now() - t0).toBeLessThan(200); // did not wait behind the 300 ms prefetches
    prefetchSpeech([{ say: lines('newer line'), lang: 'en' }]);
    await sleep(400);
    expect(asked()).toEqual(['slow p1', 'slow p2', 'reply now', 'newer line']);
  });
  it('a reply takes over a line still waiting as a prefetch, so a newer prefetch cannot drop it', async () => {
    prefetchSpeech([{ say: lines('slow q1', 'slow q2', 'slow q3'), lang: 'gu' }]);
    await sleep(5);
    const reply = speakAll(lines('slow q3'), 'gu');
    await sleep(5);
    prefetchSpeech([{ say: lines('another line'), lang: 'gu' }]);
    expect(await reply).toBe(true);
    expect(log).toContain('play:slow q3@1');
    expect(asked().filter((t) => t === 'slow q3')).toHaveLength(1);
    await sleep(350);
  });
  it('forgets prefetched lines with the applicant\'s words when a new applicant starts', async () => {
    prefetchSpeech([{ say: lines('slow Riya read back'), lang: 'en' }]);
    await sleep(5);
    clearSpeechCache();
    expect(log).toContain('abort:slow Riya read back');
    await speakAll(lines('slow Riya read back'), 'en');
    expect(asked().filter((t) => t === 'slow Riya read back')).toHaveLength(2);
  });
  it('waits longer for a longer line, up to a cap, and the longest for a prefetch', () => {
    expect(sayTimeoutMs('Okay…')).toBeLessThan(3_000);
    expect(sayTimeoutMs('x'.repeat(300))).toBeGreaterThan(3_000);
    expect(sayTimeoutMs('x'.repeat(2_000))).toBe(SAY_TIMEOUT_MAX_MS);
    expect(sayTimeoutMs('Okay…', true)).toBe(SAY_TIMEOUT_MAX_MS);
  });
  it('says the next line in the browser voice when the server voice does not answer in time', async () => {
    const g = globalThis as Record<string, unknown>;
    const spoken: string[] = [];
    g.SpeechSynthesisUtterance = class {
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      lang = '';
      rate = 1;
      constructor(public text: string) {}
      addEventListener() {}
    };
    g.speechSynthesis = {
      speak: (u: { text: string; onstart?: () => void; onend?: () => void }) => {
        spoken.push(u.text);
        setTimeout(() => (u.onstart?.(), u.onend?.()), 5);
      },
      cancel() {},
      getVoices: () => [],
    };
    vi.useFakeTimers();
    try {
      const items: number[] = [];
      const done = speakAll(lines('hang forever'), 'en', { onItem: (i) => items.push(i) });
      await vi.advanceTimersByTimeAsync(sayTimeoutMs('hang forever') + 50);
      expect(await done).toBe(true);
      expect(log).toContain('abort:hang forever');
      expect(spoken).toEqual(['hang forever']);
      expect(items).toEqual([0]);
      // A 300-character line (a long answer, a review row) is given more than 3 s before the browser voice takes over.
      const long = `hang ${'a long answer '.repeat(22)}`.slice(0, 300);
      const later = speakAll(lines(long), 'en');
      await vi.advanceTimersByTimeAsync(3_100);
      expect(log).not.toContain(`abort:${long}`);
      expect(spoken).toEqual(['hang forever']);
      await vi.advanceTimersByTimeAsync(sayTimeoutMs(long) - 3_100 + 50);
      expect(await later).toBe(true);
      expect(log).toContain(`abort:${long}`);
      expect(spoken).toEqual(['hang forever', long]);
    } finally {
      stopSpeaking();
      vi.useRealTimers();
      delete g.speechSynthesis;
      delete g.SpeechSynthesisUtterance;
    }
  });
});

describe('the holding line', () => {
  const hold: Say = { key: 'hold.ok', text: 'holding line', fixed: true };
  it('is said only when its sound is ready, and is not the reply\'s first sound', async () => {
    const turn = turnLog.begin();
    expect(await speakHold(hold, 'en')).toBe(false); // nothing ready: skipped, and nothing is asked for
    expect(log.filter((l) => l.startsWith('play:'))).toEqual([]);
    expect(asked()).toEqual([]);
    prefetchSpeech([{ say: [hold], lang: 'en' }]);
    await sleep(30);
    expect(await speakHold(hold, 'en')).toBe(true);
    expect(log).toContain('play:holding line@1');
    turnLog.markInterpret(turn, 'llm', 'name');
    await speakAll(lines('the reply itself'), 'en');
    const r = turnLog.recent().at(-1)!;
    expect(r.holdMs).toBeGreaterThanOrEqual(0);
    expect(r).toMatchObject({ via: 'llm', reason: 'name', audioVia: 'server' });
    expect(r.totalMs!).toBeGreaterThanOrEqual(r.holdMs!);
  });
  it('is skipped when the reply is ready before it starts to sound', async () => {
    prefetchSpeech([{ say: [hold], lang: 'en' }]);
    await sleep(30);
    const ready = new AbortController();
    const p = speakHold(hold, 'en', ready.signal);
    ready.abort();
    expect(await p).toBe(false);
    expect(log.filter((l) => l.startsWith('play:'))).toEqual([]);
  });
  it('stops when interrupted', async () => {
    prefetchSpeech([{ say: [hold], lang: 'en' }]);
    await sleep(30);
    const t0 = Date.now();
    const p = speakHold(hold, 'en');
    await sleep(1);
    stopSpeaking();
    await p;
    expect(Date.now() - t0).toBeLessThan(400);
  });
});

describe('Mitra\'s lips follow every line that sounds', () => {
  it('a reply line, a prefetched line and the holding line each count as speaking while they play, and not after', async () => {
    const during: boolean[] = [];
    await speakAll(lines('lips server line'), 'en', { onItem: () => during.push(isSpeaking()) });
    prefetchSpeech([{ say: lines('lips prefetched'), lang: 'en' }]);
    await sleep(30);
    await speakAll(lines('lips prefetched'), 'en', { onItem: () => during.push(isSpeaking()) });
    expect(during).toEqual([true, true]);
    expect(isSpeaking()).toBe(false);
    const hold: Say = { key: 'hold.ok', text: 'lips holding line', fixed: true };
    prefetchSpeech([{ say: [hold], lang: 'en' }]);
    await sleep(30);
    const p = speakHold(hold, 'en');
    await sleep(8);
    expect(isSpeaking()).toBe(true);
    expect(speechLevel()).toBeGreaterThanOrEqual(0);
    await p;
    expect(isSpeaking()).toBe(false);
    expect(speechLevel()).toBe(0);
  });
  it('the browser voice counts as speaking too, and an interruption ends it', async () => {
    const g = globalThis as Record<string, unknown>;
    g.SpeechSynthesisUtterance = class {
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      onboundary: (() => void) | null = null;
      lang = '';
      rate = 1;
      constructor(public text: string) {}
      addEventListener() {}
    };
    g.speechSynthesis = {
      speak: (u: { onstart?: () => void; onend?: () => void }) => {
        setTimeout(() => u.onstart?.(), 1);
        setTimeout(() => u.onend?.(), 40);
      },
      cancel() {},
      getVoices: () => [],
    };
    try {
      // A line the server voice cannot make falls back to the browser voice.
      const p = speakAll(lines('broken browser line'), 'gu');
      await sleep(25);
      expect(isSpeaking()).toBe(true);
      await p;
      expect(isSpeaking()).toBe(false);
      const q = speakAll(lines('broken again'), 'gu');
      await sleep(25);
      stopSpeaking();
      await q;
      expect(isSpeaking()).toBe(false);
    } finally {
      delete g.speechSynthesis;
      delete g.SpeechSynthesisUtterance;
    }
  });
});

describe('the chosen voice and speed', () => {
  it('asks the server for the chosen voice and speed, and keeps their audio apart', async () => {
    // Storage is blocked here: saving fails quietly and the choice still holds for the page.
    setVoicePrefs({ server: { gu: 'pooja_gu_customer' }, browser: {}, pace: 'slower' });
    await speakAll(lines('chosen voice'), 'gu');
    await speakAll(lines('chosen voice'), 'hi');
    expect(sayBodies[0]).toMatchObject({ text: 'chosen voice', lang: 'gu', voice: 'pooja_gu_customer', pace: 'slower' });
    expect(sayBodies[1]).toMatchObject({ lang: 'hi', pace: 'slower' });
    expect(sayBodies[1]).not.toHaveProperty('voice');
    setVoicePrefs({ server: {}, browser: {}, pace: 'normal' });
    await speakAll(lines('chosen voice'), 'gu');
    expect(sayBodies).toHaveLength(3);
    expect(sayBodies[2]).not.toHaveProperty('voice');
  });
  it('drops a voice that is not in the list', () => {
    expect(setVoicePrefs({ server: { gu: 'made_up' }, browser: {}, pace: 'normal' }).server).toEqual({});
  });
  it('plays a sample in a voice without saving it', async () => {
    await previewVoice('sample line', 'hi', { server: 'priya', pace: 'normal' });
    expect(sayBodies[0]).toMatchObject({ text: 'sample line', voice: 'priya', pace: 'normal' });
    expect(getVoicePrefs().server.hi).toBeUndefined();
  });
});

describe('recogniser confidence', () => {
  it('keeps the lowest known value and treats 0 or missing as unknown', () => {
    expect(combineConfidence([0.92, 0.71])).toBe(0.71);
    expect(combineConfidence([0, undefined, 0.8])).toBe(0.8);
    expect(combineConfidence([0, undefined])).toBeUndefined();
    expect(combineConfidence([])).toBeUndefined();
    expect(combineConfidence([Number.NaN, 7])).toBeUndefined();
  });
});

describe('a voice service that hangs (lib/breaker.ts)', () => {
  it('is waited for on two replies, then skipped so the browser voice says the line at once, and tried again after the pause', async () => {
    const g = globalThis as Record<string, unknown>;
    const spoken: string[] = [];
    g.SpeechSynthesisUtterance = class {
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      lang = '';
      rate = 1;
      constructor(public text: string) {}
      addEventListener() {}
    };
    g.speechSynthesis = {
      speak: (u: { text: string; onstart?: () => void; onend?: () => void }) => {
        spoken.push(u.text);
        setTimeout(() => (u.onstart?.(), u.onend?.()), 5);
      },
      cancel() {},
      getVoices: () => [],
    };
    markService('tts', true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    const reply = async (text: string) => {
      const t0 = Date.now();
      let done = false;
      void speakAll(lines(text), 'en').then(() => (done = true));
      while (!done) await vi.advanceTimersByTimeAsync(10);
      return Date.now() - t0;
    };
    try {
      expect(await reply('hang one')).toBeGreaterThanOrEqual(sayTimeoutMs('hang one'));
      // One line cut short by the wait is not a broken service: no note yet.
      expect(servicesDown().has('tts')).toBe(false);
      expect(await reply('hang two')).toBeGreaterThanOrEqual(sayTimeoutMs('hang two'));
      expect(servicesDown().has('tts')).toBe(true);
      // Third reply: nothing is asked for and the browser voice says it at once; prefetches are not sent either.
      expect(await reply('hang three')).toBeLessThan(100);
      prefetchSpeech([{ say: lines('hang later'), lang: 'en' }]);
      await vi.advanceTimersByTimeAsync(50);
      expect(asked()).toEqual(['hang one', 'hang two']);
      expect(spoken).toEqual(['hang one', 'hang two', 'hang three']);
      // After the pause it is tried once: still hanging, it is skipped again at once.
      vi.setSystemTime(Date.now() + BREAKER_PAUSE_MS);
      expect(await reply('hang four')).toBeGreaterThanOrEqual(sayTimeoutMs('hang four'));
      expect(await reply('hang five')).toBeLessThan(100);
      expect(asked()).toEqual(['hang one', 'hang two', 'hang four']);
      // After another pause it answers: the server voice is back, and the note goes.
      vi.setSystemTime(Date.now() + BREAKER_PAUSE_MS);
      await reply('fine again');
      expect(log).toContain('play:fine again@1');
      expect(servicesDown().has('tts')).toBe(false);
      expect(spoken).toEqual(['hang one', 'hang two', 'hang three', 'hang four', 'hang five']);
    } finally {
      stopSpeaking();
      vi.useRealTimers();
      delete g.speechSynthesis;
      delete g.SpeechSynthesisUtterance;
    }
  });
});
