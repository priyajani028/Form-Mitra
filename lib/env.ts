/**
 * Typed, validated environment. Every value is optional: the app starts and works with none set.
 * A bad value (for example an unknown LLM_PROVIDER) is reported in `problems` and falls back to a safe default.
 * Server only: never import this from client code, and never prefix a secret with NEXT_PUBLIC_.
 */
import { LLM_TIMEOUT_DEFAULT_MS } from './thresholds';
import { TRUST_PROXY_MAX } from './forwarded';
import { DEFAULT_VOICES, findVoice } from './voiceCatalog';
import type { Lang } from './types';

export type LlmProvider = 'none' | 'gemini' | 'groq' | 'anthropic';

/** The routes that call a vendor. Each has its own per-address bucket, so a busy voice cannot starve the model, or the reverse. */
export type RateRoute = 'stt' | 'say' | 'interpret';

/**
 * Calls per minute per address, per route. High enough for one fast session on a tablet behind a shared address (NAT):
 * Mitra asks the server voice for every line it says (several per turn), the model for most turns, and listening once per turn.
 */
export const RATE_LIMIT_DEFAULTS: Record<RateRoute, number> = { stt: 60, say: 240, interpret: 120 };

export type AnthropicThinking = 'off' | 'adaptive';
export type AnthropicEffort = 'low' | 'medium';
export type AnthropicCacheTtl = '5m' | '1h';

/**
 * Claude settings when the environment sets none. Change them here after `npm run doctor -- --turns --compare` (README):
 * - thinking 'adaptive' lets the model think when it wants; 'off' sends {type:'disabled'} on Haiku 5.5 and
 *   {type:'between_tools'} on Sonnet 5.5 (which rejects 'disabled'). Kept adaptive until the compare shows accuracy holds.
 * - effort 'low': a one-sentence label needs little. Only low and medium are offered (thinking off needs effort high or below).
 * - cacheTtl '1h': a kiosk sees gaps longer than 5 minutes between people; the 1-hour write costs 2x a normal input token
 *   once, against a cold instruction on the next person's first turn.
 */
export const ANTHROPIC_DEFAULTS: { thinking: AnthropicThinking; effort: AnthropicEffort; cacheTtl: AnthropicCacheTtl } = {
  thinking: 'adaptive',
  effort: 'low',
  cacheTtl: '1h',
};

/** One of the allowed values, else the default (and a problem when something unknown was set). */
function oneOf<T extends string>(v: string | undefined, allowed: readonly T[], fallback: T, name: string, problems: string[]): T {
  if (v === undefined || v === '') return fallback;
  const low = v.toLowerCase() as T;
  if (allowed.includes(low)) return low;
  problems.push(`${name} must be ${allowed.join(' or ')}`);
  return fallback;
}

