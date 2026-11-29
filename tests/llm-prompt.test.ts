import { describe, expect, it } from 'vitest';
import { readEnv } from '../lib/env';
import { createInterpret } from '../lib/adapters/interpret';
import { ANTHROPIC_SCHEMA, anthropicInterpret, mockAnthropicFetch } from '../lib/adapters/anthropic';
import { buildSystemPrompt, sanitize, systemParts, turnMessage } from '../lib/adapters/prompt';
import { sourcesFor } from '../lib/adapters/sources';
import { SKILLS } from '../lib/skills';
import { t } from '../lib/i18n';
import type { FetchLike, InterpretContext } from '../lib/adapters/types';
import type { Lang } from '../lib/types';

/** The LLM-first contract with the model: what is sent, what is cached, and what survives of the reply. Fake network only. */

const birth: InterpretContext = { lang: 'en', step: 'FIELDS', awaiting: 'value', skillId: 'birth-cert-name-correction', fieldId: 'correct_name' };
const env = readEnv({ LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'test-key' });
const blank = { intent: 'unknown', value: '', fields: [], docs: [], service: '', choices: [], faq: '', sources: [], answer: '', ack: '', confidence: 0.9 };

describe('sanitize: what survives of the model\'s answer', () => {
  const q = (extra: Record<string, unknown>, ctx: Partial<InterpretContext> = birth) => sanitize({ ...blank, intent: 'question', ...extra }, ctx)!;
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
  it('keeps an acknowledgement id only for an answer-like turn, and never words (contract C3)', () => {
    const v = (ack: string, intent = 'value') => sanitize({ ...blank, intent, value: 'Aarav Patel', ack }, birth)!.ack;
    expect(v('got_it')).toBe('got_it');
    expect(v('noted', 'doc')).toBe('noted');
    expect(v('got_it', 'question')).toBe('');
    expect(v('got_it', 'change')).toBe('');
    expect(v('Got it.')).toBe('');
    expect(v('Got it, Aarav.')).toBe('');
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
 * A fake Messages API that caches like the real one: every system block with a cache_control marker is a breakpoint; a
 * breakpoint whose prefix (all system text up to it) is at least the model's minimum (512 tokens on Claude Haiku 5.5;
 * estimated here as 4 characters per token, which undercounts real tokens) writes an entry, and a later request reads the
 * longest prefix it has seen. Reports reads and writes as the API does: cache_read for the part read, cache_creation for
 * the rest up to the last breakpoint.
 */
function cachingApi(output: unknown = blank) {
  const entries = new Set<string>();
  const usages: { read: number; write: number }[] = [];
  const f: FetchLike = async (url, init) => {
    const body = JSON.parse(String(init?.body)) as { system?: unknown };
    const blocks = Array.isArray(body.system) ? (body.system as { text: string; cache_control?: { type: string } }[]) : [];
    const prefixes = blocks.flatMap((b, k) => (b.cache_control?.type === 'ephemeral' ? [blocks.slice(0, k + 1).map((x) => x.text).join('')] : []));
    const tokens = (p: string) => Math.ceil(p.length / 4);
    const cacheable = prefixes.filter((p) => tokens(p) >= 512);
    const hit = [...cacheable].reverse().find((p) => entries.has(p));
    const last = cacheable.at(-1);
    const read = hit ? tokens(hit) : 0;
    const write = last ? tokens(last) - read : 0;
    for (const p of cacheable) entries.add(p);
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
    // Another language is another instruction: written once, then read.
    const hindi = await claude.interpret('नाम आरव है', { ...birth, lang: 'hi' });
    expect(hindi?.usage).toMatchObject({ cacheRead: 0 });
    expect((await claude.interpret('क्यों?', { ...birth, lang: 'hi', fieldId: 'dob' }))!.usage!.cacheRead).toBeGreaterThan(0);
  });
  it('rewrites only the chosen form\'s part when a form is chosen: the rules and catalogue are read', async () => {
    const api = cachingApi();
    const claude = anthropicInterpret(env, api.f);
    const welcome = await claude.interpret('I need to fix a name on a birth certificate', { ...birth, step: 'WELCOME', skillId: null, fieldId: null });
    const chosen = await claude.interpret('Aarav Patel', birth);
    const income = await claude.interpret('Rahul Sharma', { ...birth, skillId: 'income-certificate', fieldId: 'applicant_name' });
    const stable = Math.ceil(systemParts({ lang: 'en', skillId: null }, { lists: true }).stable.length / 4);
    expect(welcome!.usage).toMatchObject({ cacheRead: 0 });
    for (const r of [chosen, income]) {
      expect(r!.usage!.cacheRead).toBe(stable);
      expect(r!.usage!.cacheWrite).toBeGreaterThan(0);
      expect(r!.usage!.cacheWrite).toBeLessThan(stable);
    }
  });
  it('keeps the rules and catalogue above the 512-token minimum on their own, so that part caches by itself', () => {
    for (const lang of ['gu', 'hi', 'en'] as Lang[]) expect(systemParts({ lang, skillId: null }, { lists: true }).stable.length / 4, lang).toBeGreaterThan(1000);
  });
  it('splits the citable texts without losing or adding any: shared ones first, then the form\'s own', () => {
    for (const skillId of [null, ...SKILLS.map((s) => s.id)]) {
      for (const lang of ['gu', 'hi', 'en'] as Lang[]) {
        const { stable, form } = systemParts({ lang, skillId }, { lists: true });
        for (const [k, v] of Object.entries(sourcesFor(skillId, lang))) expect(`${stable}\n${form}`, `${skillId} ${lang} ${k}`).toContain(`[${k}] ${v}`);
        expect(stable).toBe(systemParts({ lang, skillId: null }, { lists: true }).stable);
      }
    }
  });
  it('keeps every form\'s instruction above the 512-token minimum, in every language', () => {
    for (const skillId of [null, ...SKILLS.map((s) => s.id)]) {
      for (const lang of ['gu', 'hi', 'en'] as Lang[]) {
        // English runs near 4 characters per token, Gujarati and Hindi far fewer, so length / 4 is a safe lower bound.
        expect(buildSystemPrompt({ lang, skillId }, { lists: true }).length / 4, `${skillId} ${lang}`).toBeGreaterThan(1000);
      }
    }
  });
  it('asks for a fixed schema with the answer, its sources, the acknowledgement id and the choices', () => {
    const props = (ANTHROPIC_SCHEMA as { properties: Record<string, { enum?: string[] }> }).properties;
    expect(Object.keys(props)).toEqual(['intent', 'value', 'fields', 'docs', 'service', 'choices', 'faq', 'sources', 'answer', 'ack', 'confidence']);
    expect(props.ack.enum).toEqual(['', 'ok', 'thanks', 'got_it', 'noted', 'good']);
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

describe('the instruction: acknowledgement ids, a lean turn message', () => {
  it('lists the acknowledgement ids', () => {
    for (const lang of ['gu', 'hi', 'en'] as Lang[]) expect(buildSystemPrompt({ lang, skillId: 'birth-cert-name-correction' }, { lists: true })).toContain('Only these ids: ok, thanks, got_it, noted, good.');
  });
  it('drops the question\'s words at a read-back, where the value read back is what matters', () => {
    expect(turnMessage('no', { ...birth, awaiting: 'confirm', readback: 'Aarav' })).not.toContain('Question asked');
    expect(turnMessage('Aarav', birth)).toContain(`Question asked: "${t('en', 'field.correct_name.ask')}"`);
  });
});
