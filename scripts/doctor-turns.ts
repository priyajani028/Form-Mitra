/**
 * `npm run doctor -- --turns`: sends fixed dummy sentences through the app's real model adapter (lib/adapters/interpret.ts)
 * with the provider in .env, and prints what came back after sanitize(): the label, the value, the forms, the source keys of
 * an answer, the time taken and the tokens read from the prompt cache. Loaded by scripts/check-keys.mjs.
 *
 *   --model <id>               Claude model to use instead of ANTHROPIC_MODEL (Claude only)
 *   --thinking off|adaptive    instead of ANTHROPIC_THINKING
 *   --effort low|medium        instead of ANTHROPIC_EFFORT
 *   --smart <id>               a smart model for the turns wantsSmart() picks, instead of ANTHROPIC_MODEL_SMART
 *   --compare                  runs a labelled set of about 25 dummy turns (gu/hi/en) on several Claude configurations,
 *                              interleaved, and prints accuracy, median and p90 time, cache reads and writes and output
 *                              tokens side by side. --model/--thinking/--effort keep only the matching configurations;
 *                              --configs "haiku:off:low,sonnet:adaptive:low,haiku:off:low+sonnet" names them instead
 *   --repeat <n>               runs the compare set n times (more stable times)
 *   --no-warm                  skips the warm-up before the compare, to see cold first turns
 *
 * The sentences are made up (dummy names and dates). Keys are never printed. Answer texts are printed only with
 * --show-text, as word counts otherwise.
 */
import { readEnv } from '../lib/env';
import { createInterpret } from '../lib/adapters/interpret';
// Imported here rather than lazily (as the app does), because the loader that runs this file closes after loading it.
import { anthropicInterpret } from '../lib/adapters/anthropic';
import { maskPrivateNumbers } from '../lib/privacy';
import { normalizeDigits } from '../lib/parsers';
import type { InterpretContext, InterpretResult } from '../lib/adapters/types';

const BIRTH = 'birth-cert-name-correction';
const INCOME = 'income-certificate';
const PROPERTY = 'property-name-transfer';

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
  { what: 'data question', said: 'क्या मेरा डेटा सुरक्षित रहेगा?', ctx: at('hi', 'FIELDS', INCOME, 'annual_income') },
  { what: 'fee question (no text: ask the employee)', said: 'इसकी फीस कितनी है?', ctx: at('hi', 'FIELDS', INCOME, 'annual_income') },
  { what: 'date in a sentence', said: 'she was born on the 15th of August 2019', ctx: at('en', 'FIELDS', BIRTH, 'dob') },
  { what: 'papers talk', said: 'I have the Aadhaar and my ID but not the old certificate', ctx: at('en', 'DOCS', BIRTH) },
  { what: 'where question', said: 'where do I find this on the paper?', ctx: at('en', 'FIELDS', BIRTH, 'dob') },
];

/* ------------------------------ the labelled set for --compare ------------------------------ */

/** What a correct reply holds. Only the keys given are checked. */
export interface Expect {
  /** The intent, or the intents that are all acceptable. */
  intent: string | string[];
  /** Every word of this must be in "value" (case, digits and "15th"/"15" aside). */
  value?: string;
  /** The target: "value" for why / what / where, a key of "fields" (or "value") for a change. */
  field?: string;
  /** Other fields that must have been copied out, in "fields". */
  fields?: string[];
  service?: string;
  /** Forms that must all be among the choices offered. */
  choices?: string[];
  docs?: Record<string, boolean>;
  faq?: string | string[];
  /** The question of a mixed turn: one of these in extra.intent. */
  extra?: string[];
  /** For a change: every word of this must be in one of the new values in "fields". */
  changeValue?: string;
}

export interface LabelledCase extends Case {
  id: string;
  expect: Expect;
}

