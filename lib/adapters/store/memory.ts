import 'server-only';
import { randomInt } from 'node:crypto';
import type { Env } from '../../env';
import { TOKEN_MAX, TOKEN_MIN } from '../../submit';
import { DONE_KEEP_MS, earlier, iso, LIST_MAX, sameTime, ttlMs } from './rules';
import { keyringFrom, openContent, randomKeyring, sealForm, submitKey, type Keyring } from './sealing';
import { StoreError, type Submission, type SubmissionMeta, type SubmissionStore } from './types';

/**
 * The no-key fallback: a Map in this server process (index.ts keeps it on globalThis, so a dev reload keeps it). Lost on
 * restart, and not shared between server instances: fine for one container, not for a serverless deployment.
 */

/** How many random tokens to try before giving up: with 9,000 tokens, failing 25 times needs the table nearly full. */
const TOKEN_TRIES = 25;
const newToken = (): string => String(randomInt(TOKEN_MIN, TOKEN_MAX + 1));

/** A kept form in memory: the meta, the submit key and the envelope with its MAC, as in the database. Never the form itself. */
export interface MemoryRow extends SubmissionMeta {
  submitKey: string;
  sealed: string;
  contentMac: string;
}

type MemoryEnv = Pick<Env, 'submissionTtlHours'> & Partial<Pick<Env, 'formDataKey' | 'formDataKeyPrevious'>>;

/**
 * The no-key fallback: everything in one Map, with the same rules as the database (unique live token and submission key),
 * sealed the same way. The key is FORM_DATA_KEY when it is valid, else `fallback`: a random key for this process (the
 * forms die with it anyway), so the app keeps working with no settings at all.
 */
export function memoryStore(env: MemoryEnv, rows: Map<string, MemoryRow> = new Map(), fallback: Keyring = randomKeyring()): SubmissionStore {
  const keys = keyringFrom({ formDataKey: env.formDataKey ?? '', formDataKeyPrevious: env.formDataKeyPrevious ?? '' });
  const ring = keys.ok ? keys.keyring : fallback;
  const isLive = (r: MemoryRow, now: Date) => Date.parse(r.expiresAt) > now.getTime();
  const meta = (r: MemoryRow): SubmissionMeta => ({
    id: r.id, token: r.token, status: r.status, createdAt: r.createdAt, updatedAt: r.updatedAt, seenAt: r.seenAt, doneAt: r.doneAt,
    handledBy: r.handledBy, expiresAt: r.expiresAt, resubmitted: r.resubmitted,
  });
  /** Decrypted for the desk: a fresh object each time, so changing it never changes the kept form. */
  const pub = (r: MemoryRow): Submission => {
    const { content, unreadable } = openContent(ring, r.submitKey, r.sealed, null);
    return { ...meta(r), ...content, unreadable };
  };
  const find = (pred: (r: MemoryRow) => boolean) => Array.from(rows.values()).find(pred) ?? null;
  const store: SubmissionStore = {
    kind: 'memory',
    async submit(form, now = new Date()) {
      await store.purgeExpired(now);
      const hash = submitKey(form.submissionId);
      const { sealed, macs } = sealForm(ring, hash, form);
      const expiresAt = iso(new Date(now.getTime() + ttlMs(env)));
      // By the key alone, as in the database: only an expired row is ever dropped (by the purge above), never a live one.
      // The same form again: its MAC matches (under the current key or the previous one).
      const cur = find((r) => r.submitKey === hash);
      if (cur && macs.includes(cur.contentMac)) return { submission: meta(cur), created: false, updated: false };
      if (cur) {
        Object.assign(cur, { sealed, contentMac: macs[0], status: 'new', updatedAt: iso(now), seenAt: null, doneAt: null, handledBy: null, expiresAt, resubmitted: true });
        return { submission: meta(cur), created: false, updated: true };
      }
      for (let i = 0; i < TOKEN_TRIES; i++) {
        const token = newToken();
        if (find((r) => r.token === token)) continue;
        const row: MemoryRow = {
          id: globalThis.crypto.randomUUID(), submitKey: hash, token, sealed, contentMac: macs[0],
          status: 'new', createdAt: iso(now), updatedAt: iso(now), seenAt: null, doneAt: null, handledBy: null, expiresAt, resubmitted: false,
        };
        rows.set(row.id, row);
        return { submission: meta(row), created: true, updated: false };
      }
      throw new StoreError('full');
    },
    async list(q, now = new Date()) {
      await store.purgeExpired(now);
      return Array.from(rows.values())
        .filter((r) => isLive(r, now) && (!q.since || Date.parse(r.updatedAt) > Date.parse(q.since)) && (!q.from || Date.parse(r.createdAt) >= Date.parse(q.from)))
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
        .slice(0, Math.min(q.limit ?? LIST_MAX, LIST_MAX))
        .map(pub);
    },
    async byToken(token, now = new Date()) {
      await store.purgeExpired(now);
      const r = find((x) => x.token === token && isLive(x, now));
      return r ? pub(r) : null;
    },
    async byId(id, now = new Date()) {
      const r = rows.get(id);
      return r && isLive(r, now) ? pub(r) : null;
    },
    async markSeen(id, by, now = new Date()) {
      const r = rows.get(id);
      if (!r || !isLive(r, now)) return null;
      if (r.status === 'new') Object.assign(r, { status: 'seen', seenAt: iso(now), updatedAt: iso(now), handledBy: by });
      return pub(r);
    },
    async markDone(id, by, seenUpdatedAt, now = new Date()) {
      const r = rows.get(id);
      if (!r || !isLive(r, now)) return { status: 'gone' };
      if (r.status === 'done') return { status: 'done', submission: pub(r) };
      if (!sameTime(r.updatedAt, seenUpdatedAt)) return { status: 'changed', submission: pub(r) };
      Object.assign(r, { status: 'done', doneAt: iso(now), updatedAt: iso(now), handledBy: by, expiresAt: earlier(r.expiresAt, iso(new Date(now.getTime() + DONE_KEEP_MS))) });
      return { status: 'done', submission: pub(r) };
    },
    async purgeExpired(now = new Date()) {
      let n = 0;
      for (const [id, r] of rows) {
        if (isLive(r, now)) continue;
        rows.delete(id);
        n++;
      }
      return n;
    },
  };
  return store;
}
