import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { combineConfidence, getVoicePrefs, loadHealth, previewVoice, setVoicePrefs, speakAll, stopSpeaking } from '../lib/voice';
import { turnLog } from '../lib/turnlog';
import type { Say } from '../lib/types';

/** A shared event log, so order across the fake network, the fake player and callbacks can be checked. */
let log: string[] = [];
let sayBodies: { text: string; lang: string; slow?: boolean; voice?: string; pace?: string }[] = [];
let inFlight = 0;
let maxInFlight = 0;
const textOf = (src: string) => Buffer.from(src.split(',')[1] ?? '', 'base64').toString();

class FakeAudio extends EventTarget {
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  playbackRate = 1;
  constructor(public src: string) {
    super();
  }
  play() {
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
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/health') return json({ stt: false, tts: true, llm: false });
    if (url === '/audio/manifest.json') return json({ gu: [], hi: [], en: [] });
    if (url === '/api/say') {
      const b = JSON.parse(String(init?.body));
      sayBodies.push(b);
      log.push(`say:${b.text}`);
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      await new Promise((r) => setTimeout(r, 10));
      inFlight--;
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

  it('plays a repeated prompt from memory without asking the server again', async () => {
    await speakAll(lines('again'), 'hi');
    expect(sayBodies).toHaveLength(1);
    await speakAll(lines('again'), 'hi');
    expect(sayBodies).toHaveLength(1);
    expect(log.filter((l) => l.startsWith('play:'))).toEqual(['play:again@1', 'play:again@1']);
    await speakAll(lines('again'), 'en');
    expect(sayBodies).toHaveLength(2);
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
    turnLog.markInterpret(turn, 'local');
    await speakAll(lines('timed reply', 'second line'), 'gu');
    const last = turnLog.recent().at(-1)!;
    expect(last).toMatchObject({ input: 'typed', interpretVia: 'local', audioVia: 'server' });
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
    // No localStorage here: saving fails quietly and the choice still holds for the page.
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
