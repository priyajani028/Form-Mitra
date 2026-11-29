import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { readEnv } from '../lib/env';
import { createInterpret } from '../lib/adapters/interpret';
import { buildSystemPrompt } from '../lib/adapters/prompt';
import { SKILLS } from '../lib/skills';
import { CLIENT_MARGIN_MS, LLM_TIMEOUT_DEFAULT_MS, clientAbortMs } from '../lib/thresholds';
import { GET as health } from '../app/api/health/route';
import type { FetchLike, InterpretContext } from '../lib/adapters/types';

const ctx: InterpretContext = { lang: 'en', step: 'FIELDS', awaiting: 'value', skillId: 'birth-cert-name-correction', fieldId: 'reg_no' };
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('model defaults', () => {
  it('uses openai/gpt-oss-20b on Groq (llama-3.1-8b-instant was retired) and keeps Gemini on flash-lite-latest', () => {
    expect(readEnv({}).groqModel).toBe('openai/gpt-oss-20b');
    expect(readEnv({}).geminiModel).toBe('gemini-flash-lite-latest');
    expect(readEnv({ GROQ_MODEL: 'qwen/qwen3.8-27b' }).groqModel).toBe('qwen/qwen3.8-27b');
  });

  it('keeps the doctor script and the README in step with lib/env.ts', () => {
    const doctor = read('scripts/check-keys.mjs');
    expect(doctor).toContain("env.GROQ_MODEL || 'openai/gpt-oss-20b'");
    expect(doctor).toContain("env.GEMINI_MODEL || 'gemini-flash-lite-latest'");
    expect(doctor).toContain("['gemini-3.5-flash-lite', '']");
    expect(doctor.match(/\b6000\b/g) ?? []).toHaveLength(1);
    expect(doctor).toContain(`llmTimeoutMs: Number(env.LLM_TIMEOUT_MS) || ${LLM_TIMEOUT_DEFAULT_MS},`);
    expect(read('README.md')).toContain('| `GROQ_API_KEY`, `GROQ_MODEL` | Groq understanding of every sentence but the fast path | `openai/gpt-oss-20b` |');
    for (const p of ['lib/env.ts', 'scripts/check-keys.mjs', 'README.md']) expect(read(p), p).not.toMatch(/\|\| 'llama-3\.1-8b-instant'/);
  });
});

describe('Groq request', () => {
  const capture = () => {
    const bodies: Record<string, unknown>[] = [];
    const f: FetchLike = async (_u, init) => {
      bodies.push(JSON.parse(String(init!.body)));
      return json({ choices: [{ message: { content: '{"intent":"value","value":"B 2019 04821","confidence":0.9}', reasoning: 'short' } }] });
    };
    return { bodies, f };
  };

  it('asks gpt-oss for JSON at temperature 0 with low reasoning effort, and reads the answer from content', async () => {
    const { bodies, f } = capture();
    const out = await createInterpret(readEnv({ LLM_PROVIDER: 'groq', GROQ_API_KEY: 'k' }), f).interpret('B 2019 04821', ctx);
    expect(out).toMatchObject({ intent: 'value', value: 'B 2019 04821', confidence: 0.9 });
    expect(bodies[0]).toMatchObject({ model: 'openai/gpt-oss-20b', temperature: 0, response_format: { type: 'json_object' }, reasoning_effort: 'low' });
    expect(bodies[0]).not.toHaveProperty('reasoning_format'); // not supported by gpt-oss on Groq
  });

  it('sends no reasoning setting to a model that does not take one', async () => {
    const { bodies, f } = capture();
    await createInterpret(readEnv({ LLM_PROVIDER: 'groq', GROQ_API_KEY: 'k', GROQ_MODEL: 'llama-3.3-70b-versatile' }), f).interpret('x', ctx);
    expect(bodies[0]).toMatchObject({ model: 'llama-3.3-70b-versatile', temperature: 0, response_format: { type: 'json_object' } });
    expect(bodies[0]).not.toHaveProperty('reasoning_effort');
  });
});

describe('the model instruction names no city', () => {
  it('describes the setting generically, whatever form is chosen', () => {
    for (const skillId of [null, ...SKILLS.map((s) => s.id)]) {
      // The first line is fixed text; the rest is built from the skill files, whose trigger words may name a place.
      const intro = buildSystemPrompt({ ...ctx, skillId, fieldId: null }).split('\n')[0];
      expect(intro).toContain('city civic centre');
      expect(intro).not.toMatch(/Ahmedabad|\bAMC\b/i);
    }
  });
});

describe('one LLM timeout, set on the server', () => {
  const withEnv = async <T>(vars: Record<string, string>, fn: () => Promise<T>): Promise<T> => {
    const old = { ...process.env };
    Object.assign(process.env, vars);
    try {
      return await fn();
    } finally {
      for (const k of Object.keys(vars)) if (old[k] === undefined) delete process.env[k];
      Object.assign(process.env, old);
    }
  };

  it('has one default, and the browser waits a little longer than the server', () => {
    expect(readEnv({}).llmTimeoutMs).toBe(LLM_TIMEOUT_DEFAULT_MS);
    expect(clientAbortMs(6000)).toBe(6000 + CLIENT_MARGIN_MS);
    expect(clientAbortMs(2500)).toBe(2500 + CLIENT_MARGIN_MS);
    expect(clientAbortMs(undefined)).toBe(LLM_TIMEOUT_DEFAULT_MS + CLIENT_MARGIN_MS);
    expect(clientAbortMs(Number.NaN)).toBe(LLM_TIMEOUT_DEFAULT_MS + CLIENT_MARGIN_MS);
    expect(clientAbortMs(-1)).toBe(LLM_TIMEOUT_DEFAULT_MS + CLIENT_MARGIN_MS);
  });

  it('is reported by /api/health, which never shows a key', async () => {
    const vars = { LLM_PROVIDER: 'groq', GROQ_API_KEY: 'health-test-key-123', SARVAM_API_KEY: 'health-test-key-456', GEMINI_API_KEY: 'health-test-key-789', LLM_TIMEOUT_MS: '2500' };
    const body = await withEnv(vars, async () => (await health()).text());
    expect(JSON.parse(body)).toMatchObject({ ok: true, llm: true, stt: true, llmTimeoutMs: 2500 });
    expect(body).not.toContain('health-test-key');
    const none = await withEnv({}, async () => JSON.parse(await (await health()).text()));
    expect(none.llmTimeoutMs).toBe(readEnv().llmTimeoutMs);
  });
});
