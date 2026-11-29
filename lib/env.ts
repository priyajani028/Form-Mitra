/**
 * Typed, validated environment. Every value is optional: the app starts and works with none set.
 * A bad value (for example an unknown LLM_PROVIDER) is reported in `problems` and falls back to a safe default.
 * Server only: never import this from client code, and never prefix a secret with NEXT_PUBLIC_.
 */
import { LLM_TIMEOUT_DEFAULT_MS } from './thresholds';
import { DEFAULT_VOICES, findVoice } from './voices';
import type { Lang } from './types';

export type LlmProvider = 'none' | 'gemini' | 'groq' | 'anthropic';

/** The routes that call a vendor. Each has its own per-address bucket, so a busy voice cannot starve the model, or the reverse. */
export type RateRoute = 'stt' | 'say' | 'interpret';

/**
 * Calls per minute per address, per route. High enough for one fast session on a tablet behind a shared address (NAT):
 * Mitra asks the server voice for every line it says (several per turn), the model for most turns, and listening once per turn.
 */
export const RATE_LIMIT_DEFAULTS: Record<RateRoute, number> = { stt: 60, say: 240, interpret: 120 };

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
  /** Claude model id, for example claude-haiku-5-5. */
  anthropicModel: string;
  geminiKey: string;
  geminiModel: string;
  /** Optional: minimal, low, medium or high. Gemini 3 models think before answering, which is slow; "minimal" or "low" speeds them up. */
  geminiThinking: string;
  groqKey: string;
  groqModel: string;
  llmTimeoutMs: number;
  /** Calls per minute per address on each vendor route (RATE_LIMIT_STT_PER_MIN, RATE_LIMIT_SAY_PER_MIN, RATE_LIMIT_INTERPRET_PER_MIN). */
  rateLimits: Record<RateRoute, number>;
  problems: string[];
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

export function readEnv(src: Source = process.env): Env {
  const problems: string[] = [];
  const rawProvider = (src.LLM_PROVIDER || 'none').toLowerCase();
  let llmProvider: LlmProvider = 'none';
  if (rawProvider === 'gemini' || rawProvider === 'groq' || rawProvider === 'anthropic' || rawProvider === 'none') llmProvider = rawProvider;
  else problems.push('LLM_PROVIDER must be none, gemini, groq or anthropic');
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
    geminiKey: src.GEMINI_API_KEY || '',
    geminiModel: src.GEMINI_MODEL || 'gemini-flash-lite-latest',
    geminiThinking: ['minimal', 'low', 'medium', 'high'].includes(src.GEMINI_THINKING ?? '') ? (src.GEMINI_THINKING as string) : '',
    groqKey: src.GROQ_API_KEY || '',
    // llama-3.1-8b-instant was retired on Groq's free and developer tiers on 16 Aug 2026; Groq names this as its replacement.
    groqModel: src.GROQ_MODEL || 'openai/gpt-oss-20b',
    llmTimeoutMs: num(src.LLM_TIMEOUT_MS, LLM_TIMEOUT_DEFAULT_MS, 'LLM_TIMEOUT_MS', problems),
    // The old shared RATE_LIMIT_PER_MIN is no longer read: a .env copied from the old example would hold 30, which one session outruns.
    rateLimits: {
      stt: num(src.RATE_LIMIT_STT_PER_MIN, RATE_LIMIT_DEFAULTS.stt, 'RATE_LIMIT_STT_PER_MIN', problems),
      say: num(src.RATE_LIMIT_SAY_PER_MIN, RATE_LIMIT_DEFAULTS.say, 'RATE_LIMIT_SAY_PER_MIN', problems),
      interpret: num(src.RATE_LIMIT_INTERPRET_PER_MIN, RATE_LIMIT_DEFAULTS.interpret, 'RATE_LIMIT_INTERPRET_PER_MIN', problems),
    },
    problems,
  };
}

export interface Capabilities {
  stt: boolean;
  tts: boolean;
  llm: boolean;
}

export function capabilities(e: Env): Capabilities {
  const sarvam = !!e.sarvamKey;
  const llm = (e.llmProvider === 'gemini' && !!e.geminiKey) || (e.llmProvider === 'groq' && !!e.groqKey) || (e.llmProvider === 'anthropic' && !!e.anthropicKey);
  return { stt: sarvam, tts: sarvam, llm };
}
