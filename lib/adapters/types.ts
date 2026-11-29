import type { FaqId, Lang } from '../types';
import type { Pace } from '../voices';

/** Thrown when a feature needs an API key that is not set. The app falls back to the browser. */
export class KeyNotSet extends Error {
  constructor(public readonly what: string) {
    super(`${what} key not set`);
    this.name = 'KeyNotSet';
  }
}

/** Thrown when a vendor answers with an error or cannot be reached. */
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

export interface SttAdapter {
  transcribe(audio: Blob, lang: Lang): Promise<string>;
}

/** Optional choices for one sentence. Both are checked against lib/voices.ts before anything reaches the vendor. */
export interface TtsOptions {
  /** A voice id from lib/voices.ts. Unset means the server's own default (SARVAM_TTS_MODEL / SARVAM_TTS_SPEAKER). */
  voice?: string;
  pace?: Pace;
}

export interface TtsAdapter {
  speak(text: string, lang: Lang, slow: boolean, opts?: TtsOptions): Promise<{ audio: string; mime: string }>;
}

/** What the app tells the model about the moment, so it can label a sentence correctly. */
export interface InterpretContext {
  lang: Lang;
  step: string;
  awaiting: string;
  skillId: string | null;
  fieldId: string | null;
}

/** Everything here is a label or a literal quote of what was said. The engine and the parsers decide what to do with it. */
export interface InterpretResult {
  intent: string;
  value: string;
  fields: Record<string, string>;
  docs: Record<string, boolean>;
  service: string;
  faq: FaqId | '';
  confidence: number;
}

export interface InterpretAdapter {
  interpret(text: string, ctx: InterpretContext): Promise<InterpretResult | null>;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
