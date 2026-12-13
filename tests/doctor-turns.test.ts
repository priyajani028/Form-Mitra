import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { mockAnthropicFetch } from '../lib/adapters/anthropic';
import { CASE_SETS, COMPARE_CASES, DEFAULT_CONFIGS, HARD_CASES, TURNS, parseConfigs, runTurns, scoreCase, type LabelledCase } from '../scripts/doctor-turns';
import { maskPrivateNumbers } from '../lib/privacy';
import { sanitize } from '../lib/adapters/sanitize';

/** `npm run doctor -- --turns`, run here against a fake network: it uses the app's own adapter and never prints a key. */

const noExtra = { intent: '', faq: '', sources: [], answer: '' };
const blank = { intent: 'unknown', value: '', fields: [], docs: [], service: '', choices: [], faq: '', sources: [], answer: '', ack: '', extra: noExtra, confidence: 0.9 };
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v ?? '');

/** The reply a perfect model would give for a labelled case, in Claude's list shape. */
function perfect(c: LabelledCase) {
  const e = c.expect;
  const intent = first(e.intent);
  const change = intent === 'change' && e.field ? [{ id: e.field, value: e.changeValue ?? '' }] : [];
  return {
    ...blank,
    intent,
    value: first(e.value),
    fields: [...(e.fields ?? []).map((id) => ({ id, value: 'एक लाख बीस हजार' })), ...change],
    docs: Object.entries(e.docs ?? {}).map(([id, has]) => ({ id, has })),
    service: e.service ?? e.pick ?? '',
    choices: e.choices ?? [],
    faq: first(e.faq),
    extra: e.extra ? { ...noExtra, intent: e.extra[0] } : noExtra,
  };
}

/** A fake Messages API for the compare: answers each labelled sentence with `answer(case)`, and warm-ups with a cache write. */
function compareApi(answer: (c: LabelledCase) => unknown) {
  const bodies: { model: string; thinking?: unknown; max_tokens: number; content: string }[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { model: string; thinking?: unknown; max_tokens: number; messages: { content: string }[] };
    const content = body.messages[0].content;
    bodies.push({ model: body.model, thinking: body.thinking, max_tokens: body.max_tokens, content });
    if (content.startsWith('Warm-up')) return mockAnthropicFetch('', 'max_tokens', { cache_creation_input_tokens: 3000 })(url, init);
    const c = CASE_SETS.all.find((x) => content.endsWith(`Person said: ${maskPrivateNumbers(x.said).text}`))!;
    return mockAnthropicFetch(answer(c), 'end_turn', { cache_read_input_tokens: 2500, output_tokens: 80 })(url, init);
  });
  return bodies;
}

afterEach(() => vi.unstubAllGlobals());

describe('doctor --turns', () => {
  it('sends a dozen dummy sentences in three languages through the real adapter and reports cache reads', async () => {
    const seen = new Set<string>();
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { system: { text: string }[] };
      const prefix = body.system[0].text;
      const read = seen.has(prefix) ? 2000 : 0;
      seen.add(prefix);
      return mockAnthropicFetch({ ...blank, intent: 'value', value: 'Aarav' }, 'end_turn', { cache_read_input_tokens: read, cache_creation_input_tokens: read ? 0 : 2000 })(url, init);
    });
    const lines: string[] = [];
    const failed = await runTurns({ LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'doctor-secret-key' }, { log: (l) => lines.push(l) });
    expect(failed).toBe(0);
    expect(TURNS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(TURNS.map((c) => c.ctx.lang))).toEqual(new Set(['gu', 'hi', 'en']));
    const out = lines.join('\n');
    expect(out.match(/ OK /g)).toHaveLength(TURNS.length);
    expect(out).toMatch(/cache_read=2000/);
    expect(out).toMatch(/turn\(s\) read the instruction from the prompt cache/);
    expect(out).not.toContain('doctor-secret-key');
    // Answers and acknowledgements are shown as word counts unless asked for.
    expect(out).not.toMatch(/answer="/);
  });
  it('is reachable from npm run doctor', () => {
    const doctor = readFileSync(new URL('../scripts/check-keys.mjs', import.meta.url), 'utf8');
    expect(doctor).toContain("process.argv.includes('--turns')");
    expect(doctor).toContain('./doctor-turns.ts');
  });
});

