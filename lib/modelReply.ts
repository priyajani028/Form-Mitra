/**
 * The language model's reply, as the browser and the server both read it: the intents a model may return (LLM_INTENTS),
 * the intents that ask something (QUESTION_INTENTS), the acknowledgement ids (ACK_IDS), and readReply(), which re-checks
 * the reply from /api/interpret for shape in the browser. No vendor code and no key: safe to import from the engine and
 * from client components.
 */
import { MAX_FORM_CHOICES } from './catalogue';
import { isFaqId } from './faq';
import type { AckId, FaqId, Interp } from './types';

/**
 * The only intents a model may return. Anything else is discarded. The model only labels what was said:
 * the conversation engine decides what happens, and every value is re-checked by the same parsers as typed input.
 */
export const LLM_INTENTS = [
  'yes', 'no', 'repeat', 'slow', 'back', 'why', 'what', 'where', 'dont_have', 'skip', 'change',
  'question', 'doc', 'service', 'value', 'partial', 'spell',
] as const;
export type LlmIntent = (typeof LLM_INTENTS)[number];

export function isLlmIntent(v: unknown): v is LlmIntent {
  return typeof v === 'string' && (LLM_INTENTS as readonly string[]).includes(v);
}

/**
 * The intents that ask something: a question to Mitra, or why, what or where about the form. Only these may carry an
 * answer the model wrote from prepared texts, and a mixed turn carries one of these next to its answer, in `extra`.
 */
export const QUESTION_INTENTS = ['question', 'why', 'what', 'where'] as const;
export type QuestionIntent = (typeof QUESTION_INTENTS)[number];
export const isQuestionIntent = (v: unknown): v is QuestionIntent => typeof v === 'string' && (QUESTION_INTENTS as readonly string[]).includes(v);

/**
 * The acknowledgements a model may pick, said from i18n `ack.<id>` before the next question. Short, warm and
 * gender-neutral in all three languages; fixed texts, so their audio can be cached like any prepared line.
 */
export const ACK_IDS: readonly AckId[] = ['ok', 'thanks', 'got_it', 'noted', 'good'];
export const isAckId = (v: unknown): v is AckId => typeof v === 'string' && (ACK_IDS as readonly string[]).includes(v);

/** The longest string the browser keeps from each part of a reply, and the most items of each list. */
const REPLY_LIMITS = { intent: 20, value: 80, alt: 40, service: 60, ack: 40, answer: 400, sources: 6, choices: MAX_FORM_CHOICES } as const;

const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
const strings = (v: unknown, n: number): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, n) : []);
function record<T>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> {
  const out: Record<string, T> = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) if (ok(x)) out[k] = x;
  return out;
}

/** The server's answer, re-checked for shape: it is the model's output, already sanitized, but still untrusted here. */
export interface ModelReply {
  intent: string;
  value: string;
  fields: Record<string, string>;
  docs: Record<string, boolean>;
  /** A kind of paper brought instead (skills/papers.json), or "any" with a question. Checked again by the engine. */
  alt?: string;
  service: string;
  choices: string[];
  faq: FaqId | '';
  answer: string;
  sources: string[];
  ack: string;
  /** A question asked in the same sentence as an answer (a mixed turn), already guarded by the server. */
  extra?: Interp['extra'];
  confidence: number;
}

export function readReply(raw: unknown): ModelReply | null {
  if (!raw || typeof raw !== 'object') return null;
  const j = raw as Record<string, unknown>;
  const c = Number(j.confidence);
  const sources = strings(j.sources, REPLY_LIMITS.sources);
  const answer = str(j.answer, REPLY_LIMITS.answer);
  return {
    intent: str(j.intent, REPLY_LIMITS.intent),
    value: str(j.value, REPLY_LIMITS.value),
    fields: record(j.fields, (x): x is string => typeof x === 'string'),
    docs: record(j.docs, (x): x is boolean => typeof x === 'boolean'),
    ...(str(j.alt, REPLY_LIMITS.alt) ? { alt: str(j.alt, REPLY_LIMITS.alt) } : {}),
    service: str(j.service, REPLY_LIMITS.service),
    choices: strings(j.choices, REPLY_LIMITS.choices),
    faq: isFaqId(j.faq) ? j.faq : '',
    // An answer without its sources is not one the server kept.
    answer: sources.length ? answer : '',
    sources: answer ? sources : [],
    ack: str(j.ack, REPLY_LIMITS.ack),
    extra: readExtra(j.extra),
    confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0,
  };
}

/**
 * The `extra` of a reply, re-checked for shape in the browser: the server already sanitized and guarded it, but it is
 * still untrusted here. An answer without its sources is not one the server kept.
 */
export function readExtra(raw: unknown): Interp['extra'] | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!isQuestionIntent(r.intent)) return undefined;
  const sources = strings(r.sources, REPLY_LIMITS.sources);
  const answer = str(r.answer, REPLY_LIMITS.answer);
  return {
    intent: r.intent,
    ...(isFaqId(r.faq) ? { faq: r.faq } : {}),
    ...(answer && sources.length ? { answer, sources } : {}),
  };
}