export interface Env {
  sarvamKey: string;
  sttModel: string;
  ttsModel: string;
  ttsSpeaker: string;
  /**
   * The voice for each language when the person picked none: SARVAM_TTS_SPEAKER_GU / _HI / _EN (a listed voice), else
   * SARVAM_TTS_SPEAKER for every language, else the language's default in lib/voices.json.
   */
  ttsSpeakers: Record<Lang, string>;
  /** Optional, 0.01 to 1. Sarvam's expressiveness: higher sounds livelier but can add glitches. Unset uses the vendor default (0.6). */
  ttsTemperature?: number;
  llmProvider: LlmProvider;
  anthropicKey: string;
  /** Claude model id, for example claude-haiku-5-5. Labels every sentence the fast path does not answer. */
  anthropicModel: string;
  /**
   * Optional second Claude model (for example claude-sonnet-5-5) for the turns where a better answer matters more than speed:
   * questions, changes to an earlier answer and long sentences (lib/adapters/anthropic.ts wantsSmart). Empty means off.
   */
  anthropicModelSmart: string;
  /** 'off' (no thinking: fastest) or 'adaptive' (the model decides). ANTHROPIC_THINKING; default ANTHROPIC_DEFAULTS.thinking. */
  anthropicThinking: AnthropicThinking;
  /** 'low' or 'medium'. ANTHROPIC_EFFORT; default ANTHROPIC_DEFAULTS.effort. */
  anthropicEffort: AnthropicEffort;
  /** How long the cached instruction lives: '5m' or '1h'. ANTHROPIC_CACHE_TTL; default ANTHROPIC_DEFAULTS.cacheTtl. */
  anthropicCacheTtl: AnthropicCacheTtl;
  /** How long one Claude call may take before the offline rules answer. ANTHROPIC_TIMEOUT_MS; default LLM_TIMEOUT_MS. */
  anthropicTimeoutMs: number;
  geminiKey: string;
  geminiModel: string;
  /** Optional: minimal, low, medium or high. Gemini 3 models think before answering, which is slow; "minimal" or "low" speeds them up. */
  geminiThinking: string;
  groqKey: string;
  groqModel: string;
  llmTimeoutMs: number;
  /** Calls per minute per address on each vendor route (RATE_LIMIT_STT_PER_MIN, RATE_LIMIT_SAY_PER_MIN, RATE_LIMIT_INTERPRET_PER_MIN). */
  rateLimits: Record<RateRoute, number>;
  /**
   * Where confirmed forms are kept for the counter (lib/adapters/store/): SUPABASE_URL (https://<project>.supabase.co) and
   * SUPABASE_SERVICE_ROLE_KEY, used by the server only. Both empty: an in-memory store in the server process (lost on restart).
   */
  supabaseUrl: string;
  supabaseServiceKey: string;
  /**
   * The counter staff who may sign in, as COUNTER_USERS="desk1:scrypt:...,desk2:scrypt:..." (hashes from `npm run
   * hash-password`; a written-out password of 12 or more characters also works). Parsed in lib/desk/auth.ts (counterUsers).
   */
  counterUsers: string;
  /**
   * The desk's secret address, one path segment (COUNTER_PATH, for example desk-k7f3q): the desk is at /<it>, its API under
   * /<it>/api. The desk exists only when this and COUNTER_USERS are both set; otherwise every desk address is a plain 404.
   */
  counterPath: string;
  /** Optional key that signs the counter staff's sign-in cookie. Empty: one is derived from COUNTER_USERS. */
  counterSessionSecret: string;
  /** How long a sent form is kept for the counter, in hours: 1 to SUBMISSION_TTL_MAX_HOURS (the privacy answer promises that). */
  submissionTtlHours: number;
  /**
   * FORM_DATA_KEY: 32 random bytes in base64, the key every stored form is encrypted with (lib/seal.ts). Needed with Supabase:
   * without it nothing is saved, so nothing is ever stored unencrypted. Without Supabase, the in-memory store uses a random
   * key made when the server starts (its forms are lost on restart anyway). Kept as given (trimmed); lib/seal.ts parses it.
   */
  formDataKey: string;
  /** FORM_DATA_KEY_PREVIOUS: the key before the last rotation, only to read forms written with it. Empty: none. */
  formDataKeyPrevious: string;
  /**
   * How many proxies in front of the app add themselves to X-Forwarded-For (TRUST_PROXY, 0 to 5). The rate limits take the
   * address that many hops from the right (lib/server.ts clientIp), never the left one a client can write. 0: the app is
   * reached directly and only the connection's own address counts. Default 1 on Vercel (its edge sets the header), else 0.
   */
  trustProxy: number;
  problems: string[];
}

/** The longest a sent form may be kept. faq.privacy in every language says "deleted within 24 hours": keep them in step. */
export const SUBMISSION_TTL_MAX_HOURS = 24;
export const SUBMISSION_TTL_DEFAULT_HOURS = 24;

/** SUPABASE_URL: an https address (http only for a local stand-in), with no path. Anything else is reported and ignored. */
function supabaseUrlFrom(v: string | undefined, problems: string[]): string {
  if (!v) return '';
  try {
    const u = new URL(v.trim());
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === 'host.docker.internal';
    if (u.protocol === 'https:' || (u.protocol === 'http:' && local)) return u.origin;
  } catch {
    /* reported below */
  }
  problems.push('SUPABASE_URL must be an https address, such as https://<project>.supabase.co');
  return '';
}

