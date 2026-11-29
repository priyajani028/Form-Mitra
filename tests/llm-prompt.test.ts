import { describe, expect, it } from 'vitest';
import { readEnv } from '../lib/env';
import { createInterpret } from '../lib/adapters/interpret';
import { ANTHROPIC_SCHEMA, anthropicInterpret, mockAnthropicFetch } from '../lib/adapters/anthropic';
import { buildSystemPrompt, sanitize, turnMessage } from '../lib/adapters/prompt';
import { SKILLS } from '../lib/skills';
import { t } from '../lib/i18n';
import type { FetchLike, InterpretContext } from '../lib/adapters/types';
import type { Lang } from '../lib/types';

/** The LLM-first contract with the model: what is sent, what is cached, and what survives of the reply. Fake network only. */

const birth: InterpretContext = { lang: 'en', step: 'FIELDS', awaiting: 'value', skillId: 'birth-cert-name-correction', fieldId: 'correct_name' };
const env = readEnv({ LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key' });
const blank = { intent: 'unknown', value: '', fields: [], docs: [], service: '', choices: [], faq: '', sources: [], answer: '', ack: '', confidence: 0.9 };

describe('sanitize: what survives of the model\'s answer', () => {
  const q = (extra: Record<string, unknown>, ctx: Partial<InterpretContext> = birth, said = 'why is this needed?') => sanitize({ ...blank, intent: 'question', ...extra }, ctx, said)!;
  it('keeps an answer only for a question, with supplied sources, and never for an off-source question', () => {
    expect(q({ answer: 'This name goes on the new certificate.', sources: ['help.why.correct_name'] })).toMatchObject({ answer: 'This name goes on the new certificate.', sources: ['help.why.correct_name'] });
    expect(q({ intent: 'why', answer: 'This name goes on the new certificate.', sources: ['help.why.correct_name'] }).answer).not.toBe('');
    expect(q({ intent: 'value', answer: 'This name goes on the new certificate.', sources: ['help.why.correct_name'] })).toMatchObject({ answer: '', sources: [] });
    expect(q({ faq: 'unknown', answer: 'Ask the employee at the counter.', sources: ['faq.next'] })).toMatchObject({ faq: 'unknown', answer: '', sources: [] });
    expect(q({ answer: 'The fee is 20 rupees.', sources: ['faq.docs'] })).toMatchObject({ answer: '', sources: [] });
    expect(q({ answer: 'This name goes on the new certificate.', sources: ['help.why.correct_name', 'faq.unknown'] })).toMatchObject({ answer: '', sources: [] });
  });
  it('checks sources against the form and language of this request', () => {
    expect(q({ answer: 'The certificate states the yearly income.', sources: ['help.why.income'] })).toMatchObject({ answer: '' });
    expect(q({ answer: 'The certificate states the yearly income.', sources: ['help.why.income'] }, { ...birth, skillId: 'income-certificate' }).answer).not.toBe('');
    expect(q({ answer: 'This name goes on the new certificate.', sources: ['help.why.correct_name'] }, { ...birth, lang: 'hi' }).answer).toBe('');
  });
  it('keeps an acknowledgement only for an answer-like turn, and never one that repeats the person', () => {
    const v = (ack: string, intent = 'value', said = 'my son is Aarav Patel') => sanitize({ ...blank, intent, value: 'Aarav Patel', ack }, birth, said)!.ack;
    expect(v('Got it.')).toBe('Got it.');
    expect(v('Got it.', 'question')).toBe('');
    expect(v('Got it, Aarav.')).toBe('');
    expect(v('Noted.', 'doc')).toBe('Noted.');
  });
  it('keeps two or three catalogue forms as choices, only when no single form was picked', () => {
    expect(sanitize({ ...blank, intent: 'service', choices: ['birth-cert-name-correction', 'birth-certificate-copy', 'passport', 'birth-certificate-copy'] })!.choices).toEqual(['birth-cert-name-correction', 'birth-certificate-copy']);
    expect(sanitize({ ...blank, intent: 'service', choices: ['birth-certificate-copy'] })!.choices).toEqual([]);
    expect(sanitize({ ...blank, intent: 'service', service: 'income-certificate', choices: ['birth-cert-name-correction', 'birth-certificate-copy'] })!).toMatchObject({ service: 'income-certificate', choices: [] });
  });
  it('runs Gemini and Groq replies through the same guards', async () => {
    const reply = { intent: 'question', faq: 'privacy', answer: 'It is safe. We delete it in 2 days.', sources: ['faq.privacy'], ack: 'Got it.', confidence: 0.9 };
    const g: FetchLike = async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }], usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 40, cachedContentTokenCount: 800 } });
    const gem = await createInterpret(readEnv({ LLM_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' }), g).interpret('is my data safe?', birth);
    expect(gem).toMatchObject({ intent: 'question', faq: 'privacy', answer: '', sources: [], ack: '', usage: { input: 100, output: 40, cacheRead: 800 } });
    const good = { ...reply, answer: 'Your answers stay only in this browser tab and are cleared after 5 minutes without use.' };
    const q: FetchLike = async () => Response.json({ choices: [{ message: { content: JSON.stringify(good) } }], usage: { prompt_tokens: 1200, completion_tokens: 30, prompt_tokens_details: { cached_tokens: 1024 } } });
    const groq = await createInterpret(readEnv({ LLM_PROVIDER: 'groq', GROQ_API_KEY: 'k' }), q).interpret('is my data safe?', birth);
    expect(groq).toMatchObject({ answer: good.answer, sources: ['faq.privacy'], usage: { input: 176, cacheRead: 1024 } });
  });
});

