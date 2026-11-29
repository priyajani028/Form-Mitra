import { describe, expect, it } from 'vitest';
import { TurnLog, formatTurn, summarize } from '../lib/turnlog';
import { timed } from '../lib/server';

const LINE = /^\[turn\] (server|browser|typed)( [a-z_]+=(–|\d+ms)(\((local|llm|clip|server|cache|browser)\))?)+$/;

describe('turn timings', () => {
  it('splits a spoken turn into its stages', () => {
    const r = summarize({ start: 2225, heard: { speechEnd: 1000, eos: 1800, stt: 2220, via: 'server' }, interpret: 2228, interpretVia: 'local', audio: 2838, audioVia: 'server' }, 1);
    expect(r).toEqual({ at: 1, input: 'server', waitMs: 800, sttMs: 420, interpretMs: 3, interpretVia: 'local', ttsFirstMs: 610, audioVia: 'server', totalMs: 1838 });
    expect(formatTurn(r)).toBe('[turn] server wait=800ms stt=420ms interpret=3ms(local) tts_first=610ms(server) total=1838ms');
  });
  it('times a typed or tapped turn from the moment of input', () => {
    const r = summarize({ start: 100, interpret: 102, interpretVia: 'local', audio: 110, audioVia: 'cache' });
    expect(r).toMatchObject({ input: 'typed', waitMs: undefined, sttMs: undefined, interpretMs: 2, ttsFirstMs: 8, totalMs: 10 });
    expect(formatTurn(r)).toBe('[turn] typed interpret=2ms(local) tts_first=8ms(cache) total=10ms');
  });
  it('shows a reply that never sounded, and browser turns without a wait', () => {
    const r = summarize({ start: 10, heard: { eos: 5, stt: 9, via: 'browser' }, interpret: 11, interpretVia: 'llm' });
    expect(formatTurn(r)).toBe('[turn] browser stt=4ms interpret=1ms(llm) tts_first=– total=–');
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
    const turn = log.begin();
    log.markAudio(turn, 'server'); // not interpreted yet: ignored
    log.markInterpret(turn, 'local');
    log.markAudio(turn, 'server');
    log.markAudio(turn, 'browser');
    log.settle(turn);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(LINE);
    expect(log.recent()[0].audioVia).toBe('server');
  });
  it('records a turn whose reply never sounded, and drops one never interpreted', () => {
    const { log, lines } = make();
    log.settle(log.begin());
    expect(lines).toHaveLength(0);
    const t = log.begin();
    log.markInterpret(t, 'llm');
    log.settle(t);
    expect(log.recent()[0]).toMatchObject({ interpretVia: 'llm', ttsFirstMs: undefined });
  });
  it('keeps only the latest turns and tells subscribers', () => {
    const { log } = make();
    let calls = 0;
    const off = log.subscribe(() => calls++);
    for (let i = 0; i < 5; i++) {
      const t = log.begin();
      log.markInterpret(t, 'local');
      log.markAudio(t, 'clip');
    }
    off();
    const t = log.begin();
    log.markInterpret(t, 'local');
    log.settle(t);
    expect(log.recent()).toHaveLength(3);
    expect(calls).toBe(5);
  });
  it('never lets an older turn mark a newer one', () => {
    const { log } = make();
    const old = log.begin();
    const now = log.begin();
    log.markInterpret(now, 'local');
    log.markAudio(old, 'server');
    expect(log.recent()).toHaveLength(0);
    expect(log.current()).toBe(now);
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
