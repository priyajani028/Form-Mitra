/**
 * The model's side of one turn, in the browser: interpretTurn() sends the sentence and the moment (modelContext) to
 * /api/interpret, waits at most `timeoutMs` (the server's own timeout plus a margin), and merges the reply with the offline label. A
 * holding line ("Okay…") is said once if the call runs past HOLD_AFTER_MS (the screen decides; afterHold trims the reply).
 */
import type { Interp, Say, Session } from '../types';
import { currentField, skillOf } from '../engine';
import { keypadOnly, maskPrivateNumbers } from '../privacy';
import type { TurnVia } from '../turnlog';
import { readReply, type ModelReply } from '../modelReply';
import type { Breaker } from '../breaker';
import type { FallbackReason, PreparedTurn, TurnReason } from './route';
import { mergeReply, whyReplyUnused } from './merge';

/**
 * How long a model turn may run before Mitra says a short holding line ("Okay…") once. A warm call often
 * answers in under a second; holding off until 800 ms keeps "Okay…" from delaying a reply that was nearly there, and still
 * breaks the silence about 1.3 to 1.6 s after the person stopped (speech to text comes first).
 */
export const HOLD_AFTER_MS = 800;

/** After the holding line ("Okay…") was said this turn, the reply does not open with another acknowledgement ("Got it."). */
export function afterHold<T extends { say: Say[] }>(out: T, held: boolean): T {
  return held && out.say[0]?.key.startsWith('ack.') ? { ...out, say: out.say.slice(1) } : out;
}

/** True when this turn will be sent to the model: not fast, nothing hidden, and a model is set. */
export const asksModel = (p: PreparedTurn, enabled: boolean): boolean => enabled && !p.fast && !p.masked && !p.privateEntry;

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
    ...(s.step === 'DOCS' && s.altAsk ? { altFor: s.altAsk.doc } : {}),
  };
}

export interface ModelDeps {
  /** A model is set on the server (/api/health). */
  enabled: boolean;
  /** How long to wait for /api/interpret before using the offline label. */
  timeoutMs: number;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** Skips the model for a while after it hung or failed twice in a row (lib/breaker.ts): the turn reports 'skipped'. */
  breaker?: Breaker;
}

export interface TurnResult {
  interp: Interp;
  /** fast: code answered with no call; llm: the model's label was used; local: the offline rules decided a turn the model was needed for. */
  via: TurnVia;
  /** The fast-path rule, why the model was asked, or why its answer was not used (see TurnReason). */
  reason: TurnReason;
}

/**
 * The label for one turn: the fast path with no call, else the model's, with the offline label as fallback. `via` is 'llm'
 * only when the model's label was used; a failed, refused, timed-out or unsure call, no model, or a hidden number reports
 * 'local', with the reason.
 */
export async function interpretTurn(s: Session, p: PreparedTurn, deps: ModelDeps): Promise<TurnResult> {
  // A hidden number means nothing in the sentence is used, so nothing is sent.
  if (p.masked) return { interp: p.local, via: 'local', reason: 'masked' };
  if (p.fast) return { interp: p.local, via: 'fast', reason: p.reason };
  if (p.privateEntry) return { interp: p.local, via: 'local', reason: 'masked' };
  if (!deps.enabled) return { interp: p.local, via: 'local', reason: 'no_model' };
  if (deps.breaker && !deps.breaker.allow()) return { interp: p.local, via: 'local', reason: 'skipped' };
  let reply: ModelReply | null = null;
  let fail: FallbackReason | null = null;
  let status = 0;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), deps.timeoutMs);
  try {
    const r = await deps.fetch('/api/interpret', {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: p.text, ctx: modelContext(s) }),
    });
    status = r.status;
    if (r.ok) reply = readReply(await r.json());
    else fail = 'http';
    if (!reply && !fail) fail = 'bad_reply';
  } catch {
    // Timeout or network: the offline label stands.
    fail = ctl.signal.aborted ? 'timeout' : 'error';
  } finally {
    clearTimeout(timer);
  }
  // No answer in time, no connection or a server error counts against the model; any reply, used or not, is an answer.
  deps.breaker?.report(!(fail === 'timeout' || status === 0 || status >= 500));
  fail ??= reply ? whyReplyUnused(s, p, reply) : 'bad_reply';
  return { interp: mergeReply(s, p, reply), via: fail ? 'local' : 'llm', reason: fail ?? p.reason };
}
