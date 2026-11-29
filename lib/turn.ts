import type { FaqId, Interp, Session } from './types';
import { currentField, expectsYesNo, skillOf } from './engine';
import { hearsYesNo, localInterpret, plainYesNo } from './intents';
import { monthFromToken, normalizeDigits, parseByType, WORD_DIGITS } from './parsers';
import { keypadOnly, maskPrivateNumbers } from './privacy';
import { ASK_BELOW, isLlmIntent } from './thresholds';
import { isFaqId } from './faq';
import { groundedIn } from './grounding';
import { isNumberWord } from './numwords';
import type { InterpretVia } from './turnlog';

/**
 * One turn, from the words that came in to the label the engine acts on (design §2, D1; debate log 29 Nov "LLM-first").
 *
 * Every sentence goes to the language model, which picks the form, copies out values and answers questions from prepared
 * texts, except the fast path below, which code answers at once with no call (design §7). With no model, a timeout, an
 * error, a refusal, or a label below ASK_BELOW, the offline rules decide, as they always did. Either way the engine
 * (lib/engine.ts) validates, reads back and waits for a yes: a label never changes state by itself.
 */

/** Where the words came from. Keypad and taps (yes/no buttons, the date picker, the print button) never need a model. */
export type TurnSource = 'voice' | 'typed' | 'keypad' | 'tap';

export interface PreparedTurn {
  /** The sentence after private numbers were hidden: what is shown, sent and kept. */
  text: string;
  masked: boolean;
  /** A private number typed on the keypad for a keypad-only field: never shown, sent or masked. */
  privateEntry: boolean;
  source: TurnSource;
  /** How sure the speech recogniser was, when it said (browser recognition does; Sarvam's REST answer does not). */
  heardConfidence?: number;
  /** The offline rules' label: used on the fast path, and whenever the model is off, slow, failing or unsure. */
  local: Interp;
  /** True when code answers this turn with no model call. */
  fast: boolean;
}

/** Commands that only ever mean one thing, said in a few words: answered by code, never sent to a model. */
const COMMAND_WORDS: Partial<Record<Interp['intent'], number>> = { repeat: 4, slow: 5, back: 4, restart: 6 };
/** Field types whose values code recognises outright: registration numbers, digit strings and dates. */
const BARE_TYPES = new Set(['regno', 'digits', 'date']);
const LETTER_WORDS = new Set(['bi', 'bee', 'બી', 'बी']);
const NUMBER_HELPERS = new Set(['st', 'nd', 'rd', 'th', 'double', 'triple', 'ડબલ', 'ટ્રિપલ', 'डबल', 'ट्रिपल']);

/** How many words of the sentence are not part of a number (in digits or words), a date or a registration number. */
function wordsBesideValue(text: string): number {
  const toks = normalizeDigits(text)
    .replace(/(\p{L})(?=\d)/gu, '$1 ')
    .replace(/(\d)(?=\p{L})/gu, '$1 ')
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean);
  return toks.filter((tk) => {
    const low = tk.toLowerCase();
    if (/^\d+$/.test(tk) || /^[a-z]$/i.test(tk)) return false;
    if (WORD_DIGITS[low] !== undefined || WORD_DIGITS[tk] !== undefined || LETTER_WORDS.has(low) || NUMBER_HELPERS.has(low) || isNumberWord(tk)) return false;
    return monthFromToken(tk) === 0;
  }).length;
}

/**
 * A registration number, digit string or date that the field's parser accepts as it is, with at most one other word:
 * "B 2019 04821", "15 August 2019", "૧૫/૦૮/૨૦૧૯". A longer sentence ("she was born on the 15th, her name is Aarav") goes
 * to the model, which can also hear the other values in it.
 */
function bareValue(s: Session, text: string): boolean {
  const f = currentField(s);
  if (s.step !== 'FIELDS' || s.blocked || !f || !BARE_TYPES.has(f.type)) return false;
  return !!parseByType(f.type, text) && wordsBesideValue(text) <= 1;
}

/**
 * The fast path (design §7): turns code answers at once, with no model call.
 * - keypad entries and taps (yes/no buttons, date picker, print button); the name boxes, chips and tiles call the engine directly
 * - a plain yes or no where one is expected ("haan ji", "ના", "no, that's wrong"; not "no, it is Aarav")
 * - a bare language name, a language Mitra does not speak, a request for the desk helper
 * - short commands: repeat, slowly, back, start again, and print at the review
 * - a registration number, digit string or date the field's parser accepts outright
 * Everything else, typed or spoken, goes to the model when one is set.
 */