/** About 25 dummy turns in Gujarati, Hindi and English, grouped by form and language like real sessions. */
export const COMPARE_CASES: LabelledCase[] = [
  { id: 'gu-request', what: 'request at the start', said: 'મારે જન્મના દાખલામાં નામ સુધારવું છે', ctx: at('gu', 'WELCOME', null), expect: { intent: 'service', service: BIRTH } },
  { id: 'gu-unclear', what: 'request that fits several forms', said: 'જન્મનો દાખલો', ctx: at('gu', 'WELCOME', null), expect: { intent: 'service', choices: [BIRTH, 'birth-certificate-copy'] } },
  { id: 'gu-name', what: 'name in a sentence', said: 'મારા દીકરાનું નામ આરવ પટેલ છે', ctx: at('gu', 'FIELDS', BIRTH, 'correct_name'), expect: { intent: 'value', value: 'આરવ પટેલ' } },
  { id: 'gu-why', what: 'why question', said: 'આ નામ કેમ જોઈએ છે?', ctx: at('gu', 'FIELDS', BIRTH, 'correct_name'), expect: { intent: ['why', 'question'] } },
  { id: 'gu-fix', what: 'correction at read-back', said: 'ના, અટક શાહ છે', ctx: at('gu', 'FIELDS', BIRTH, 'correct_name', { awaiting: 'confirm', readback: 'આરવ પટેલ' }), expect: { intent: 'no' } },
  { id: 'gu-docs', what: 'papers talk', said: 'આધાર છે પણ જૂનો દાખલો ખોવાઈ ગયો છે', ctx: at('gu', 'DOCS', BIRTH), expect: { intent: 'doc', docs: { child_aadhaar: true, old_certificate: false } } },
  { id: 'gu-gate', what: 'yes in a sentence at a rule question', said: 'હા, અહીંયા જ નોંધણી થઈ હતી', ctx: at('gu', 'GATES', BIRTH, null, { gateId: 'registered_here' }), expect: { intent: 'yes' } },
  { id: 'gu-mixed', what: 'answer and question together', said: 'નામ આરવ પટેલ છે, પણ આ શા માટે જોઈએ?', ctx: at('gu', 'FIELDS', BIRTH, 'correct_name'), expect: { intent: 'value', value: 'આરવ પટેલ', extra: ['why', 'question'] } },
  { id: 'gu-change', what: 'change at the review', said: 'જન્મ તારીખ બદલવી છે', ctx: at('gu', 'REVIEW', BIRTH), expect: { intent: 'change', field: 'dob' } },
  { id: 'hi-request', what: 'request at the start', said: 'मुझे आय का प्रमाणपत्र चाहिए', ctx: at('hi', 'WELCOME', null), expect: { intent: 'service', service: INCOME } },
  { id: 'hi-two', what: 'name and another field', said: 'नाम राहुल शर्मा है और सालाना आय एक लाख बीस हजार', ctx: at('hi', 'FIELDS', INCOME, 'applicant_name'), expect: { intent: 'value', value: 'राहुल शर्मा', fields: ['annual_income'] } },
  { id: 'hi-privacy', what: 'data question', said: 'क्या मेरा डेटा सुरक्षित रहेगा?', ctx: at('hi', 'FIELDS', INCOME, 'annual_income'), expect: { intent: 'question', faq: 'privacy' } },
  { id: 'hi-fee', what: 'fee question (no text: ask the employee)', said: 'इसकी फीस कितनी है?', ctx: at('hi', 'FIELDS', INCOME, 'annual_income'), expect: { intent: 'question', faq: 'unknown' } },
  { id: 'hi-purpose', what: 'free-text value', said: 'बेटी की स्कूल की छात्रवृत्ति के लिए', ctx: at('hi', 'FIELDS', INCOME, 'purpose'), expect: { intent: 'value', value: 'छात्रवृत्ति' } },
  { id: 'hi-missing', what: 'a paper they do not have', said: 'मेरे पास आय का सबूत नहीं है', ctx: at('hi', 'DOCS', INCOME), expect: { intent: 'doc', docs: { income_proof: false } } },
  { id: 'hi-change', what: 'change with the new value', said: 'नाम बदलना है, राहुल वर्मा लिखिए', ctx: at('hi', 'REVIEW', INCOME), expect: { intent: 'change', field: 'applicant_name', changeValue: 'राहुल वर्मा' } },
  { id: 'hi-mixed', what: 'answer and question together', said: 'मेरा नाम सीमा पटेल है, यह जानकारी कहाँ जाएगी?', ctx: at('hi', 'FIELDS', INCOME, 'applicant_name'), expect: { intent: 'value', value: 'सीमा पटेल', extra: ['question', 'where'] } },
  { id: 'en-capability', what: 'what Mitra can do', said: 'what can you do for me', ctx: at('en', 'WELCOME', null), expect: { intent: 'question', faq: ['capability', 'services'] } },
  { id: 'en-copy', what: 'request in a long sentence', said: "I lost my son's birth certificate and need a new copy", ctx: at('en', 'WELCOME', null), expect: { intent: 'service', service: 'birth-certificate-copy' } },
  { id: 'en-planned', what: 'a form Mitra cannot fill yet', said: 'I want to register my marriage', ctx: at('en', 'WELCOME', null), expect: { intent: 'service', service: 'marriage-registration' } },
  { id: 'en-date', what: 'date in a sentence', said: 'she was born on the 15th of August 2019', ctx: at('en', 'FIELDS', BIRTH, 'dob'), expect: { intent: 'value', value: '15 August 2019' } },
  { id: 'en-docs', what: 'papers talk', said: 'I have the Aadhaar and my ID but not the old certificate', ctx: at('en', 'DOCS', BIRTH), expect: { intent: 'doc', docs: { child_aadhaar: true, old_certificate: false } } },
  { id: 'en-where', what: 'where question', said: 'where do I find this on the paper?', ctx: at('en', 'FIELDS', BIRTH, 'dob'), expect: { intent: 'where' } },
  { id: 'en-yes-ask', what: 'yes and a question together', said: 'yes that is right, but what happens after this?', ctx: at('en', 'FIELDS', BIRTH, 'correct_name', { awaiting: 'confirm', readback: 'Aarav Patel' }), expect: { intent: 'yes', extra: ['question'] } },
  { id: 'en-change', what: 'change with the new value', said: 'the date should be the 16th, not the 15th', ctx: at('en', 'REVIEW', BIRTH), expect: { intent: 'change', field: 'dob', changeValue: '16' } },
  { id: 'en-dont-know', what: 'does not have the value', said: "I don't know the tenement number, I don't have the bill with me", ctx: at('en', 'FIELDS', PROPERTY, 'tenement_no'), expect: { intent: ['dont_have', 'skip'] } },
];