describe('doctor --turns --compare', () => {
  it('has about 25 labelled dummy turns in three languages, each scored correct against a perfect reply', () => {
    expect(COMPARE_CASES.length).toBeGreaterThanOrEqual(24);
    expect(new Set(COMPARE_CASES.map((c) => c.ctx.lang))).toEqual(new Set(['gu', 'hi', 'en']));
    expect(new Set(COMPARE_CASES.map((c) => c.id)).size).toBe(COMPARE_CASES.length);
    for (const c of COMPARE_CASES) {
      const p = perfect(c);
      // sanitize() reads maps; the Claude adapter turns its lists into maps first.
      const asMaps = { ...p, fields: Object.fromEntries(p.fields.map((f) => [f.id, f.value])), docs: Object.fromEntries(p.docs.map((d) => [d.id, d.has])) };
      expect(scoreCase(c, sanitize(asMaps, c.ctx)), c.id).toEqual([]);
    }
  });
  it('names what a wrong reply got wrong', () => {
    const c = COMPARE_CASES.find((x) => x.id === 'gu-mixed')!;
    expect(scoreCase(c, sanitize({ ...blank, intent: 'value', value: 'આરવ' }, c.ctx))).toEqual(['value=આરવ (want આરવ પટેલ)', 'extra=- (want why|question)']);
    expect(scoreCase(c, null)).toEqual(['no usable reply']);
  });
  it('parses configurations, with model aliases and a smart model', () => {
    expect(parseConfigs('haiku:off:low, sonnet:adaptive:medium ,haiku:off:low+sonnet,claude-x')).toEqual([
      { model: 'claude-haiku-5-5', thinking: 'off', effort: 'low', smart: '' },
      { model: 'claude-sonnet-5-5', thinking: 'adaptive', effort: 'medium', smart: '' },
      { model: 'claude-haiku-5-5', thinking: 'off', effort: 'low', smart: 'claude-sonnet-5-5' },
      { model: 'claude-x', thinking: 'adaptive', effort: 'low', smart: '' },
    ]);
    expect(() => parseConfigs('haiku:enabled')).toThrow(/thinking/);
    expect(() => parseConfigs('haiku:off:max')).toThrow(/effort/);
  });
  it('warms, runs every configuration on every case, and prints accuracy, times and tokens side by side', async () => {
    const bodies = compareApi(perfect);
    const lines: string[] = [];
    const failed = await runTurns({ ANTHROPIC_API_KEY: 'doctor-secret-key', LLM_PROVIDER: 'none' }, { compare: true, log: (l) => lines.push(l) });
    expect(failed).toBe(0);
    const out = lines.join('\n');
    const turns = bodies.filter((b) => !b.content.startsWith('Warm-up'));
    expect(turns).toHaveLength(COMPARE_CASES.length * DEFAULT_CONFIGS.length);
    // Each configuration sends its own settings: Haiku without thinking gets "disabled", Sonnet without thinking "between_tools".
    expect(bodies.some((b) => b.model === 'claude-haiku-5-5' && JSON.stringify(b.thinking) === '{"type":"disabled"}')).toBe(true);
    expect(bodies.some((b) => b.model === 'claude-sonnet-5-5' && JSON.stringify(b.thinking) === '{"type":"between_tools"}')).toBe(true);
    expect(bodies.filter((b) => b.content.startsWith('Warm-up')).every((b) => b.max_tokens === 1)).toBe(true);
    expect(out).toMatch(/OK {4}warm-up haiku\/adaptive\/low: \d+ instruction\(s\)/);
    for (const label of ['haiku/adaptive/low', 'haiku/off/low', 'sonnet/adaptive/low', 'sonnet/off/low', 'haiku/off/low+sonnet']) {
      expect(out).toMatch(new RegExp(`\\n  ${label.replace(/[/+]/g, '\\$&')} +${COMPARE_CASES.length}/${COMPARE_CASES.length} 100%`));
    }
    expect(out).toContain('configuration');
    expect(out).toContain('p90');
    expect(out).not.toContain('missed:');
    expect(out).not.toContain('doctor-secret-key');
    // The tiered setup sends some turns, not all, to the smart model.
    const tiered = out.split('\n').find((l) => l.trimStart().startsWith('haiku/off/low+sonnet '))!;
    const [smart, of] = tiered.trim().split(/\s+/).at(-2)!.split('/').map(Number);
    expect(smart).toBeGreaterThan(0);
    expect(smart).toBeLessThan(of);
  });
  it('keeps only the configurations matching --model and --thinking, and lists each miss', async () => {
    const bodies = compareApi(() => ({ ...blank, intent: 'unknown' }));
    const lines: string[] = [];
    await runTurns({ ANTHROPIC_API_KEY: 'k' }, { compare: true, model: 'haiku', thinking: 'off', warm: false, log: (l) => lines.push(l) });
    expect(new Set(bodies.map((b) => b.model))).toEqual(new Set(['claude-haiku-5-5', 'claude-sonnet-5-5']));
    expect(bodies.some((b) => b.content.startsWith('Warm-up'))).toBe(false);
    const out = lines.join('\n');
    expect(out).toContain('Configurations: haiku/off/low  haiku/off/low+sonnet');
    expect(out).toContain(`0/${COMPARE_CASES.length} 0%`);
    expect(out).toContain('haiku/off/low missed:');
    expect(out).toContain('[gu-request] intent=unknown (want service); service=- (want birth-cert-name-correction)');
  });
  it('rejects a bad --thinking or --effort before calling anything', async () => {
    const bodies = compareApi(perfect);
    const lines: string[] = [];
    expect(await runTurns({ ANTHROPIC_API_KEY: 'k' }, { thinking: 'enabled', log: (l) => lines.push(l) })).toBe(1);
    expect(await runTurns({ ANTHROPIC_API_KEY: 'k' }, { compare: true, effort: 'max', log: (l) => lines.push(l) })).toBe(1);
    expect(bodies).toHaveLength(0);
    expect(lines.join('\n')).toContain('--thinking must be off or adaptive');
  });
  it('sends the plain run with the Claude flags given, whatever LLM_PROVIDER says', async () => {
    const bodies = compareApi(perfect);
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      bodies.push({ model: body.model, thinking: body.thinking, max_tokens: body.max_tokens, content: body.messages[0].content });
      return mockAnthropicFetch({ ...blank, intent: 'value' })(url, init);
    });
    const lines: string[] = [];
    expect(await runTurns({ ANTHROPIC_API_KEY: 'k', LLM_PROVIDER: 'gemini' }, { model: 'sonnet', thinking: 'off', log: (l) => lines.push(l) })).toBe(0);
    expect(bodies).toHaveLength(TURNS.length);
    expect(bodies.every((b) => b.model === 'claude-sonnet-5-5' && JSON.stringify(b.thinking) === '{"type":"between_tools"}')).toBe(true);
    expect(lines[0]).toContain('claude-sonnet-5-5, thinking off, effort low, cache 1h');
  });
  it('passes the flags from npm run doctor', () => {
    const doctor = readFileSync(new URL('../scripts/check-keys.mjs', import.meta.url), 'utf8');
    for (const flag of ['--model', '--thinking', '--effort', '--smart', '--compare', '--configs', '--repeat', '--no-warm']) expect(doctor).toContain(`'${flag}'`);
  });
});

