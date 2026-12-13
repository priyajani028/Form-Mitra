// Server only: a Client Component that imports this fails the build (Next resolves 'server-only' itself).
import 'server-only';
import type { FetchLike } from '../types';
import { memoryStore, type MemoryRow } from './memory';
import { randomKeyring, submitKey, type Keyring } from './sealing';
import { supabaseStore, type SupabaseEnv } from './supabase';
import type { SubmissionStore } from './types';

/**
 * Where confirmed forms wait for the counter. Server only: the browser never talks to the database. getStore picks one:
 * - supabase.ts: Supabase over its REST API, when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set.
 * - memory.ts: the no-key fallback, a Map in this server process. mock.ts: a test double whose every call fails.
 * - types.ts: what every store offers; rules.ts: what both stores do the same way; sealing.ts: encryption at rest.
 *
 * Rows live until `expires_at` (SUBMISSION_TTL_HOURS after the last send, or DONE_KEEP_MS after the counter marks one done).
 * Every query skips expired rows. Expired rows are deleted when the counter lists or opens forms (at most once a minute per
 * process), and by the database's own pg_cron job where it is on (supabase/migrations). Saving a form never waits for that.
 *
 * Encrypted at rest (lib/seal.ts). Everything about the person (the form's id, the language, the answers and the papers) is
 * sealed into one AES-256-GCM envelope, bound to the row's submit key, before it leaves the store; both stores keep only
 * that envelope, its content MAC and what the store needs to work (the token, the status, the times, the clerk's name). It is
 * decrypted only by the read methods, which only the desk's signed-in routes call (lib/desk/server.ts). Saving returns the
 * token and the times, never the form. With Supabase and no usable FORM_DATA_KEY, every call fails with 'seal_key'.
 */

export * from './types';
export { DONE_KEEP_MS, LIST_MAX } from './rules';
export { submitKey } from './sealing';
export { supabaseStore } from './supabase';
export { memoryStore } from './memory';
export { failingStore } from './mock';
export { storeFailure } from './failure';

const g = globalThis as unknown as {
  __formMitraRows?: Map<string, MemoryRow>;
  __formMitraStore?: { key: string; store: SubmissionStore };
  __formMitraRandomKey?: Keyring;
};

type StoreEnv = SupabaseEnv;

/** A one-way fingerprint of a secret (the same SHA-256 as submitKey), so the cache key never holds the secret itself. */
const fingerprint = (secret: string): string => (secret ? submitKey(secret) : '');

/**
 * Supabase when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are both set (lib/env.ts checks them), else the in-memory store.
 * The memory Map and its random key sit on globalThis, so a dev reload of this module keeps what was sent, still readable.
 */
export function createStore(env: StoreEnv, doFetch?: FetchLike): SubmissionStore {
  if (env.supabaseUrl && env.supabaseServiceKey) return supabaseStore(env, doFetch);
  g.__formMitraRows ??= new Map();
  g.__formMitraRandomKey ??= randomKeyring();
  return memoryStore(env, g.__formMitraRows, g.__formMitraRandomKey);
}

/** The store for this server process, made once per configuration (so the Supabase store's purge timer is shared). */
export function getStore(env: StoreEnv): SubmissionStore {
  const key = `${env.supabaseUrl}|${fingerprint(env.supabaseServiceKey)}|${env.submissionTtlHours}|${fingerprint(env.formDataKey)}|${fingerprint(env.formDataKeyPrevious)}`;
  if (g.__formMitraStore?.key !== key) g.__formMitraStore = { key, store: createStore(env) };
  return g.__formMitraStore.store;
}
