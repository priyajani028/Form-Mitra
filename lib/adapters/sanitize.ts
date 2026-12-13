/**
 * The safety gate on every model's answer: sanitize() keeps only known intents, known ids, short strings and a confidence
 * in 0..1, and passes any words the model wrote through the guards (lib/adapters/guards.ts). The adapters call it on the
 * parsed reply (parseJson) before anything reaches the browser.
 */
import { isFaqId, OFF_TOPIC, saidAsWritten } from '../faq';
import { catalogueEntry, MAX_FORM_CHOICES } from '../catalogue';
import { READY_SKILLS, getSkill, paperKind } from '../skills';
import { isLlmIntent, isQuestionIntent } from '../modelReply';
import type { FaqId, Lang } from '../types';
import { guardAck, guardAnswer } from './guards';
import { sourcesFor } from './citableTexts';
import type { InterpretContext, InterpretResult } from './types';

/** Intents whose turn may carry a short acknowledgement: the person answered something. */
export const ACK_INTENTS = ['value', 'doc', 'partial', 'service', 'yes', 'no'];
/** Intents that may carry a question asked in the same sentence (a mixed turn): an answer, or a change to one. */
export const EXTRA_HOSTS = [...ACK_INTENTS, 'change'];
/** At most this many change targets are kept from one sentence. */
export const CHANGE_MAX_TARGETS = 3;

/** The longest value kept. The most forms kept from "choices" is MAX_FORM_CHOICES (lib/catalogue.ts). */
const VALUE_MAX_CHARS = 80;

/** The model's text answer as JSON, or null when it is not JSON. */
export function parseJson(text: string | undefined): unknown {
  try {
    return JSON.parse(text ?? 'null');
  } catch {
    return null;
  }
}

const clip = (v: unknown, n = VALUE_MAX_CHARS): string => (typeof v === 'string' ? v.slice(0, n) : '');

/** The question asked next to an answer (a mixed turn), kept only for an answer-like turn and through the same guards as a question. */
function extraOf(raw: unknown, intent: string, supplied: Record<string, string>, lang: Lang): InterpretResult['extra'] {
  if (!EXTRA_HOSTS.includes(intent) || !raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const kind = isQuestionIntent(r.intent) ? r.intent : null;
  if (!kind) return undefined;
  const faq: FaqId | '' = isFaqId(r.faq) && (r.faq !== OFF_TOPIC || kind === 'question') ? r.faq : '';
  const answer = !saidAsWritten(faq) ? guardAnswer(r.answer, r.sources, supplied, lang) : null;
  return { intent: kind, ...(faq ? { faq } : {}), ...(answer ? { answer: answer.text, sources: answer.sources } : {}) };
}

/**
 * Model output is untrusted input: keep only known intents, known ids, short strings and a confidence in 0..1.
 * - An answer is kept only for a question, and only if it passes guardAnswer against the texts this request supplied; the
 *   question in `extra` (a mixed turn) likewise, and only next to an answer-like intent.
 * - An acknowledgement is an id from ACK_IDS, only for an answer-like intent.
 * - For a change, "fields" holds the details to change: a known field id, or "" when the person did not say
 *   which, mapped to the new value as said, or "" when they did not say one. "value" holds the first named field's id, as
 *   for why / what / where, so a client that reads only "value" still finds the target.
 */
export function sanitize(raw: unknown, ctx?: Partial<Pick<InterpretContext, 'skillId' | 'lang'>>): InterpretResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const skill = getSkill(ctx?.skillId ?? null);
  const lang: Lang = ctx?.lang ?? 'en';
  const fieldIds = new Set((skill ? skill.fields : READY_SKILLS.flatMap((s) => s.fields)).map((f) => f.id));
  const docIds = new Set(skill ? skill.documents.map((d) => d.id) : []);
  // "What is the weather today?" labelled what (or why, where) off the forms is a question off the forms: never help with the
  // question on screen.
  const said = isLlmIntent(r.intent) ? r.intent : 'unknown';
  const intent = r.faq === OFF_TOPIC && isQuestionIntent(said) ? 'question' : said;
  const fields: Record<string, string> = {};
  if (r.fields && typeof r.fields === 'object') {
    for (const [k, v] of Object.entries(r.fields as Record<string, unknown>)) {
      if (typeof v !== 'string') continue;
      if (intent === 'change') {
        if ((fieldIds.has(k) || k === '') && (k || v.trim()) && Object.keys(fields).length < CHANGE_MAX_TARGETS) fields[k] = clip(v.trim());
      } else if (fieldIds.has(k) && v.trim()) fields[k] = clip(v);
    }
  }
  const docs: Record<string, boolean> = {};
  if (r.docs && typeof r.docs === 'object') {
    for (const [k, v] of Object.entries(r.docs as Record<string, unknown>)) if (docIds.has(k) && typeof v === 'boolean') docs[k] = v;
  }
  const service = typeof r.service === 'string' && catalogueEntry(r.service) ? r.service : '';
  const offered = Array.isArray(r.choices) ? Array.from(new Set(r.choices.filter((x): x is string => typeof x === 'string' && !!catalogueEntry(x)))).slice(0, MAX_FORM_CHOICES) : [];
  // "Off the forms" is a question's prepared line (lib/faq.ts OFF_TOPIC): with any other label it means nothing, so it is dropped.
  const faq = isFaqId(r.faq) && (r.faq !== OFF_TOPIC || intent === 'question') ? r.faq : '';
  const supplied = sourcesFor(skill?.id ?? null, lang);
  // A question no prepared text answers gets the prepared "please ask the employee", never the model's words.
  // A question only the counter can answer (fees, time, hours, status...) gets its prepared line, never the model's words.
  const answer = isQuestionIntent(intent) && !saidAsWritten(faq) ? guardAnswer(r.answer, r.sources, supplied, lang) : null;
  const ack = ACK_INTENTS.includes(intent) ? guardAck(r.ack) : '';
  const extra = extraOf(r.extra, intent, supplied, lang);
  // A kind of paper brought instead: a known kind id, or "any" with a question. Anything else is dropped.
  const alt = r.alt === 'any' ? (isQuestionIntent(intent) ? 'any' : '') : typeof r.alt === 'string' && paperKind(r.alt) ? r.alt : '';
  const c = Number(r.confidence);
  const value = clip(r.value);
  const target = Object.keys(fields).find((k) => k !== '');
  return {
    intent,
    value: intent === 'change' && !fieldIds.has(value) ? target ?? value : value,
    fields,
    docs,
    ...(alt ? { alt } : {}),
    service,
    choices: !service && offered.length >= 2 ? offered : [],
    faq,
    answer: answer?.text ?? '',
    sources: answer?.sources ?? [],
    ack,
    ...(extra ? { extra } : {}),
    confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0,
  };
}