describe('doctor --turns --compare --set hard --show-answers', () => {
  const asMaps = (p: ReturnType<typeof perfect>) => ({ ...p, fields: Object.fromEntries(p.fields.map((f) => [f.id, f.value])), docs: Object.fromEntries(p.docs.map((d) => [d.id, d.has])) });
  it('has about 30 messy labelled turns in Gujarati, Hindi, English and Hinglish, each correct against a perfect reply', () => {
    expect(HARD_CASES.length).toBeGreaterThanOrEqual(30);
    expect(new Set(HARD_CASES.map((c) => c.ctx.lang))).toEqual(new Set(['gu', 'hi', 'en']));
    // Hinglish: a Hindi session with a sentence in Latin script.
    expect(HARD_CASES.some((c) => c.ctx.lang === 'hi' && /^[\x20-\x7e]+$/.test(c.said))).toBe(true);
    expect(new Set(CASE_SETS.all.map((c) => c.id)).size).toBe(CASE_SETS.all.length);
    for (const c of HARD_CASES) expect(scoreCase(c, sanitize(asMaps(perfect(c)), c.ctx)), c.id).toEqual([]);
  });
  it('scores a request that may fit several forms, and value alternatives', () => {
    const naam = HARD_CASES.find((x) => x.id === 'h-hinglish-naam-galat')!;
    expect(scoreCase(naam, sanitize({ ...blank, intent: 'service', choices: ['birth-cert-name-correction', 'birth-certificate-copy'] }, naam.ctx))).toEqual([]);
    expect(scoreCase(naam, sanitize({ ...blank, intent: 'service', service: 'income-certificate' }, naam.ctx))).toEqual(['neither service nor choices hold birth-cert-name-correction']);
    const date = HARD_CASES.find((x) => x.id === 'h-hinglish-date')!;
    expect(scoreCase(date, sanitize({ ...blank, intent: 'value', value: '15 August 2019' }, date.ctx))).toEqual([]);
    expect(scoreCase(date, sanitize({ ...blank, intent: 'value', value: 'Pandar August two thousand nineteen' }, date.ctx))).toEqual([]);
  });
  it('runs the hard set, prints answers and ack ids setup by setup, and counts what the guards dropped and why', async () => {
    compareApi((c) => {
      if (c.id === 'h-en-free') return { ...blank, intent: 'question', faq: 'docs', sources: ['faq.docs'], answer: 'Yes, it is free.' };
      if (c.id === 'h-en-tomorrow') return { ...blank, intent: 'question', faq: 'unknown', sources: ['faq.next'], answer: 'You will get it tomorrow.' };
      const p = perfect(c);
      return { ...p, ack: p.intent === 'value' ? 'got_it' : p.intent === 'doc' ? 'noted' : '' };
    });
    const lines: string[] = [];
    await runTurns({ ANTHROPIC_API_KEY: 'k' }, { compare: true, set: 'hard', showAnswers: true, configs: 'haiku:off:low,sonnet:adaptive:low', warm: false, log: (l) => lines.push(l) });
    const out = lines.join('\n');
    expect(out).toContain(`on the hard set: ${HARD_CASES.length} labelled dummy turns`);
    expect(out).toContain(`haiku/off/low        ${HARD_CASES.length - 1}/${HARD_CASES.length}`);
    expect(out).toContain('haiku/off/low: 1 answer(s) dropped by the guards (blocked:free 1); 1 written for a question no text answers (the counter line is said); acks: got_it');
    expect(out).toContain('[h-en-free] "is it free?"');
    expect(out).toContain('haiku/off/low: question  ack=-  prepared faq.docs  dropped answer (blocked:free): "Yes, it is free."');
    expect(out).toContain('sonnet/adaptive/low: question  ack=-  prepared faq.unknown  dropped answer (faq_unknown): "You will get it tomorrow."');
    expect(out).toContain('[h-gu-dhiren] "મારા દીકરાનું નામ ધીરેન પટેલ છે"');
    expect(out).toMatch(/haiku\/off\/low: value {2}ack=got_it/);
    expect(out).toMatch(/\[h-en-regno-where\][^\n]*\n {4}haiku\/off\/low: value {2}ack=got_it {2}extra where: prepared help text/);
  });
  it('rejects an unknown set, and passes --set and --show-answers from npm run doctor', async () => {
    const lines: string[] = [];
    expect(await runTurns({ ANTHROPIC_API_KEY: 'k' }, { compare: true, set: 'toString', log: (l) => lines.push(l) })).toBe(1);
    expect(lines.join('\n')).toContain('--set must be easy, hard or all');
    const doctor = readFileSync(new URL('../scripts/check-keys.mjs', import.meta.url), 'utf8');
    for (const flag of ['--set', '--show-answers']) expect(doctor).toContain(`'${flag}'`);
  });
});