const wordsOf = (s: string) =>
  normalizeDigits(s)
    .normalize('NFC')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => w.replace(/^(\d+)(st|nd|rd|th)$/, '$1'));
const hasWords = (got: string, want: string) => {
  const g = new Set(wordsOf(got));
  return wordsOf(want).every((w) => g.has(w));
};
const oneOf = (want: string | string[], got: string) => (Array.isArray(want) ? want : [want]).includes(got);

/** The checks a reply fails, as short labels ("intent=value (want change)"). Empty means correct. */
export function scoreCase(c: LabelledCase, r: InterpretResult | null): string[] {
  if (!r) return ['no usable reply'];
  const e = c.expect;
  const miss: string[] = [];
  const want = (v: string | string[]) => (Array.isArray(v) ? v.join('|') : v);
  if (!oneOf(e.intent, r.intent)) miss.push(`intent=${r.intent} (want ${want(e.intent)})`);
  if (e.value !== undefined && !hasWords(r.value, e.value)) miss.push(`value=${r.value || '-'} (want ${e.value})`);
  if (e.field !== undefined && r.value !== e.field && !(e.field in r.fields)) miss.push(`target=${r.value || Object.keys(r.fields).join(',') || '-'} (want ${e.field})`);
  for (const f of e.fields ?? []) if (!r.fields[f]) miss.push(`fields lack ${f}`);
  if (e.service !== undefined && r.service !== e.service) miss.push(`service=${r.service || '-'} (want ${e.service})`);
  for (const ch of e.choices ?? []) if (!r.choices.includes(ch)) miss.push(`choices lack ${ch}`);
  for (const [d, has] of Object.entries(e.docs ?? {})) if (r.docs[d] !== has) miss.push(`docs.${d}=${r.docs[d] ?? '-'} (want ${has})`);
  if (e.faq !== undefined && !oneOf(e.faq, r.faq)) miss.push(`faq=${r.faq || '-'} (want ${want(e.faq)})`);
  if (e.extra !== undefined && !(r.extra && e.extra.includes(r.extra.intent))) miss.push(`extra=${r.extra?.intent ?? '-'} (want ${e.extra.join('|')})`);
  if (e.changeValue !== undefined && !Object.values(r.fields).some((v) => hasWords(v, e.changeValue!))) miss.push(`new value lacks "${e.changeValue}"`);
  return miss;
}

