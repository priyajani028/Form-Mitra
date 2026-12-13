import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STT_TIMEOUT_MS, listen, loadHealth } from '../lib/voice';
import { BREAKER_PAUSE_MS, breakers } from '../lib/breaker';
import { servicesDown } from '../lib/status';

/**
 * Listening with fakes for the microphone, the recorder, the level meter, the server's speech to text and the browser's
 * recogniser: the screen hears "the person has finished" before the words are back (audit Tier 1 #12), and a transcript
 * that does not come back in time gives way to the browser's recogniser.
 */

let events: string[] = [];
let stt: 'ok' | 'hang' = 'ok';
let health = { stt: true, tts: false, llm: false };

class FakeRecorder {
  static isTypeSupported = () => true;
  state = 'inactive';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    setTimeout(() => {
      this.ondataavailable?.({ data: new Blob(['clip']) });
      this.onstop?.();
    }, 1);
  }
}

/** Loud for the first few frames (speech), then quiet (silence). */
class FakeAudioContext {
  frames = 0;
  createMediaStreamSource() {
    return { connect() {} };
  }
  createAnalyser() {
    return {
      fftSize: 1024,
      getFloatTimeDomainData: (buf: Float32Array) => buf.fill(this.frames++ < 3 ? 0.3 : 0),
    };
  }
  close() {
    return Promise.resolve();
  }
}

class FakeRecognition {
  lang = '';
  interimResults = false;
  maxAlternatives = 1;
  continuous = false;
  onresult: ((e: unknown) => void) | null = null;
  onspeechend: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  start() {
    events.push('browser:start');
    setTimeout(() => {
      this.onresult?.({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: 'हाँ', confidence: 0.9 } }] });
      this.onspeechend?.();
      this.onend?.();
    }, 20);
  }
  stop() {}
}

beforeEach(async () => {
  events = [];
  stt = 'ok';
  breakers.stt.reset();
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('window', { AudioContext: FakeAudioContext, webkitSpeechRecognition: FakeRecognition });
  vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 16));
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    if (url === '/api/health') return Response.json(health);
    if (url === '/api/stt') {
      events.push('stt:sent');
      if (stt === 'ok') return Response.json({ text: 'हाँ जी' });
      return new Promise((_ok, fail) => init?.signal?.addEventListener('abort', () => (events.push('stt:abort'), fail(new DOMException('aborted', 'AbortError')))));
    }
    return Response.json({}, { status: 404 });
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const hooks = { onEnd: () => events.push('end'), onListen: () => events.push('listen again') };

describe('listening with the server speech to text', () => {
  it('says the person has finished before the words are sent and transcribed', async () => {
    health = { stt: true, tts: false, llm: false };
    await loadHealth();
    const r = await listen('hi', { silenceMs: 60, ...hooks });
    expect(r.text).toBe('हाँ जी');
    expect(r.timing?.via).toBe('server');
    expect(events).toEqual(['end', 'stt:sent']);
  });
  it('gives up on a transcript that does not come back in time, and the browser listens instead', async () => {
    health = { stt: true, tts: false, llm: false };
    await loadHealth();
    stt = 'hang';
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    const p = listen('hi', { silenceMs: 60, ...hooks });
    await vi.advanceTimersByTimeAsync(STT_TIMEOUT_MS - 100);
    expect(events).toEqual(['end', 'stt:sent']);
    await vi.advanceTimersByTimeAsync(400);
    const r = await p;
    expect(r.text).toBe('हाँ');
    expect(r.timing?.via).toBe('browser');
    expect(events).toEqual(['end', 'stt:sent', 'stt:abort', 'listen again', 'browser:start', 'end']);
  });
});

describe('listening with the browser recogniser', () => {
  it('says the person has finished when the recogniser hears the end of speech', async () => {
    health = { stt: false, tts: false, llm: false };
    await loadHealth();
    const r = await listen('hi', hooks);
    expect(r).toMatchObject({ text: 'हाँ', confidence: 0.9 });
    expect(events).toEqual(['browser:start', 'end']);
  });
});

describe('a speech service that hangs (lib/breaker.ts)', () => {
  it('is waited for on two turns, then skipped so the browser listens at once, and tried again after the pause', async () => {
    health = { stt: true, tts: false, llm: false };
    await loadHealth();
    stt = 'hang';
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
    const turn = async () => {
      events = [];
      const t0 = Date.now();
      let r: Awaited<ReturnType<typeof listen>> | undefined;
      void listen('hi', { silenceMs: 60, ...hooks }).then((x) => (r = x));
      while (!r) await vi.advanceTimersByTimeAsync(10);
      return { text: r.text, via: r.timing?.via, ms: Date.now() - t0, events: [...events] };
    };
    const waited = ['end', 'stt:sent', 'stt:abort', 'listen again', 'browser:start', 'end'];
    const skipped = ['browser:start', 'end'];
    for (let i = 0; i < 2; i++) {
      const r = await turn();
      expect(r.events).toEqual(waited);
      expect(r.ms).toBeGreaterThanOrEqual(STT_TIMEOUT_MS);
    }
    // Third turn: nothing recorded or sent, no wait; the browser's recogniser hears the person the first time.
    const third = await turn();
    expect(third).toMatchObject({ text: 'हाँ', via: 'browser', events: skipped });
    expect(third.ms).toBeLessThan(100);
    expect(servicesDown().has('stt')).toBe(true);
    // After the pause it is tried once: still hanging, it is skipped again at once.
    vi.setSystemTime(Date.now() + BREAKER_PAUSE_MS);
    expect((await turn()).events).toEqual(waited);
    expect((await turn()).events).toEqual(skipped);
    // After another pause it answers: back in use, and the note goes.
    vi.setSystemTime(Date.now() + BREAKER_PAUSE_MS);
    stt = 'ok';
    expect(await turn()).toMatchObject({ text: 'हाँ जी', via: 'server', events: ['end', 'stt:sent'] });
    expect(servicesDown().has('stt')).toBe(false);
    stt = 'hang';
    expect((await turn()).events).toEqual(waited);
  });
});