/**
 * A fake Messages API that caches like the real one: a request whose system blocks end in a cache_control marker, and whose
 * prefix is at least the model's minimum (512 tokens on Claude Haiku 5.5; estimated here as 4 characters per token, which
 * undercounts real tokens), writes an entry; a later request with the same bytes reads it.
 */
function cachingApi(output: unknown = blank) {
  const entries = new Set<string>();
  const usages: { read: number; write: number }[] = [];
  const f: FetchLike = async (url, init) => {
    const body = JSON.parse(String(init?.body)) as { system?: unknown };
    const blocks = Array.isArray(body.system) ? (body.system as { text: string; cache_control?: { type: string } }[]) : [];
    const prefix = blocks.map((b) => b.text).join('');
    const tokens = Math.ceil(prefix.length / 4);
    const cacheable = blocks.at(-1)?.cache_control?.type === 'ephemeral' && tokens >= 512;
    const read = cacheable && entries.has(prefix) ? tokens : 0;
    const write = cacheable && !read ? tokens : 0;
    if (cacheable) entries.add(prefix);
    usages.push({ read, write });
    return mockAnthropicFetch(output, 'end_turn', { cache_read_input_tokens: read, cache_creation_input_tokens: write })(url, init);
  };
  return { f, usages };
}

describe('prompt caching on Claude (fake network)', () => {
  it('reads the instruction from the cache on every later turn of the same form and language', async () => {
    const api = cachingApi();
    const claude = anthropicInterpret(env, api.f);
    const first = await claude.interpret('my son is Aarav Patel', birth);
    const second = await claude.interpret('why do you need this?', { ...birth, fieldId: 'dob' });
    const third = await claude.interpret('no, the 16th', { ...birth, fieldId: 'dob', awaiting: 'confirm', readback: '15 August 2019' });
    const docs = await claude.interpret('I have the Aadhaar only', { ...birth, step: 'DOCS', fieldId: null });
    expect(first?.usage).toMatchObject({ cacheRead: 0 });
    expect(first!.usage!.cacheWrite).toBeGreaterThan(512);
    for (const r of [second, third, docs]) expect(r!.usage!.cacheRead).toBe(first!.usage!.cacheWrite);
    // Another language or another form is another instruction: written once, then read.
    const hindi = await claude.interpret('नाम आरव है', { ...birth, lang: 'hi' });
    expect(hindi?.usage).toMatchObject({ cacheRead: 0 });
    expect((await claude.interpret('क्यों?', { ...birth, lang: 'hi', fieldId: 'dob' }))!.usage!.cacheRead).toBeGreaterThan(0);
  });
  it('keeps every form\'s instruction above the 512-token minimum, in every language', () => {
    for (const skillId of [null, ...SKILLS.map((s) => s.id)]) {
      for (const lang of ['gu', 'hi', 'en'] as Lang[]) {
        // English runs near 4 characters per token, Gujarati and Hindi far fewer, so length / 4 is a safe lower bound.
        expect(buildSystemPrompt({ lang, skillId }, { lists: true }).length / 4, `${skillId} ${lang}`).toBeGreaterThan(1000);
      }
    }
  });
  it('asks for a fixed schema with the answer, its sources, the acknowledgement and the choices', () => {
    const props = (ANTHROPIC_SCHEMA as { properties: Record<string, unknown> }).properties;
    expect(Object.keys(props)).toEqual(['intent', 'value', 'fields', 'docs', 'service', 'choices', 'faq', 'sources', 'answer', 'ack', 'confidence']);
    expect(JSON.stringify(ANTHROPIC_SCHEMA)).not.toContain('birth-cert');
  });
  it('puts the step, field, value read back, forms offered and the sentence in the turn message only', () => {
    const m = turnMessage('the second one', { ...birth, step: 'WELCOME', skillId: null, fieldId: null, choices: ['birth-cert-name-correction', 'birth-certificate-copy'] });
    expect(m).toContain('Step: start');
    expect(m).toContain('Forms just offered to choose from, in order: birth-cert-name-correction, birth-certificate-copy');
    expect(turnMessage('yes', { ...birth, step: 'GATES', gateId: 'child_under_limit', fieldId: null })).toContain(t('en', 'gate.age'));
    expect(buildSystemPrompt({ lang: 'en', skillId: null })).not.toContain('birth-cert-name-correction, birth-certificate-copy');
  });
});

describe('refusals, cut-offs and failures fall back to the offline rules', () => {
  it('returns no answer at all on a refusal or a cut-off, so nothing the model wrote is used', async () => {
    const said = { ...blank, intent: 'question', answer: 'Anything.', sources: ['faq.next'] };
    expect(await anthropicInterpret(env, mockAnthropicFetch(said, 'refusal')).interpret('x', birth)).toBeNull();
    expect(await anthropicInterpret(env, mockAnthropicFetch(said, 'max_tokens')).interpret('x', birth)).toBeNull();
  });
});