/* ------------------------------ configurations ------------------------------ */

export interface RunConfig {
  model: string;
  thinking: 'off' | 'adaptive';
  effort: 'low' | 'medium';
  /** A smart model for the turns wantsSmart() picks (the tiered setup); empty for one model. */
  smart: string;
}

const ALIASES: Record<string, string> = { haiku: 'claude-haiku-5-5', sonnet: 'claude-sonnet-5-5' };
const resolve = (m: string) => ALIASES[m.toLowerCase()] ?? m;
const short = (m: string) => Object.entries(ALIASES).find(([, id]) => id === m)?.[0] ?? m;
export const configLabel = (c: RunConfig) => `${short(c.model)}/${c.thinking}/${c.effort}${c.smart ? `+${short(c.smart)}` : ''}`;

/**
 * Today's setup first, then the candidates: Haiku without thinking, Sonnet with adaptive thinking and without
 * (between_tools), and the tiered setup (Haiku without thinking, Sonnet for questions, changes and long sentences).
 */
export const DEFAULT_CONFIGS: RunConfig[] = [
  { model: 'claude-haiku-5-5', thinking: 'adaptive', effort: 'low', smart: '' },
  { model: 'claude-haiku-5-5', thinking: 'off', effort: 'low', smart: '' },
  { model: 'claude-sonnet-5-5', thinking: 'adaptive', effort: 'low', smart: '' },
  { model: 'claude-sonnet-5-5', thinking: 'off', effort: 'low', smart: '' },
  { model: 'claude-haiku-5-5', thinking: 'off', effort: 'low', smart: 'claude-sonnet-5-5' },
];

/** "haiku:off:low,sonnet:adaptive:low,haiku:off:low+sonnet" (model[:thinking[:effort]][+smart model]). Throws on a bad part. */
export function parseConfigs(spec: string): RunConfig[] {
  return spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      const [main, smart = ''] = part.split('+');
      const [model, thinking = 'adaptive', effort = 'low'] = main.split(':');
      if (!model) throw new Error(`no model in "${part}"`);
      if (thinking !== 'off' && thinking !== 'adaptive') throw new Error(`thinking must be off or adaptive in "${part}"`);
      if (effort !== 'low' && effort !== 'medium') throw new Error(`effort must be low or medium in "${part}"`);
      return { model: resolve(model), thinking, effort, smart: smart ? resolve(smart) : '' };
    });
}

