/**
 * What every vendor adapter shares: the interfaces (SttAdapter, TtsAdapter, InterpretAdapter), the context and result of a
 * model call, and the errors (KeyNotSet when a key is missing, UpstreamError when a vendor fails) with the status each maps to.
 */
import type { AckId, FaqId, Interp, Lang } from '../types';
import type { Pace } from '../voiceCatalog';

/** Thrown when a feature needs an API key that is not set. The app falls back to the browser. */
export class KeyNotSet extends Error {
  constructor(public readonly what: string) {
    super(`${what} key not set`);
    this.name = 'KeyNotSet';
  }
}

/** The kind of vendor failure, which sets the status our own route answers with (STATUS_FOR). */
export type UpstreamCode = 'credit' | 'key' | 'bad_input' | 'rate_limit' | 'timeout' | 'vendor';

/** HTTP status we answer our own client with, per kind of vendor failure. */
export const STATUS_FOR: Record<UpstreamCode, number> = {
  credit: 503,
  key: 503,
  bad_input: 422,
  rate_limit: 429,
  timeout: 504,
  vendor: 502,
};

export function codeForStatus(status: number): UpstreamCode {
  if (status === 402) return 'credit';
  if (status === 401 || status === 403) return 'key';
  if (status === 400 || status === 422) return 'bad_input';
  if (status === 429) return 'rate_limit';
  return 'vendor';
}

/**
 * Thrown when a vendor answers with an error or cannot be reached.
 * `detail` is the vendor's own explanation of the request (never user content); it is for server logs only.
 */
export class UpstreamError extends Error {
  constructor(message: string, public readonly code: UpstreamCode = 'vendor', public readonly detail?: string, public readonly vendorStatus?: number) {
    super(message);
    this.name = 'UpstreamError';
  }
  get status(): number {
    return STATUS_FOR[this.code];
  }
}

/** Builds the error for a non-2xx vendor response, reading the vendor's message if it sent one. */
export async function failFrom(res: Response, what: string): Promise<UpstreamError> {
  const detail = await res
    .json()
    .then((j: { error?: { message?: unknown }; message?: unknown }) => {
      const m = j?.error?.message ?? j?.message;
      return typeof m === 'string' ? m.slice(0, 300) : undefined;
    })
    .catch(() => undefined);
  return new UpstreamError(`${what} answered ${res.status}`, codeForStatus(res.status), detail, res.status);
}

export const isTimeout = (e: unknown): boolean => e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');

/** A token count from a vendor's usage report, 0 when missing. */
export const tokenCount = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export interface SttAdapter {
  transcribe(audio: Blob, lang: Lang): Promise<string>;
}

/** Optional choices for one sentence. Both are checked against lib/voiceCatalog.ts before anything reaches the vendor. */
export interface TtsOptions {
  /** A voice id from lib/voices.json. Unset means the server's own default (SARVAM_TTS_MODEL / SARVAM_TTS_SPEAKER). */
  voice?: string;
  pace?: Pace;
}

export interface TtsAdapter {
  speak(text: string, lang: Lang, slow: boolean, opts?: TtsOptions): Promise<{ audio: string; mime: string }>;
}

/**
 * What the app tells the model about the moment, so it can label a sentence correctly. The server builds the instruction
 * from the ids here (skill, field, gate, language), never from text the browser sends; the sentence and the value read back
 * are data in the per-turn message.
 */
export interface InterpretContext {
  lang: Lang;
  step: string;
  awaiting: string;
  skillId: string | null;
  fieldId: string | null;
  /** At a rule question: its id in the pack. */
  gateId?: string | null;
  /** At a read-back: the value read out and waiting for a yes. Never a keypad-only number; masked like the sentence. */
  readback?: string;
  /** Forms just offered after a request that fitted several (catalogue ids). */
  choices?: string[];
  /** At the papers step: the paper whose alternatives Mitra just offered ("Do you have one of these?"). */
  altFor?: string | null;
}

/** Token counts from the vendor, for the server log and the doctor. Never sent to the browser. */
export interface ModelUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** The model that answered, when the provider has more than one in use (Claude's fast and smart tiers). */
  model?: string;
}

/**
 * Everything here is a label, a literal quote of what was said, or a rewording of prepared texts that passed the guards
 * in lib/adapters/guards.ts. The engine and the parsers decide what to do with it.
 */
export interface InterpretResult {
  intent: string;
  value: string;
  fields: Record<string, string>;
  docs: Record<string, boolean>;
  /** A kind of paper from skills/papers.json brought instead of one of the form's papers, or "any" with a question. Absent otherwise. */
  alt?: string;
  service: string;
  /** Two or three catalogue ids when a request fits several forms equally; otherwise empty. */
  choices: string[];
  faq: FaqId | '';
  /** For question / why / what / where: a short answer that rewords only the prepared texts in `sources`, or ''. */
  answer: string;
  /** The keys of the prepared texts the answer rewords. Every one was supplied in the request. Empty without an answer. */
  sources: string[];
  /** For an understood answer, the id of a fixed acknowledgement said from i18n `ack.<id>`, or ''. */
  ack: AckId | '';
  /** A question asked in the same sentence as an answer (a mixed turn), checked like a question's answer. Absent otherwise. */
  extra?: Interp['extra'];
  confidence: number;
  usage?: ModelUsage;
}

export interface InterpretAdapter {
  interpret(text: string, ctx: InterpretContext): Promise<InterpretResult | null>;
  /**
   * Optional: loads the instruction for this form and language into the vendor's prompt cache, so the next real turn reads
   * it warm. Resolves to the token counts, or null when there was nothing to do. Never sees a sentence.
   */
  warm?(ctx: Pick<InterpretContext, 'lang' | 'skillId'>): Promise<ModelUsage | null>;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
