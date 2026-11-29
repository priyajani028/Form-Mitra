/**
 * `npm run doctor -- --turns`: sends fixed dummy sentences through the app's real model adapter (lib/adapters/interpret.ts)
 * with the provider in .env, and prints what came back after sanitize(): the label, the value, the forms, the source keys of
 * an answer, the time taken and the tokens read from the prompt cache. Loaded by scripts/check-keys.mjs.
 *
 * The sentences are made up (dummy names and dates). Keys are never printed. Answer and acknowledgement texts are printed only
 * with --show-text, as word counts otherwise.
 */
import { readEnv } from '../lib/env';
import { createInterpret } from '../lib/adapters/interpret';
// Imported here rather than lazily (as the app does), because the loader that runs this file closes after loading it.
import { anthropicInterpret } from '../lib/adapters/anthropic';
import { maskPrivateNumbers } from '../lib/privacy';
import type { InterpretContext } from '../lib/adapters/types';

const BIRTH = 'birth-cert-name-correction';
const INCOME = 'income-certificate';

interface Case {
  what: string;
  said: string;
  ctx: InterpretContext;
}

const at = (lang: InterpretContext['lang'], step: string, skillId: string | null, fieldId: string | null = null, extra: Partial<InterpretContext> = {}): InterpretContext => ({
  lang,
  step,
  awaiting: 'value',
  skillId,
  fieldId,
  ...extra,
});

/** Ordered so that turns of one form and language follow each other: the first writes the cache, the rest should read it. */
export const TURNS: Case[] = [
  { what: 'request at the start', said: 'મારે જન્મના દાખલામાં નામ સુધારવું છે', ctx: at('gu', 'WELCOME', null) },
  { what: 'unclear request', said: 'જન્મનો દાખલો', ctx: at('gu', 'WELCOME', null) },
  { what: 'name in a sentence', said: 'મારા દીકરાનું નામ આરવ પટેલ છે', ctx: at('gu', 'FIELDS', BIRTH, 'correct_name') },
  { what: 'why question', said: 'આ નામ કેમ જોઈએ છે?', ctx: at('gu', 'FIELDS', BIRTH, 'correct_name') },
  { what: 'correction at read-back', said: 'ના, અટક શાહ છે', ctx: at('gu', 'FIELDS', BIRTH, 'correct_name', { awaiting: 'confirm', readback: 'આરવ પટેલ' }) },
  { what: 'papers talk', said: 'આધાર છે પણ જૂનો દાખલો ખોવાઈ ગયો છે', ctx: at('gu', 'DOCS', BIRTH) },
  { what: 'request at the start', said: 'मुझे आय का प्रमाणपत्र चाहिए', ctx: at('hi', 'WELCOME', null) },
  { what: 'name and another field', said: 'नाम राहुल शर्मा है और सालाना आय एक लाख बीस हजार', ctx: at('hi', 'FIELDS', INCOME, 'applicant_name') },
  { what: 'data question', said: 'क्या मेरा डेटा सुरक्षित रहेगा?', ctx: at('hi', 'FIELDS', INCOME, 'income') },
  { what: 'fee question (no text: ask the employee)', said: 'इसकी फीस कितनी है?', ctx: at('hi', 'FIELDS', INCOME, 'income') },
  { what: 'date in a sentence', said: 'she was born on the 15th of August 2019', ctx: at('en', 'FIELDS', BIRTH, 'dob') },
  { what: 'papers talk', said: 'I have the Aadhaar and my ID but not the old certificate', ctx: at('en', 'DOCS', BIRTH) },
  { what: 'where question', said: 'where do I find this on the paper?', ctx: at('en', 'FIELDS', BIRTH, 'dob') },
];

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const list = (v: Record<string, unknown> | string[]) => (Array.isArray(v) ? v.join(',') : Object.entries(v).map(([k, x]) => `${k}:${String(x)}`).join(',')) || '-';

/** Runs every turn and prints one line each. Returns the number of turns with no usable answer (for the exit code). */
export async function runTurns(src: Record<string, string | undefined>, opts: { showText?: boolean; log?: (line: string) => void } = {}): Promise<number> {
  const log = opts.log ?? ((line: string) => console.log(line));
  const env = readEnv(src);
  const model = env.llmProvider === 'anthropic' ? env.anthropicModel : env.llmProvider === 'gemini' ? env.geminiModel : env.groqModel;
  log(`Sending ${TURNS.length} dummy sentences to ${env.llmProvider} (${model}); the app waits ${env.llmTimeoutMs} ms per turn.\n`);
  const adapter = env.llmProvider === 'anthropic' ? anthropicInterpret(env) : createInterpret(env);
  let failed = 0;
  const times: number[] = [];
  let reads = 0;
  for (const c of TURNS) {
    const t0 = performance.now();
    const label = `[${c.ctx.lang}] ${c.ctx.step.padEnd(7)} ${c.what}`;
    try {
      // The same masking the route applies before a model sees anything.
      const r = await adapter.interpret(maskPrivateNumbers(c.said).text, c.ctx);
      const ms = Math.round(performance.now() - t0);
      times.push(ms);
      if (!r) {
        failed++;
        log(`  FAIL  ${label}: no usable answer after ${ms} ms (refusal, cut off or not JSON); the app would use its offline rules.`);
        continue;
      }
      if ((r.usage?.cacheRead ?? 0) > 0) reads++;
      const parts = [
        `intent=${r.intent}`,
        `value=${r.value || '-'}`,
        `fields=${list(r.fields)}`,
        `docs=${list(r.docs)}`,
        `service=${r.service || '-'}`,
        `choices=${list(r.choices)}`,
        `faq=${r.faq || '-'}`,
        `sources=${list(r.sources)}`,
        `answer=${r.answer ? (opts.showText ? JSON.stringify(r.answer) : `${words(r.answer)} words`) : '-'}`,
        `ack=${r.ack ? (opts.showText ? JSON.stringify(r.ack) : `${words(r.ack)} words`) : '-'}`,
        `conf=${r.confidence.toFixed(2)}`,
      ];
      const u = r.usage;
      log(`  OK    ${label}: ${ms} ms, cache_read=${u?.cacheRead ?? '?'} cache_write=${u?.cacheWrite ?? '?'} in=${u?.input ?? '?'} out=${u?.output ?? '?'}\n        ${parts.join('  ')}`);
    } catch (e) {
      failed++;
      const ms = Math.round(performance.now() - t0);
      // Our own errors say what failed and carry no request text (lib/adapters/types.ts); for anything else only its type is shown.
      const err = e as { name?: string; message?: string; code?: string; vendorStatus?: number; detail?: string };
      const why = err.name === 'UpstreamError' || err.name === 'KeyNotSet' ? `${err.message} ${err.code ?? ''} ${err.detail ?? ''}` : (err.name ?? 'error');
      log(`  FAIL  ${label}: ${why} after ${ms} ms`.replace(/\s+/g, ' '));
    }
  }
  if (times.length) {
    const sorted = [...times].sort((a, b) => a - b);
    log(`\n${times.length - failed}/${TURNS.length} answered. Median ${sorted[Math.floor(sorted.length / 2)]} ms, slowest ${sorted.at(-1)} ms. ${reads} turn(s) read the instruction from the prompt cache.`);
    if (env.llmProvider === 'anthropic' && reads === 0) log('No cache reads: check that the instruction is at least 512 tokens and that nothing per turn is in it (tests/llm-prompt.test.ts).');
  }
  return failed;
}
