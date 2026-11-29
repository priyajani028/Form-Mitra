import { afterEach, describe, expect, it, vi } from 'vitest';
import { RATE_LIMIT_DEFAULTS, readEnv } from '../lib/env';
import { rateLimited } from '../lib/server';

/** Each vendor route has its own per-address bucket, so the voice for every line never uses up the model's or the listener's calls. */
vi.mock('../lib/adapters', () => ({
  getAdapters: () => ({
    stt: { transcribe: async () => 'haan' },
    tts: { speak: async () => ({ audio: '', mime: 'audio/mpeg' }) },
    interpret: { interpret: async () => ({ intent: 'yes', value: '', fields: {}, docs: {}, service: '', choices: [], faq: '', answer: '', sources: [], ack: '', confidence: 0.9 }) },
  }),
}));

const { POST: interpret } = await import('../app/api/interpret/route');
const { POST: say } = await import('../app/api/say/route');
const { POST: stt } = await import('../app/api/stt/route');

afterEach(() => vi.unstubAllEnvs());

const from = (ip: string) => ({ 'x-forwarded-for': ip });
const callInterpret = (ip: string) =>
  interpret(new Request('http://app.test/api/interpret', { method: 'POST', headers: { 'content-type': 'application/json', ...from(ip) }, body: JSON.stringify({ text: 'haan', ctx: { lang: 'hi' } }) }));
const callSay = (ip: string) =>
  say(new Request('http://app.test/api/say', { method: 'POST', headers: { 'content-type': 'application/json', ...from(ip) }, body: JSON.stringify({ text: 'नमस्ते', lang: 'hi' }) }));
function callStt(ip: string) {
  const fd = new FormData();
  fd.append('file', new Blob(['a'], { type: 'audio/webm' }), 'turn.webm');
  fd.append('lang', 'hi');
  return stt(new Request('http://app.test/api/stt', { method: 'POST', body: fd, headers: from(ip) }));
}

describe('per-route rate limits', () => {
  it('defaults to enough for one fast session: listening 60, voice 240, model 120 a minute', () => {
    expect(RATE_LIMIT_DEFAULTS).toEqual({ stt: 60, say: 240, interpret: 120 });
    expect(readEnv({}).rateLimits).toEqual(RATE_LIMIT_DEFAULTS);
    expect(readEnv({}).problems).toEqual([]);
  });
  it('takes an override per route, reports a bad one, and no longer reads the old shared RATE_LIMIT_PER_MIN', () => {
    const e = readEnv({ RATE_LIMIT_STT_PER_MIN: '30', RATE_LIMIT_SAY_PER_MIN: '500', RATE_LIMIT_INTERPRET_PER_MIN: 'lots', RATE_LIMIT_PER_MIN: '30' });
    expect(e.rateLimits).toEqual({ stt: 30, say: 500, interpret: RATE_LIMIT_DEFAULTS.interpret });
    expect(e.problems).toEqual(['RATE_LIMIT_INTERPRET_PER_MIN must be a positive number']);
    expect(readEnv({ RATE_LIMIT_PER_MIN: '30' }).rateLimits).toEqual(RATE_LIMIT_DEFAULTS);
  });
  it('counts each route on its own for the same address, at the default limits', () => {
    const ip = `bucket-${Math.random()}`;
    for (let n = 0; n < RATE_LIMIT_DEFAULTS.say; n++) expect(rateLimited('say', ip)).toBe(false);
    expect(rateLimited('say', ip)).toBe(true);
    // The voice has used up its minute; the model and the listener have not.
    for (let n = 0; n < RATE_LIMIT_DEFAULTS.interpret; n++) expect(rateLimited('interpret', ip)).toBe(false);
    expect(rateLimited('interpret', ip)).toBe(true);
    expect(rateLimited('stt', ip)).toBe(false);
    // Another address has its own buckets.
    expect(rateLimited('say', `${ip}-other`)).toBe(false);
  });
  it('answers 429 on the route that ran out, and the other routes keep working', async () => {
    vi.stubEnv('LLM_PROVIDER', 'none');
    vi.stubEnv('RATE_LIMIT_SAY_PER_MIN', '3');
    vi.stubEnv('RATE_LIMIT_INTERPRET_PER_MIN', '2');
    const ip = `routes-${Math.random()}`;
    for (let n = 0; n < 3; n++) expect((await callSay(ip)).status).toBe(200);
    expect((await callSay(ip)).status).toBe(429);
    expect((await callInterpret(ip)).status).toBe(200);
    expect((await callStt(ip)).status).toBe(200);
    expect((await callInterpret(ip)).status).toBe(200);
    expect((await callInterpret(ip)).status).toBe(429);
    expect((await callStt(ip)).status).toBe(200);
  });
});