export function isFastPath(s: Session, text: string, local: Interp, source: TurnSource): boolean {
  if (source === 'keypad' || source === 'tap') return true;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  switch (local.intent) {
    case 'lang':
    case 'unsupported_lang':
    case 'human_help':
      return true;
    case 'repeat':
    case 'slow':
    case 'back':
    case 'restart':
      return words <= (COMMAND_WORDS[local.intent] ?? 0);
    case 'print':
      return s.step === 'REVIEW';
    case 'yes':
    case 'no':
      return expectsYesNo(s) && plainYesNo(text, s.step === 'DOCS');
    case 'value':
    case 'unknown':
      return bareValue(s, text);
    default:
      return false;
  }
}

/** Hides private numbers, labels the sentence with the offline rules, and decides whether the model is needed. */
export function prepareTurn(s: Session, raw: string, opts: { source: TurnSource; confidence?: number }): PreparedTurn {
  const field = currentField(s);
  // Aadhaar- or mobile-shaped numbers are hidden before they are shown, sent or kept. Only the keypad on a keypad-only field skips this.
  const privateEntry = opts.source === 'keypad' && keypadOnly(field);
  const allowLong = s.step === 'FIELDS' && s.awaiting === 'value' && !!field?.allowLongNumbers;
  const hidden = privateEntry ? { text: raw, masked: false } : maskPrivateNumbers(raw, { allowLong });
  let local: Interp = localInterpret(hidden.text, {
    step: s.step,
    expectYesNo: expectsYesNo(s),
    inField: s.step === 'FIELDS' && s.awaiting === 'value',
    skill: skillOf(s),
  });
  if (hidden.masked) local = { ...local, masked: true };
  // How sure the recogniser was (unknown for typed text and server speech). The engine decides what it means.
  if (opts.confidence !== undefined) local.confidence = opts.confidence;
  return {
    text: hidden.text,
    masked: hidden.masked,
    privateEntry,
    source: opts.source,
    heardConfidence: opts.confidence,
    local,
    fast: isFastPath(s, hidden.text, local, opts.source),
  };
}

/** What the browser tells the server about the moment: ids, and the value read back (never a keypad-only one). */
export function modelContext(s: Session): Record<string, unknown> {
  const f = currentField(s);
  const sk = skillOf(s);
  const confirming = s.step === 'FIELDS' && s.awaiting === 'confirm' && !!s.pending && !keypadOnly(f);
  return {
    lang: s.lang,
    step: s.step,
    awaiting: s.awaiting,
    skillId: s.skillId,
    fieldId: f?.id ?? null,
    gateId: s.step === 'GATES' ? sk?.gates[s.gateIdx]?.id ?? null : null,
    ...(confirming ? { readback: maskPrivateNumbers(s.pending ?? '', { allowLong: !!f?.allowLongNumbers }).text } : {}),
    ...(s.step === 'WELCOME' && s.choices?.length ? { choices: s.choices } : {}),
  };
}

/** The server's answer, re-checked for shape: it is the model's output, already sanitized, but still untrusted here. */
export interface ModelReply {
  intent: string;
  value: string;
  fields: Record<string, string>;
  docs: Record<string, boolean>;
  service: string;
  choices: string[];
  faq: FaqId | '';
  answer: string;
  sources: string[];
  ack: string;
  confidence: number;
}

const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 6) : []);
function record<T>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> {
  const out: Record<string, T> = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) if (ok(x)) out[k] = x;
  return out;
}

export function readReply(raw: unknown): ModelReply | null {
  if (!raw || typeof raw !== 'object') return null;
  const j = raw as Record<string, unknown>;
  const c = Number(j.confidence);
  const sources = strings(j.sources);
  const answer = str(j.answer, 400);
  return {
    intent: str(j.intent, 20),
    value: str(j.value, 80),
    fields: record(j.fields, (x): x is string => typeof x === 'string'),
    docs: record(j.docs, (x): x is boolean => typeof x === 'boolean'),
    service: str(j.service, 60),
    choices: strings(j.choices).slice(0, 3),
    faq: isFaqId(j.faq) ? j.faq : '',
    // An answer without its sources is not one the server kept.
    answer: sources.length ? answer : '',
    sources: answer ? sources : [],
    ack: str(j.ack, 40),
    confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0,
  };
}

/** Intents that name a target: a field id in "value", or a paper in "docs". */
const TARGETED = new Set(['change', 'why', 'what', 'where']);
/**
 * Before a form is under way the engine acts only on these; any other label would end in "which form?" again, so there the
 * offline label (which may have routed the request by its words) is kept instead.
 */
const AT_START: Record<string, Set<string>> = {
  WELCOME: new Set(['service', 'question', 'why', 'what', 'where', 'repeat', 'slow']),
  REQUEST: new Set(['service', 'yes', 'no', 'question', 'why', 'what', 'where', 'repeat', 'slow']),
};
/**
 * Whether the model's label may replace the offline one: sure enough (ASK_BELOW), something the engine acts on before a
 * form is under way, and at a rule question a yes or no only if the sentence holds a yes or no word (the offline rules then
 * say "I didn't catch a yes or no" and ask again). The rule's outcome itself is always decided by the pack.
 */