/** Hours inside [1, SUBMISSION_TTL_MAX_HOURS]; unset uses the default, a number outside is reported and clamped, and anything else is reported. */
function ttlHours(v: string | undefined, problems: string[]): number {
  if (v === undefined || v === '') return SUBMISSION_TTL_DEFAULT_HOURS;
  const n = Number(v);
  if (Number.isFinite(n) && n >= 1 && n <= SUBMISSION_TTL_MAX_HOURS) return n;
  problems.push(`SUBMISSION_TTL_HOURS must be between 1 and ${SUBMISSION_TTL_MAX_HOURS}`);
  if (!Number.isFinite(n)) return SUBMISSION_TTL_DEFAULT_HOURS;
  return Math.min(SUBMISSION_TTL_MAX_HOURS, Math.max(1, n));
}

/** TRUST_PROXY: a whole number of proxies, 0 to TRUST_PROXY_MAX. Unset: 1 on Vercel, else 0. Anything else is reported and uses that default. */
function trustProxyFrom(src: Source, problems: string[]): number {
  const fallback = src.VERCEL ? 1 : 0;
  const v = (src.TRUST_PROXY ?? '').trim();
  if (v === '') return fallback;
  if (/^\d+$/.test(v) && Number(v) <= TRUST_PROXY_MAX) return Number(v);
  problems.push(`TRUST_PROXY must be a whole number from 0 to ${TRUST_PROXY_MAX}: how many proxies stand in front of the app`);
  return fallback;
}

type Source = Record<string, string | undefined>;

const num = (v: string | undefined, fallback: number, name: string, problems: string[]): number => {
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) {
    problems.push(`${name} must be a positive number`);
    return fallback;
  }
  return n;
};

/** An optional number inside [min, max]; unset or out of range gives undefined (out of range is also reported). */
const range = (v: string | undefined, min: number, max: number, name: string, problems: string[]): number | undefined => {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  if (Number.isFinite(n) && n >= min && n <= max) return n;
  problems.push(`${name} must be between ${min} and ${max}`);
  return undefined;
};

/** The voice per language: a per-language override (must be a listed voice), else SARVAM_TTS_SPEAKER, else the list's default. */
function speakersFrom(src: Source, problems: string[]): Record<Lang, string> {
  const out = { ...DEFAULT_VOICES };
  for (const l of ['gu', 'hi', 'en'] as Lang[]) {
    const name = `SARVAM_TTS_SPEAKER_${l.toUpperCase()}`;
    const own = src[name];
    if (own && !findVoice(own)) problems.push(`${name} must be one of the voices in lib/voices.json`);
    out[l] = own && findVoice(own) ? own : src.SARVAM_TTS_SPEAKER || DEFAULT_VOICES[l];
  }
  return out;
}

/** COUNTER_PATH: 8 to 64 letters, digits, dashes or underscores, and not a path the app already uses. */
export const COUNTER_PATH_RE = /^[A-Za-z0-9_-]{8,64}$/;
const TAKEN_PATHS = new Set(['api', 'token', 'print', 'icons', 'docs', 'audio', 'mitra', '_next', 'counter', 'desk-demo', 'start', 'landing']);

function counterPathFrom(v: string | undefined, problems: string[]): string {
  const p = (v ?? '').trim().replace(/^\/+|\/+$/g, '');
  if (!p) return '';
  if (COUNTER_PATH_RE.test(p) && !TAKEN_PATHS.has(p.toLowerCase())) return p;
  problems.push('COUNTER_PATH must be one path segment of 8 to 64 letters, digits, dashes or underscores (for example desk-k7f3q); the desk stays off');
  return '';
}

/**
 * FORM_DATA_KEY and FORM_DATA_KEY_PREVIOUS: standard or URL-safe base64 of exactly 32 bytes, with or without the one "=".
 * The last character holds 2 bits of the key and 4 zero bits, so only canonical encodings pass. scripts/doctor.mjs
 * keeps a copy of this check (tests/counter/seal.test.ts compares the two).
 */
export const FORM_DATA_KEY_RE = /^[A-Za-z0-9+/_-]{42}[AEIMQUYcgkosw048]=?$/;
/** Fewer distinct bytes than this is a placeholder or a pattern, never 32 random bytes (those have about 30). */
export const FORM_DATA_KEY_MIN_DISTINCT = 16;

