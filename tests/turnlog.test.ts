import { describe, expect, it } from 'vitest';
import { TurnLog, formatCounts, formatTurn, summarize } from '../lib/turnlog';
import { timed } from '../lib/server';

const LINE = /^\[turn\] (server|browser|typed)( step=[a-z_]+)?( [a-z_]+=(–|\d+ms)(\(((fast|llm|local)(:[a-z_]+)?|clip|server|cache|browser)\))?)+$/;

describe('turn timings', () => {
  it('splits a spoken turn into its stages, with its path and reason', () => {
    const r = summarize({ start: 2225, step: 'gate', heard: { speechEnd: 1000, eos: 1800, stt: 2220, via: 'server' }, interpret: 2228, via: 'fast', reason: 'yes_no', audio: 2838, audioVia: 'server' }, 1);
    expect(r).toEqual({ at: 1, input: 'server', step: 'gate', waitMs: 800, sttMs: 420, interpretMs: 3, via: 'fast', reason: 'yes_no', holdMs: undefined, ttsFirstMs: 610, audioVia: 'server', totalMs: 1838 });
    expect(formatTurn(r)).toBe('[turn] server step=gate wait=800ms stt=420ms interpret=3ms(fast:yes_no) tts_first=610ms(server) total=1838ms');
  });
  it('times a typed or tapped turn from the moment of input', () => {
    const r = summarize({ start: 100, interpret: 102, via: 'fast', reason: 'tap', audio: 110, audioVia: 'cache' });
    expect(r).toMatchObject({ input: 'typed', waitMs: undefined, sttMs: undefined, interpretMs: 2, ttsFirstMs: 8, totalMs: 10 });
    expect(formatTurn(r)).toBe('[turn] typed interpret=2ms(fast:tap) tts_first=8ms(cache) total=10ms');
  });
  it('shows a reply that never sounded, and browser turns without a wait', () => {
    const r = summarize({ start: 10, heard: { eos: 5, stt: 9, via: 'browser' }, interpret: 11, via: 'llm', reason: 'name' });
    expect(formatTurn(r)).toBe('[turn] browser stt=4ms interpret=1ms(llm:name) tts_first=– total=–');
  });
  it('times the holding line said while the model works, from the end of speech', () => {
    const r = summarize({ start: 1200, heard: { speechEnd: 1000, eos: 1100, stt: 1190, via: 'server' }, interpret: 3000, via: 'llm', reason: 'name', hold: 1900, holdVia: 'cache', audio: 3300, audioVia: 'cache' });
    expect(r).toMatchObject({ holdMs: 900, totalMs: 2300 });
    expect(formatTurn(r)).toBe('[turn] server wait=100ms stt=90ms interpret=1800ms(llm:name) hold=900ms tts_first=300ms(cache) total=2300ms');
  });
  it('says why the offline rules answered a turn the model was needed for', () => {
    expect(formatTurn(summarize({ start: 0, interpret: 7001, via: 'local', reason: 'timeout' }))).toContain('interpret=7001ms(local:timeout)');
  });
});

describe('turn log', () => {
  const make = () => {
    let t = 0;
    const lines: string[] = [];
    const log = new TurnLog({ now: () => (t += 5), log: (l) => lines.push(l), keep: 3 });
    return { log, lines };
  };
  it('logs one line per turn at the first sound, and only once', () => {
    const { log, lines } = make();
    const turn = log.begin(undefined, 'rb_name');
    log.markAudio(turn, 'server'); // not interpreted yet: ignored
    log.markInterpret(turn, 'fast', 'yes_no');
    log.markAudio(turn, 'server');
    log.markAudio(turn, 'browser');
    log.settle(turn);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(LINE);
    expect(log.recent()[0]).toMatchObject({ audioVia: 'server', step: 'rb_name', via: 'fast', reason: 'yes_no' });
  });
  it('records a turn whose reply never sounded, and drops one never interpreted', () => {
    const { log, lines } = make();
    log.settle(log.begin());
    expect(lines).toHaveLength(0);
    const t = log.begin();
    log.markInterpret(t, 'llm', 'name');
    log.settle(t);
    expect(log.recent()[0]).toMatchObject({ via: 'llm', ttsFirstMs: undefined });
  });
  it('keeps the holding line apart from the reply, once, and never after the reply sounded', () => {
    const { log, lines } = make();
    const t = log.begin();
    log.markHold(t, 'cache');
    log.markHold(t, 'server');
    log.markInterpret(t, 'llm', 'question');
    log.markAudio(t, 'cache');
    expect(log.recent()[0]).toMatchObject({ holdMs: 5, ttsFirstMs: 5, totalMs: 15 });
    expect(lines[0]).toMatch(LINE);
    const late = log.begin();
    log.markInterpret(late, 'llm', 'name');
    log.markAudio(late, 'server');
    log.markHold(late, 'cache');
    expect(log.recent()[1].holdMs).toBeUndefined();
  });
  it('counts the paths for the whole visit, beyond the turns it keeps', () => {
    const { log } = make();
    const vias = ['fast', 'llm', 'llm', 'local', 'llm'] as const;
    for (const v of vias) {
      const t = log.begin();
      log.markInterpret(t, v, 'x');
      log.settle(t);
    }
    expect(log.recent()).toHaveLength(3);
    expect(log.totals()).toEqual({ fast: 1, llm: 3, local: 1 });
    expect(formatCounts(log.totals())).toBe('fast 1 · llm 3 · local 1 (60% llm)');
    expect(formatCounts({ fast: 0, llm: 0, local: 0 })).toBe('fast 0 · llm 0 · local 0');
  });
  it('keeps only the latest turns and tells subscribers', () => {
    const { log } = make();
    let calls = 0;
    const off = log.subscribe(() => calls++);
    for (let i = 0; i < 5; i++) {
      const t = log.begin();
      log.markInterpret(t, 'fast', 'yes_no');
      log.markAudio(t, 'clip');
    }
    off();
    const t = log.begin();
    log.markInterpret(t, 'fast', 'yes_no');
    log.settle(t);
    expect(log.recent()).toHaveLength(3);
    expect(calls).toBe(5);
  });
  it('never lets an older turn mark a newer one', () => {
    const { log } = make();
    const old = log.begin();
    const now = log.begin();
    log.markInterpret(now, 'fast', 'yes_no');
    log.markAudio(old, 'server');
    expect(log.recent()).toHaveLength(0);
    expect(log.current()).toBe(now);
  });
  it('holds codes and numbers only', () => {
    const { log, lines } = make();
    const t = log.begin({ eos: 1, stt: 2, via: 'browser' }, 'name');
    log.markInterpret(t, 'llm', 'name');
    log.markAudio(t, 'server');
    for (const v of Object.values(log.recent()[0])) expect(['number', 'string', 'undefined']).toContain(typeof v);
    expect(lines[0]).toMatch(LINE);
  });
});

describe('server route timing', () => {
  it('logs route, status and duration only', async () => {
    const lines: string[] = [];
    const h = timed('say', async () => Response.json({ audio: 'secret audio' }, { status: 200 }), (l) => lines.push(l));
    await h(new Request('http://x/api/say', { method: 'POST', body: '{"text":"private words"}' }));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^\[api\] say 200 \d+ms$/);
  });
  it('logs 500 when the handler throws, and still throws', async () => {
    const lines: string[] = [];
    const h = timed('stt', async () => { throw new Error('boom'); }, (l) => lines.push(l));
    await expect(h(new Request('http://x/api/stt', { method: 'POST' }))).rejects.toThrow('boom');
    expect(lines[0]).toMatch(/^\[api\] stt 500 \d+ms$/);
  });
});