export interface TurnsOptions {
  showText?: boolean;
  log?: (line: string) => void;
  model?: string;
  thinking?: string;
  effort?: string;
  smart?: string;
  compare?: boolean;
  configs?: string;
  repeat?: number;
  /** Warm the prompt cache before the compare (default true). */
  warm?: boolean;
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
const list = (v: Record<string, unknown> | string[]) => (Array.isArray(v) ? v.join(',') : Object.entries(v).map(([k, x]) => `${k}:${String(x)}`).join(',')) || '-';
const pct = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] : 0);
const why = (e: unknown) => {
  // Our own errors say what failed and carry no request text (lib/adapters/types.ts); for anything else only its type is shown.
  const err = e as { name?: string; message?: string; code?: string; detail?: string };
  return (err.name === 'UpstreamError' || err.name === 'KeyNotSet' ? `${err.message} ${err.code ?? ''} ${err.detail ?? ''}` : (err.name ?? 'error')).replace(/\s+/g, ' ').trim();
};

/** Checks --thinking and --effort. Returns an error line, or ''. */
function badFlags(o: TurnsOptions): string {
  if (o.thinking !== undefined && o.thinking !== 'off' && o.thinking !== 'adaptive') return '--thinking must be off or adaptive';
  if (o.effort !== undefined && o.effort !== 'low' && o.effort !== 'medium') return '--effort must be low or medium';
  return '';
}

/** Runs every turn (or, with --compare, the labelled set on each configuration). Returns the number of failures, for the exit code. */
export async function runTurns(src: Record<string, string | undefined>, opts: TurnsOptions = {}): Promise<number> {
  const log = opts.log ?? ((line: string) => console.log(line));
  const bad = badFlags(opts);
  if (bad) {
    log(`  FAIL  ${bad}`);
    return 1;
  }
  if (opts.compare) return compare(src, opts, log);
  // A Claude flag means Claude, whatever LLM_PROVIDER says.
  const claudeFlags = !!(opts.model || opts.thinking || opts.effort || opts.smart);
  const env = readEnv({
    ...src,
    ...(claudeFlags ? { LLM_PROVIDER: 'anthropic' } : {}),
    ...(opts.model ? { ANTHROPIC_MODEL: resolve(opts.model) } : {}),
    ...(opts.thinking ? { ANTHROPIC_THINKING: opts.thinking } : {}),
    ...(opts.effort ? { ANTHROPIC_EFFORT: opts.effort } : {}),
    ...(opts.smart ? { ANTHROPIC_MODEL_SMART: resolve(opts.smart) } : {}),
  });
  const claude = env.llmProvider === 'anthropic';
  const model = claude
    ? `${env.anthropicModel}, thinking ${env.anthropicThinking}, effort ${env.anthropicEffort}, cache ${env.anthropicCacheTtl}${env.anthropicModelSmart ? `, smart ${env.anthropicModelSmart}` : ''}`
    : env.llmProvider === 'gemini' ? env.geminiModel : env.groqModel;
  const wait = claude ? env.anthropicTimeoutMs : env.llmTimeoutMs;
  log(`Sending ${TURNS.length} dummy sentences to ${env.llmProvider} (${model}); the app waits ${wait} ms per turn.\n`);
  const adapter = claude ? anthropicInterpret(env) : createInterpret(env);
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
        `ack=${r.ack || '-'}`,
        `extra=${r.extra ? `${r.extra.intent}${r.extra.answer ? (opts.showText ? `:${JSON.stringify(r.extra.answer)}` : `:${words(r.extra.answer)} words`) : ''}` : '-'}`,
        `conf=${r.confidence.toFixed(2)}`,
      ];
      const u = r.usage;
      log(`  OK    ${label}: ${ms} ms, cache_read=${u?.cacheRead ?? '?'} cache_write=${u?.cacheWrite ?? '?'} in=${u?.input ?? '?'} out=${u?.output ?? '?'}${u?.model ? ` model=${u.model}` : ''}\n        ${parts.join('  ')}`);
    } catch (e) {
      failed++;
      log(`  FAIL  ${label}: ${why(e)} after ${Math.round(performance.now() - t0)} ms`);
    }
  }
  if (times.length) {
    const sorted = [...times].sort((a, b) => a - b);
    log(`\n${times.length - failed}/${TURNS.length} answered. Median ${pct(sorted, 0.5)} ms, slowest ${sorted.at(-1)} ms. ${reads} turn(s) read the instruction from the prompt cache.`);
    if (claude && reads === 0) log('No cache reads: check that the instruction is at least 512 tokens and that nothing per turn is in it (tests/llm-prompt.test.ts).');
  }
  return failed;
}

