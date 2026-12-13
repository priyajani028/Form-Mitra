import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BREAKER_FAILURES, BREAKER_PAUSE_MS, Breaker, breakers } from '../lib/breaker';
import { localInterpret } from '../lib/intents';
import { expectsYesNo, newSession, skillOf, step } from '../lib/engine';
import { getSkill } from '../lib/skills';
import { interpretTurn, prepareTurn, type ModelDeps, type ModelReply, type TurnResult } from '../lib/turn';
import type { Session } from '../lib/types';

/**
 * Skipping a service that hangs (lib/breaker.ts): after two failures in a row the fallback is used at once for two minutes,
 * then the service is tried again. The clock is a number here, so nothing really waits.
 */

let clock = 0;
const fresh = () => new Breaker({ now: () => clock });

beforeEach(() => {
  clock = 1_000_000;
});

describe('the switch', () => {
  it('is used until two failures in a row, then skipped', () => {
    expect(BREAKER_FAILURES).toBe(2);
    expect(BREAKER_PAUSE_MS).toBe(120_000);
    const b = fresh();
    expect(b.allow()).toBe(true);
    b.report(false);
    expect(b.allow()).toBe(true);
    b.report(false);
    expect(b.allow()).toBe(false);
  });

  it('starts counting again after any answer', () => {
    const b = fresh();
    b.report(false);
    b.report(true);
    b.report(false);
    expect(b.allow()).toBe(true);
    b.report(false);
    expect(b.allow()).toBe(false);
  });

  it('is tried once after the pause: an answer brings it back, one more failure skips it for another pause', () => {
    const b = fresh();
    b.report(false);
    b.report(false);
    clock += BREAKER_PAUSE_MS - 1;
    expect(b.allow()).toBe(false);
    clock += 1;
    expect(b.allow()).toBe(true);
    // The retry fails: skipped again at once, for a full pause from now.
    b.report(false);
    expect(b.allow()).toBe(false);
    clock += BREAKER_PAUSE_MS - 1;
    expect(b.allow()).toBe(false);
    clock += 1;
    expect(b.allow()).toBe(true);
    // The retry answers: back in use, and it takes two new failures to skip it again.
    b.report(true);
    expect(b.allow()).toBe(true);
    b.report(false);
    expect(b.allow()).toBe(true);
    b.report(false);
    expect(b.allow()).toBe(false);
  });

  it('does not lengthen the pause for a late failure of a call sent before it, and an answer ends it', () => {
    const b = fresh();
    b.report(false);
    b.report(false);
    clock += 60_000;
    b.report(false);
    clock += 60_000;
    expect(b.allow()).toBe(true);
    const c = fresh();
    c.report(false);
    c.report(false);
    c.report(true);
    expect(c.allow()).toBe(true);
  });

  it('keeps each service apart', () => {
    for (const b of Object.values(breakers)) b.reset();
    breakers.llm.report(false);
    breakers.llm.report(false);
    breakers.tts.report(false);
    expect(breakers.llm.allow()).toBe(false);
    expect(breakers.stt.allow()).toBe(true);
    expect(breakers.tts.allow()).toBe(true);
    breakers.stt.report(false);
    breakers.stt.report(false);
    expect(breakers.stt.allow()).toBe(false);
    expect(breakers.tts.allow()).toBe(true);
    for (const b of Object.values(breakers)) b.reset();
    expect(Object.values(breakers).every((b) => b.allow())).toBe(true);
  });
});

/* ------------------------------ the model ------------------------------ */

const ctxOf = (s: Session) => ({ step: s.step, expectYesNo: expectsYesNo(s), inField: s.step === 'FIELDS' && s.awaiting === 'value', skill: skillOf(s) });
const run = (s: Session, ...lines: string[]): Session => lines.reduce((acc, l) => step(acc, localInterpret(l, ctxOf(acc))).session, s);
const gates = getSkill('birth-cert-name-correction')!.gates.map((g) => (g.pass ? 'yes' : 'no'));
const atName = () => run(newSession('en'), 'birth certificate name change', 'yes', ...gates, 'yes', 'B 2019 04821', 'yes');

const NONE: ModelReply = { intent: 'unknown', value: '', fields: {}, docs: {}, service: '', choices: [], faq: '', answer: '', sources: [], ack: '', confidence: 0 };
const TIMEOUT = 6_000;

