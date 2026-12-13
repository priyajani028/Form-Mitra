import type { Session } from '../types';
import { buildPayload, newSubmissionId, SUBMISSION_ID, type SubmitPayload } from './payload';
import { TOKEN_RE } from './token';

/**
 * The browser's side of sending a form to the counter, for the token screen (app/token/page.tsx).
 * - sendForm: POST /api/submit once, with every failure named.
 * - sendSession: the whole send, with the submission id kept in sessionStorage (SUBMIT_KEY) and one quiet retry.
 * - editOpen: whether "Go back to edit" is still offered. Nothing here touches the network except through the given fetch.
 */

/** A send with no answer after this long is given up (and may still have been saved). */
const SEND_TIMEOUT_MS = 10_000;
/** One quiet retry after a failure that sending again may fix, before the person is told. */
const RETRY_AFTER_MS = 1200;

/**
 * Why sending failed, as the person is told: no network here, a fault the server reported before saving, too many sends
 * from this address (`busy`), the service busy for everyone (`overloaded`), a form it refused, or `unsure`: no clear
 * answer came back (a timeout, a dropped connection, a gateway error, an unreadable reply), so the form may or may not have
 * been saved. Sending again is always safe: the same submission id updates the same record and keeps its token.
 */
export type SendFailure = 'offline' | 'server' | 'busy' | 'overloaded' | 'invalid' | 'unsure';
export type SendResult = { ok: true; token: string; updated: boolean } | { ok: false; reason: SendFailure };

/**
 * Store failures the server reports before anything was written (lib/adapters/store StoreError codes). 'seal_key': the
 * server has no key to encrypt the form with, so it refused to store it at all.
 */
const NOT_SAVED = new Set(['key', 'schema', 'full', 'seal_key']);

/** POST /api/submit once. Every failure is named, so the token screen can say honestly what happened. */
export async function sendForm(
  payload: SubmitPayload,
  deps: { fetch: (url: string, init: RequestInit) => Promise<Response>; timeoutMs?: number; online?: () => boolean },
): Promise<SendResult> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), deps.timeoutMs ?? SEND_TIMEOUT_MS);
  try {
    const res = await deps.fetch('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctl.signal,
      cache: 'no-store',
    });
    if (res.status === 400 || res.status === 413 || res.status === 422) return { ok: false, reason: 'invalid' };
    const j = (await res.json().catch(() => null)) as { token?: unknown; updated?: unknown; code?: unknown; error?: unknown } | null;
    // 'busy' from the server: the shared caps are full, so the service is busy for everyone, not just this address.
    if (res.status === 429) return { ok: false, reason: j?.error === 'busy' ? 'overloaded' : 'busy' };
    if (!res.ok) return { ok: false, reason: res.status === 503 && NOT_SAVED.has(String(j?.code)) ? 'server' : 'unsure' };
    if (!j || typeof j.token !== 'string' || !TOKEN_RE.test(j.token)) return { ok: false, reason: 'unsure' };
    return { ok: true, token: j.token, updated: j.updated === true };
  } catch {
    // Nothing came back: a timeout or a dropped connection. The server may have saved it.
    return { ok: false, reason: deps.online?.() === false ? 'offline' : 'unsure' };
  } finally {
    clearTimeout(timer);
  }
}

/** Kept in sessionStorage next to the session: the submission id, and the token and payload signature of the last save. */
export const SUBMIT_KEY = 'formmitra.submit';
export interface SubmitState {
  id: string;
  token?: string;
  /** A short signature of the last payload saved, so a reload does not send the same answers twice. */
  sig?: string;
}

/** FNV-1a of the payload without its id: equal answers and papers give the same signature. Not a security measure. */
export function payloadSig(p: SubmitPayload): string {
  const text = JSON.stringify({ s: p.skillId, l: p.lang, a: p.answers, p: p.papers });
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadSubmitState(store: Store): SubmitState | null {
  try {
    const v = JSON.parse(store.getItem(SUBMIT_KEY) ?? 'null') as Partial<SubmitState> | null;
    if (!v || typeof v.id !== 'string' || !SUBMISSION_ID.test(v.id)) return null;
    return {
      id: v.id,
      ...(typeof v.token === 'string' && TOKEN_RE.test(v.token) ? { token: v.token } : {}),
      ...(typeof v.sig === 'string' ? { sig: v.sig } : {}),
    };
  } catch {
    return null;
  }
}

export function saveSubmitState(store: Store, st: SubmitState): void {
  try {
    store.setItem(SUBMIT_KEY, JSON.stringify(st));
  } catch {
    /* storage blocked: a reload sends again, and the server keeps the same token for the same id only if it was kept */
  }
}

/** What the token screen gets from one send: the token (or the same token found already saved), or the failure. */
export type SessionSend = { ok: true; token: string; updated: boolean; cached: boolean } | { ok: false; reason: SendFailure };

/**
 * The token screen's send, step by step: keep the submission id before the first try, so a retry, a reload or a send
 * after editing is the same form, never a second one; skip the network when exactly these answers were already saved;
 * send, and once more after a short wait if nothing clear came back. `alive` false (the screen moved on) stops it between
 * steps and gives null. Null too when the session cannot make a form.
 */
export async function sendSession(
  sess: Session,
  deps: {
    storage: Store;
    fetch: (url: string, init: RequestInit) => Promise<Response>;
    online: () => boolean;
    wait?: (ms: number) => Promise<void>;
    alive?: () => boolean;
    newId?: () => string;
  },
): Promise<SessionSend | null> {
  const alive = deps.alive ?? (() => true);
  const st = loadSubmitState(deps.storage) ?? { id: (deps.newId ?? newSubmissionId)() };
  saveSubmitState(deps.storage, st);
  const payload = buildPayload(sess, st.id);
  if (!payload) return null;
  const sig = payloadSig(payload);
  if (st.token && st.sig === sig) return { ok: true, token: st.token, updated: false, cached: true };
  const go = () => sendForm(payload, { fetch: deps.fetch, online: deps.online });
  let r = await go();
  if (!r.ok && (r.reason === 'server' || r.reason === 'unsure' || r.reason === 'offline') && deps.online()) {
    await (deps.wait ?? ((ms) => new Promise<void>((ok) => setTimeout(ok, ms))))(RETRY_AFTER_MS);
    if (!alive()) return null;
    r = await go();
  }
  if (!alive()) return null;
  if (!r.ok) return r;
  saveSubmitState(deps.storage, { id: st.id, token: r.token, sig });
  return { ok: true, token: r.token, updated: st.token === r.token, cached: false };
}

/** "Go back to edit" on the token screen: only in its first minute, so the next person at a shared tablet cannot reopen it. */
export const EDIT_WINDOW_SECS = 60;
export const editOpen = (secsLeft: number, totalSecs: number): boolean => secsLeft > totalSecs - EDIT_WINDOW_SECS;