interface Tally {
  config: RunConfig;
  times: number[];
  correct: number;
  runs: number;
  failed: number;
  cacheRead: number;
  cacheWrite: number;
  input: number;
  output: number;
  smartTurns: number;
  answersAsked: number;
  answersKept: number;
  misses: string[];
}

/** Turns whose reply should carry a composed answer: a question a prepared text answers, or a mixed turn's question. */
const wantsAnswer = (c: LabelledCase) => (!!c.expect.extra && c.expect.extra.length > 0) || (oneOf(c.expect.intent, 'question') && !oneOf(c.expect.faq ?? '', 'unknown')) || ['why', 'what', 'where'].some((k) => oneOf(c.expect.intent, k));

async function compare(src: Record<string, string | undefined>, opts: TurnsOptions, log: (line: string) => void): Promise<number> {
  let configs: RunConfig[];
  try {
    configs = opts.configs ? parseConfigs(opts.configs) : DEFAULT_CONFIGS;
  } catch (e) {
    log(`  FAIL  --configs: ${(e as Error).message}`);
    return 1;
  }
  if (!opts.configs) {
    const model = opts.model ? resolve(opts.model) : undefined;
    configs = configs.filter((c) => (!model || c.model === model) && (!opts.thinking || c.thinking === opts.thinking) && (!opts.effort || c.effort === opts.effort));
    if (!configs.length) configs = [{ model: model ?? 'claude-haiku-5-5', thinking: (opts.thinking as RunConfig['thinking']) ?? 'adaptive', effort: (opts.effort as RunConfig['effort']) ?? 'low', smart: opts.smart ? resolve(opts.smart) : '' }];
  }
  const repeat = Math.max(1, Math.min(10, Math.floor(opts.repeat ?? 1)));
  const cases = COMPARE_CASES;
  // A long wait, so the slow tail is measured rather than cut off; the report counts what the app's wait would have cut.
  const appWait = readEnv(src).anthropicTimeoutMs;
  const adapters = configs.map((c) =>
    anthropicInterpret(
      readEnv({
        ...src,
        LLM_PROVIDER: 'anthropic',
        ANTHROPIC_MODEL: c.model,
        ANTHROPIC_THINKING: c.thinking,
        ANTHROPIC_EFFORT: c.effort,
        ANTHROPIC_MODEL_SMART: c.smart,
        LLM_TIMEOUT_MS: '30000',
        ANTHROPIC_TIMEOUT_MS: '30000',
      }),
    ),
  );
  const ttl = readEnv(src).anthropicCacheTtl;
  log(`Comparing ${configs.length} Claude configuration(s) on ${cases.length} labelled dummy turns (gu/hi/en)${repeat > 1 ? `, ${repeat} times` : ''}, interleaved; cache ${ttl}.`);
  log(`Configurations: ${configs.map(configLabel).join('  ')}\n`);

  if (opts.warm !== false) {
    const prefixes = Array.from(new Map(cases.map((c) => [`${c.ctx.skillId ?? ''}|${c.ctx.lang}`, { lang: c.ctx.lang, skillId: c.ctx.skillId }])).values());
    for (const [k, a] of adapters.entries()) {
      const t0 = performance.now();
      let write = 0;
      let read = 0;
      const errors: string[] = [];
      for (const p of prefixes) {
        try {
          const u = await a.warm!(p);
          write += u?.cacheWrite ?? 0;
          read += u?.cacheRead ?? 0;
        } catch (e) {
          errors.push(why(e));
        }
      }
      const ms = Math.round((performance.now() - t0) / prefixes.length);
      if (errors.length) log(`  FAIL  warm-up ${configLabel(configs[k])}: ${errors.length}/${prefixes.length} failed (${errors[0]})`);
      else log(`  OK    warm-up ${configLabel(configs[k])}: ${prefixes.length} instruction(s), ${ms} ms each, cache_write=${write} cache_read=${read}`);
    }
    log('');
  }

  const tallies: Tally[] = configs.map((config) => ({ config, times: [], correct: 0, runs: 0, failed: 0, cacheRead: 0, cacheWrite: 0, input: 0, output: 0, smartTurns: 0, answersAsked: 0, answersKept: 0, misses: [] }));
  for (let rep = 0; rep < repeat; rep++) {
    for (const [n, c] of cases.entries()) {
      // Rotate who goes first, so no configuration always runs right after another one's call.
      for (let j = 0; j < configs.length; j++) {
        const k = (n + rep + j) % configs.length;
        const t = tallies[k];
        t.runs++;
        const t0 = performance.now();
        let r: InterpretResult | null = null;
        try {
          r = await adapters[k].interpret(maskPrivateNumbers(c.said).text, c.ctx);
        } catch (e) {
          t.failed++;
          t.misses.push(`[${c.id}] ${why(e)}`);
          continue;
        } finally {
          t.times.push(Math.round(performance.now() - t0));
        }
        if (!r) t.failed++;
        const miss = scoreCase(c, r);
        if (!miss.length) t.correct++;
        else t.misses.push(`[${c.id}] ${miss.join('; ')}`);
        if (r?.usage) {
          t.cacheRead += r.usage.cacheRead;
          t.cacheWrite += r.usage.cacheWrite;
          t.input += r.usage.input;
          t.output += r.usage.output;
          if (t.config.smart && r.usage.model === t.config.smart) t.smartTurns++;
        }
        if (wantsAnswer(c)) {
          t.answersAsked++;
          if (r && (r.answer || r.extra?.answer)) t.answersKept++;
        }
        if (opts.showText && r && (r.answer || r.extra?.answer)) log(`        ${configLabel(t.config)} [${c.id}] answer: ${JSON.stringify(r.answer || r.extra?.answer)}`);
      }
    }
  }

  const head = ['configuration', 'correct', 'median', 'p90', 'max', `>${appWait / 1000}s`, 'answers', 'out/turn', 'in/turn', 'cache read', 'cache write', 'smart', 'failed'];
  const rows = tallies.map((t) => {
    const s = [...t.times].sort((a, b) => a - b);
    const n = Math.max(1, t.runs);
    return [
      configLabel(t.config),
      `${t.correct}/${t.runs} ${Math.round((100 * t.correct) / n)}%`,
      `${pct(s, 0.5)} ms`,
      `${pct(s, 0.9)} ms`,
      `${s.at(-1) ?? 0} ms`,
      String(s.filter((x) => x > appWait).length),
      `${t.answersKept}/${t.answersAsked}`,
      String(Math.round(t.output / n)),
      String(Math.round(t.input / n)),
      String(t.cacheRead),
      String(t.cacheWrite),
      t.config.smart ? `${t.smartTurns}/${t.runs}` : '-',
      String(t.failed),
    ];
  });
  const widths = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const line = (cells: string[]) => `  ${cells.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd()}`;
  log(line(head));
  for (const r of rows) log(line(r));
  log(`\n"correct": every expected label, value, target, form, paper, prepared answer and mixed-turn question matched. "answers": composed answers kept by the guards, out of the turns that should have one. ">${appWait / 1000}s": turns the app's wait (ANTHROPIC_TIMEOUT_MS) would have cut off. Tokens per turn exclude the warm-up.`);
  for (const t of tallies) {
    if (!t.misses.length) continue;
    log(`\n  ${configLabel(t.config)} missed:`);
    for (const m of t.misses) log(`    ${m}`);
  }
  return tallies.reduce((a, t) => a + t.failed, 0);
}
