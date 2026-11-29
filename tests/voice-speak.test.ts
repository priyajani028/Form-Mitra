import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearSpeechCache, combineConfidence, getVoicePrefs, loadHealth, previewVoice, setVoicePrefs, speakAll, stopSpeaking } from '../lib/voice';
import { turnLog } from '../lib/turnlog';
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
      const wait = b.text.startsWith('slow') ? 300 : b.text.startsWith('mid') ? 40 : 10;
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
});

const lines = (...texts: string[]): Say[] => texts.map((text, i) => ({ key: `k${i}`, text, fixed: false }));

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