export function labelFits(s: Session, p: PreparedTurn, intent: string, confidence: number): boolean {
  if (confidence < ASK_BELOW) return false;
  if (AT_START[s.step] && !AT_START[s.step].has(intent)) return false;
  if (s.step === 'GATES' && (intent === 'yes' || intent === 'no') && !hearsYesNo(p.text)) return false;
  return true;
}

/** Turns where the words are a value for the current field, or a correction of the one read back. */
const VALUE_TURNS = new Set(['value', 'unknown', 'no', 'change']);
const nonEmpty = <T>(r: Record<string, T>): Record<string, T> | undefined => (Object.keys(r).length ? r : undefined);

/**
 * The model's values, kept only where they are grounded in the sentence (lib/grounding.ts): the value for the current field,
 * and each value for another field. An invented one is dropped, and the engine parses the sentence itself.
 */
function groundedValues(s: Session, p: PreparedTurn, j: ModelReply): { value: string; fields: Record<string, string> } {
  const fieldsOf = skillOf(s)?.fields ?? [];
  const f = currentField(s);
  const value = f && s.step === 'FIELDS' && j.value && groundedIn(f.type, j.value, p.text) ? j.value : '';
  const fields: Record<string, string> = {};
  for (const [id, v] of Object.entries(j.fields)) {
    const def = fieldsOf.find((x) => x.id === id);
    if (def && groundedIn(def.type, v, p.text)) fields[id] = v;
  }
  return { value, fields };
}

/**
 * The engine's input from the offline label and the model's reply. The model's label wins when it is sure enough
 * (ASK_BELOW); "unknown" or a failed call keeps the offline label.
 *
 * Recognition confidence (design §6, check 1): Sarvam's REST speech-to-text gives none, so for spoken words with no
 * recogniser confidence, the model's confidence on a value turn stands in for it. A garbled transcript then gets
 * "Did you say …?" (FLAG_BELOW) instead of a plain read-back. Typed text and taps carry no confidence and count as sure.
 */
export function mergeReply(s: Session, p: PreparedTurn, j: ModelReply | null): Interp {
  let i = p.local;
  if (j && isLlmIntent(j.intent) && labelFits(s, p, j.intent, j.confidence)) {
    const fieldIds = (skillOf(s)?.fields ?? []).map((f) => f.id);
    const ask = TARGETED.has(j.intent);
    // For change / why / what / where the model names its target: a field id in "value", or a paper in "docs".
    const named = ask && fieldIds.includes(j.value) ? j.value : undefined;
    const paper = ask && !named ? Object.keys(j.docs)[0] : undefined;
    const choices = j.choices.length >= 2 ? j.choices : undefined;
    const said = groundedValues(s, p, j);
    i = {
      ...i,
      intent: j.intent,
      value: j.intent === 'service' ? j.service || (choices ? '' : i.value) : named ? undefined : ask ? j.value || i.value : said.value || i.value,
      field: ask ? named ?? (paper ? undefined : i.field) : i.field,
      doc: ask ? paper ?? (named ? undefined : i.doc) : i.doc,
      fields: nonEmpty(said.fields),
      docs: nonEmpty(j.docs) ?? i.docs,
      faq: j.faq || undefined,
      choices,
      answer: j.answer || undefined,
      sources: j.answer ? j.sources : undefined,
      ack: j.ack || undefined,
    };
  }
  if (j && p.source === 'voice' && p.heardConfidence === undefined && s.step === 'FIELDS' && VALUE_TURNS.has(i.intent)) i = { ...i, confidence: j.confidence };
  return i;
}

export interface ModelDeps {
  /** A model is set on the server (/api/health). */
  enabled: boolean;
  /** How long to wait for /api/interpret before using the offline label. */
  timeoutMs: number;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

/**
 * The label for one turn: the fast path or the offline rules with no call, else the model's, with the offline label as
 * fallback. `via` is 'llm' only when the model's label was used; a failed, refused, timed-out or unsure call reports 'local'.
 */
export async function interpretTurn(s: Session, p: PreparedTurn, deps: ModelDeps): Promise<{ interp: Interp; via: InterpretVia }> {
  // A hidden number means nothing in the sentence is used, so nothing is sent (D9).
  if (p.fast || p.masked || p.privateEntry || !deps.enabled) return { interp: p.local, via: 'local' };
  let reply: ModelReply | null = null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), deps.timeoutMs);
  try {
    const r = await deps.fetch('/api/interpret', {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: p.text, ctx: modelContext(s) }),
    });
    if (r.ok) reply = readReply(await r.json());
  } catch {
    /* timeout or network: the offline label stands */
  } finally {
    clearTimeout(timer);
  }
  const used = !!reply && isLlmIntent(reply.intent) && labelFits(s, p, reply.intent, reply.confidence);
  return { interp: mergeReply(s, p, reply), via: used ? 'llm' : 'local' };
}
