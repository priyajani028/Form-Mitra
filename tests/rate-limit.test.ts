import { afterEach, describe, expect, it, vi } from 'vitest';
import { RATE_LIMIT_DEFAULTS, readEnv } from '../lib/env';
import { rateLimited } from '../lib/rateLimit';
import { clientIp } from '../lib/server';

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

describe('the address the limits count', () => {
  const r = (h: Record<string, string>) => new Request('http://app.test/api/say', { headers: h });
  it('with no proxy (TRUST_PROXY=0) it is the connection address Next puts last, never a client-written entry', () => {
    expect(clientIp(r({ 'x-forwarded-for': '10.1.1.1' }), 0)).toBe('10.1.1.1');
    expect(clientIp(r({ 'x-fm-forwarded-for': '203.0.113.5, 198.51.100.4', 'x-forwarded-for': '10.1.1.1' }), 0)).toBe('10.1.1.1');
    expect(clientIp(r({ 'x-forwarded-for': '203.0.113.5, 10.1.1.1' }), 0)).toBe('10.1.1.1');
    expect(clientIp(r({}), 0)).toBe('local');
  });
  it('behind N proxies it is N hops left of the connection address, and the leftmost when the chain is shorter', () => {
    const h = { 'x-fm-forwarded-for': 'spoofed, 203.0.113.5, 10.0.0.2', 'x-forwarded-for': '10.0.0.1' };
    expect(clientIp(r(h), 1)).toBe('10.0.0.2');
    expect(clientIp(r(h), 2)).toBe('203.0.113.5');
    expect(clientIp(r({ 'x-fm-forwarded-for': '203.0.113.5', 'x-forwarded-for': '10.0.0.1' }), 3)).toBe('203.0.113.5');
  });
  it('TRUST_PROXY: 0 to 5; unset is 1 on Vercel, else 0; anything else is reported', () => {
    expect(readEnv({}).trustProxy).toBe(0);
    expect(readEnv({ VERCEL: '1' }).trustProxy).toBe(1);
    expect(readEnv({ TRUST_PROXY: '2' }).trustProxy).toBe(2);
    expect(readEnv({ TRUST_PROXY: '0', VERCEL: '1' }).trustProxy).toBe(0);
    for (const bad of ['6', '-1', '1.5', 'yes']) {
      const e = readEnv({ TRUST_PROXY: bad });
      expect(e.trustProxy).toBe(0);
      expect(e.problems.join(' ')).toMatch(/TRUST_PROXY/);
    }
  });
  it('changing the left of X-Forwarded-For on every call does not reset a route\'s limit', async () => {
    const at = `rot-${Math.random()}`;
    const rotate = (i: number) =>
      say(new Request('http://app.test/api/say', { method: 'POST', headers: { 'content-type': 'application/json', 'x-fm-forwarded-for': `203.0.113.${i % 250}`, 'x-forwarded-for': at }, body: JSON.stringify({ text: 'नमस्ते', lang: 'hi' }) }));
    for (let i = 0; i < RATE_LIMIT_DEFAULTS.say; i++) expect((await rotate(i)).status).not.toBe(429);
    expect((await rotate(999)).status).toBe(429);
  });
});