/** A fake /api/interpret that hangs (never answers until the browser gives up), or answers as told. */
function model(b: Breaker) {
  const srv = { calls: 0, mode: 'hang' as 'hang' | 'ok' | 'error' | 502 | 429 | 'unfit' };
  const deps: ModelDeps = {
    enabled: true,
    timeoutMs: TIMEOUT,
    breaker: b,
    fetch: async (_url, init) => {
      srv.calls++;
      if (srv.mode === 'error') throw new TypeError('fetch failed');
      if (srv.mode === 502 || srv.mode === 429) return Response.json({ error: 'x' }, { status: srv.mode });
      if (srv.mode === 'unfit') return Response.json({ ...NONE, intent: 'made_up', confidence: 0.99 });
      if (srv.mode === 'ok') return Response.json({ ...NONE, intent: 'value', value: 'Aarav Patel', confidence: 0.95 });
      return new Promise((_ok, fail) => init.signal?.addEventListener('abort', () => fail(new DOMException('aborted', 'AbortError'))));
    },
  };
  return { srv, deps };
}

/** One turn, with how long it waited on the fake timers. */
async function timedTurn(deps: ModelDeps): Promise<TurnResult & { waited: number; local: string }> {
  const s = atName();
  const p = prepareTurn(s, 'Aarav Patel', { source: 'voice' });
  expect(p.fast).toBe(false);
  let r: TurnResult | undefined;
  void interpretTurn(s, p, deps).then((x) => (r = x));
  let waited = 0;
  await vi.advanceTimersByTimeAsync(0);
  while (!r && waited < 60_000) {
    await vi.advanceTimersByTimeAsync(100);
    waited += 100;
  }
  if (!r) throw new Error('the turn never ended');
  // The offline reading carries the turn: the engine reads the name back.
  expect(step(s, r.interp).session.pending).toBe('Aarav Patel');
  return { ...r, waited, local: p.local.intent };
}

describe('a model that hangs', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
  afterEach(() => vi.useRealTimers());

  it('waits the full timeout on the first two turns, then goes straight to the offline reading with no call', async () => {
    const b = fresh();
    const { srv, deps } = model(b);
    const one = await timedTurn(deps);
    expect(one).toMatchObject({ via: 'local', reason: 'timeout' });
    expect(one.waited).toBeGreaterThanOrEqual(TIMEOUT);
    const two = await timedTurn(deps);
    expect(two).toMatchObject({ via: 'local', reason: 'timeout' });
    expect(two.waited).toBeGreaterThanOrEqual(TIMEOUT);
    expect(srv.calls).toBe(2);
    // The third turn: no call, no wait, the offline reading, and the turn log says the model was skipped.
    const three = await timedTurn(deps);
    expect(three).toMatchObject({ via: 'local', reason: 'skipped' });
    expect(three.interp.intent).toBe(three.local);
    expect(three.waited).toBe(0);
    expect(srv.calls).toBe(2);
  });

  it('calls the model again after the pause: still hanging skips it again, an answer brings it back', async () => {
    const b = fresh();
    const { srv, deps } = model(b);
    await timedTurn(deps);
    await timedTurn(deps);
    clock += BREAKER_PAUSE_MS - 1_000;
    expect((await timedTurn(deps)).reason).toBe('skipped');
    clock += 1_000;
    // The retry: called once, still hangs, waited out.
    const retry = await timedTurn(deps);
    expect(retry).toMatchObject({ reason: 'timeout' });
    expect(retry.waited).toBeGreaterThanOrEqual(TIMEOUT);
    expect(srv.calls).toBe(3);
    expect((await timedTurn(deps)).reason).toBe('skipped');
    expect(srv.calls).toBe(3);
    // Another pause, and now the model answers: it is back, and its label is used on the following turns.
    clock += BREAKER_PAUSE_MS;
    srv.mode = 'ok';
    const back = await timedTurn(deps);
    expect(back).toMatchObject({ via: 'llm', waited: 0 });
    expect((await timedTurn(deps)).via).toBe('llm');
    expect(srv.calls).toBe(5);
  });

  it('counts no connection and server errors, but not a refused request or a reply that is not usable', async () => {
    for (const mode of ['error', 502] as const) {
      const { srv, deps } = model(fresh());
      srv.mode = mode;
      await timedTurn(deps);
      await timedTurn(deps);
      expect((await timedTurn(deps)).reason, String(mode)).toBe('skipped');
      expect(srv.calls).toBe(2);
    }
    for (const [mode, why] of [[429, 'http'], ['unfit', 'bad_reply']] as const) {
      const { srv, deps } = model(fresh());
      srv.mode = mode;
      for (let i = 0; i < 3; i++) expect((await timedTurn(deps)).reason, String(mode)).toBe(why);
      expect(srv.calls).toBe(3);
    }
  });

  it('is not skipped without a switch (the screen passes one; other callers call the model every time)', async () => {
    const { srv, deps } = model(fresh());
    const plain: ModelDeps = { ...deps, breaker: undefined };
    for (let i = 0; i < 3; i++) expect((await timedTurn(plain)).reason).toBe('timeout');
    expect(srv.calls).toBe(3);
  });
});