/** The 32 bytes of a FORM_DATA_KEY value, or why it cannot be one. Never says the value. */
export function formDataKeyBytes(raw: string | undefined): Uint8Array | 'missing' | 'format' | 'weak' {
  const v = (raw ?? '').trim();
  if (!v) return 'missing';
  if (!FORM_DATA_KEY_RE.test(v)) return 'format';
  const bin = atob(v.replace(/-/g, '+').replace(/_/g, '/').replace(/=$/, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  if (bytes.length !== 32) return 'format';
  return new Set(bytes).size < FORM_DATA_KEY_MIN_DISTINCT ? 'weak' : bytes;
}

const KEY_HOWTO = 'make one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"';

/** The form data keys, reported (never printed) when they cannot be used. With Supabase, no usable key means nothing is saved. */
function formDataKeys(src: Source, supabase: boolean, problems: string[]): Pick<Env, 'formDataKey' | 'formDataKeyPrevious'> {
  const formDataKey = (src.FORM_DATA_KEY ?? '').trim();
  const formDataKeyPrevious = (src.FORM_DATA_KEY_PREVIOUS ?? '').trim();
  const cur = formDataKeyBytes(formDataKey);
  if (cur === 'missing' && supabase) problems.push(`FORM_DATA_KEY is empty: with Supabase set, no form can be saved until it is (forms are never stored unencrypted); ${KEY_HOWTO}`);
  else if (typeof cur === 'string' && cur !== 'missing') {
    problems.push(`FORM_DATA_KEY must be 32 random bytes in base64${supabase ? ': no form can be saved until it is' : ': the in-memory store uses a random key instead'}; ${KEY_HOWTO}`);
  }
  const prev = formDataKeyBytes(formDataKeyPrevious);
  if (typeof prev === 'string' && prev !== 'missing') problems.push('FORM_DATA_KEY_PREVIOUS must be 32 random bytes in base64: forms written with the old key cannot be opened until it is');
  return { formDataKey, formDataKeyPrevious };
}

/** The store and the counter staff's sign-in. A half-set Supabase pair is reported: the app then keeps forms in memory. */
function storeAndCounter(src: Source, problems: string[]): Pick<Env, 'supabaseUrl' | 'supabaseServiceKey' | 'counterUsers' | 'counterPath' | 'counterSessionSecret' | 'submissionTtlHours' | 'formDataKey' | 'formDataKeyPrevious'> {
  const supabaseUrl = supabaseUrlFrom(src.SUPABASE_URL, problems);
  const supabaseServiceKey = (src.SUPABASE_SERVICE_ROLE_KEY ?? '').trim();
  if (!!src.SUPABASE_URL !== !!supabaseServiceKey) problems.push('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set together; forms are kept in memory until both are');
  const counterSessionSecret = (src.COUNTER_SESSION_SECRET ?? '').trim();
  if (counterSessionSecret && counterSessionSecret.length < 32) problems.push('COUNTER_SESSION_SECRET must be at least 32 characters; one is derived from COUNTER_USERS instead');
  const supabase = !!(supabaseUrl && supabaseServiceKey);
  return {
    supabaseUrl: supabase ? supabaseUrl : '',
    supabaseServiceKey: supabase ? supabaseServiceKey : '',
    counterUsers: (src.COUNTER_USERS ?? '').trim(),
    counterPath: counterPathFrom(src.COUNTER_PATH, problems),
    counterSessionSecret: counterSessionSecret.length >= 32 ? counterSessionSecret : '',
    submissionTtlHours: ttlHours(src.SUBMISSION_TTL_HOURS, problems),
    ...formDataKeys(src, supabase, problems),
  };
}

export function readEnv(src: Source = process.env): Env {
  const problems: string[] = [];
  const rawProvider = (src.LLM_PROVIDER || 'none').toLowerCase();
  let llmProvider: LlmProvider = 'none';
  if (rawProvider === 'gemini' || rawProvider === 'groq' || rawProvider === 'anthropic' || rawProvider === 'none') llmProvider = rawProvider;
  else problems.push('LLM_PROVIDER must be none, gemini, groq or anthropic');
  const llmTimeoutMs = num(src.LLM_TIMEOUT_MS, LLM_TIMEOUT_DEFAULT_MS, 'LLM_TIMEOUT_MS', problems);
  return {
    sarvamKey: src.SARVAM_API_KEY || '',
    sttModel: src.SARVAM_STT_MODEL || 'saaras:v4',
    ttsModel: src.SARVAM_TTS_MODEL || 'bulbul:v4-flash',
    ttsSpeaker: src.SARVAM_TTS_SPEAKER || 'shubh_enhi_companion',
    ttsSpeakers: speakersFrom(src, problems),
    ttsTemperature: range(src.SARVAM_TTS_TEMPERATURE, 0.01, 1, 'SARVAM_TTS_TEMPERATURE', problems),
    llmProvider,
    anthropicKey: src.ANTHROPIC_API_KEY || '',
    anthropicModel: src.ANTHROPIC_MODEL || 'claude-haiku-5-5',
    anthropicModelSmart: src.ANTHROPIC_MODEL_SMART || '',
    anthropicThinking: oneOf(src.ANTHROPIC_THINKING, ['off', 'adaptive'], ANTHROPIC_DEFAULTS.thinking, 'ANTHROPIC_THINKING', problems),
    anthropicEffort: oneOf(src.ANTHROPIC_EFFORT, ['low', 'medium'], ANTHROPIC_DEFAULTS.effort, 'ANTHROPIC_EFFORT', problems),
    anthropicCacheTtl: oneOf(src.ANTHROPIC_CACHE_TTL, ['5m', '1h'], ANTHROPIC_DEFAULTS.cacheTtl, 'ANTHROPIC_CACHE_TTL', problems),
    // Never longer than the shared wait, which the browser reads from /api/health.
    anthropicTimeoutMs: Math.min(llmTimeoutMs, num(src.ANTHROPIC_TIMEOUT_MS, llmTimeoutMs, 'ANTHROPIC_TIMEOUT_MS', problems)),
    geminiKey: src.GEMINI_API_KEY || '',
    geminiModel: src.GEMINI_MODEL || 'gemini-flash-lite-latest',
    geminiThinking: ['minimal', 'low', 'medium', 'high'].includes(src.GEMINI_THINKING ?? '') ? (src.GEMINI_THINKING as string) : '',
    groqKey: src.GROQ_API_KEY || '',
    // Groq's suggested model for its free and developer tiers.
    groqModel: src.GROQ_MODEL || 'openai/gpt-oss-20b',
    llmTimeoutMs,
    // Each route has its own limit. RATE_LIMIT_PER_MIN, one limit for every route, is not read: at its usual 30 a minute one
    // session outruns it.
    rateLimits: {
      stt: num(src.RATE_LIMIT_STT_PER_MIN, RATE_LIMIT_DEFAULTS.stt, 'RATE_LIMIT_STT_PER_MIN', problems),
      say: num(src.RATE_LIMIT_SAY_PER_MIN, RATE_LIMIT_DEFAULTS.say, 'RATE_LIMIT_SAY_PER_MIN', problems),
      interpret: num(src.RATE_LIMIT_INTERPRET_PER_MIN, RATE_LIMIT_DEFAULTS.interpret, 'RATE_LIMIT_INTERPRET_PER_MIN', problems),
    },
    ...storeAndCounter(src, problems),
    trustProxy: trustProxyFrom(src, problems),
    problems,
  };
}

export interface Capabilities {
  stt: boolean;
  tts: boolean;
  llm: boolean;
}

/** The model provider in use: the one LLM_PROVIDER names, if its key is set; otherwise null (the offline rules answer). */
export function activeLlm(e: Env): Exclude<LlmProvider, 'none'> | null {
  if (e.llmProvider === 'gemini' && e.geminiKey) return 'gemini';
  if (e.llmProvider === 'groq' && e.groqKey) return 'groq';
  if (e.llmProvider === 'anthropic' && e.anthropicKey) return 'anthropic';
  return null;
}

/** Which optional upgrades are on, for /api/health. */
export function capabilities(e: Env): Capabilities {
  const sarvam = !!e.sarvamKey;
  return { stt: sarvam, tts: sarvam, llm: activeLlm(e) !== null };
}
