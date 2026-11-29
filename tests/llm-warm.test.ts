import { beforeEach, describe, expect, it } from 'vitest';
import { ACK_IDS, WARM_AGAIN_MS, isAckId, resetWarmed, warmModel } from '../lib/llm';

/** lib/llm.ts: the browser's side of the model contract (C3 ack ids) and the fire-and-forget warm-up. */

beforeEach(() => resetWarmed());

describe('warmModel', () => {
  it('posts the form and language once, with no sentence, and again only after the window', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const send = async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return Response.json({ warmed: true });
    };
    await warmModel('income-certificate', 'hi', { fetch: send, now: 1000 });
    await warmModel('income-certificate', 'hi', { fetch: send, now: 2000 });
    await warmModel('income-certificate', 'gu', { fetch: send, now: 2000 });
    await warmModel('income-certificate', 'hi', { fetch: send, now: 1000 + WARM_AGAIN_MS });
    expect(calls).toEqual([
      { url: '/api/interpret', body: { warm: true, ctx: { lang: 'hi', skillId: 'income-certificate' } } },
      { url: '/api/interpret', body: { warm: true, ctx: { lang: 'gu', skillId: 'income-certificate' } } },
      { url: '/api/interpret', body: { warm: true, ctx: { lang: 'hi', skillId: 'income-certificate' } } },
    ]);
  });
  it('never throws or rejects, whatever the network does', async () => {
    await expect(warmModel(null, 'en', { fetch: async () => { throw new TypeError('offline'); } })).resolves.toBeUndefined();
    await expect(warmModel('x', 'en', { fetch: () => { throw new Error('sync'); } })).resolves.toBeUndefined();
    await expect(warmModel('y', 'en', { fetch: async () => Response.json({ error: 'rate_limited' }, { status: 429 }) })).resolves.toBeUndefined();
  });
});

describe('acknowledgement ids', () => {
  it('knows the five acknowledgement ids', () => {
    expect(ACK_IDS).toEqual(['ok', 'thanks', 'got_it', 'noted', 'good']);
    expect(isAckId('got_it')).toBe(true);
    expect(isAckId('Got it.')).toBe(false);
    expect(isAckId('one_moment')).toBe(false);
  });
});
