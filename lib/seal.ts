// Server only: a Client Component that imports this fails the build (Next resolves 'server-only' itself).
import 'server-only';
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { formDataKeyBytes, type Env } from './env';

/**
 * Encryption at rest for the forms sent to the counter, used only by lib/adapters/store/sealing.ts. Server only: never
 * imported by a page or a Client Component (scripts/check-chunks.mjs checks the build).
 *
 * Errors are SealError with a code only: never a value, a plaintext or key material. The derived keys are held in a
 * WeakMap of this module, so neither JSON nor a console print of a keyring shows them.
 */

/**
 * The envelope and its keys:
 * - AES-256-GCM with a random 12-byte IV for every write and a 16-byte tag.
 * - The master key is FORM_DATA_KEY (32 random bytes). HKDF-SHA256 derives three separate values from it: the encryption
 *   key, the key of the content MAC, and the key id (`kid`), a 6-byte fingerprint that names the key without revealing it.
 *   FORM_DATA_KEY_PREVIOUS, when set, is kept for reading only, so a key can be rotated without losing the forms still kept.
 * - The envelope is one string: `v1.<kid>.<iv>.<ciphertext>.<tag>` (hex kid, the rest base64url without padding).
 * - The additional data (AAD) binds the version, the kid and a context string: the row's submit key. A ciphertext copied
 *   into another row, or given another kid, does not decrypt.
 * - contentMac is an HMAC-SHA256 of the canonical JSON (sorted keys) of what was sealed, with the same context. The
 *   database compares MACs to tell "the same form again" without seeing the form (a random IV makes ciphertexts differ).
 */
const ALG = 'aes-256-gcm';
const VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KID_BYTES = 6;
const SALT = Buffer.from('form-mitra seal v1', 'utf8');

/** The most plaintext one envelope takes. A whole request body is at most 16 KB (MAX_BODY_BYTES), so a form always fits. */
export const MAX_PLAIN_BYTES = 24_576;
/** The longest envelope: `v1.` + kid + iv + ciphertext + tag and the dots. The database's check allows this much (MAX_SEALED_CHARS). */
export const MAX_SEALED_CHARS = 3 + KID_BYTES * 2 + 1 + 16 + 1 + Math.ceil((MAX_PLAIN_BYTES * 4) / 3) + 1 + 22;
/** The shape of an envelope; the migration's check on `sealed` uses the same pattern. */
export const ENVELOPE_RE = /^v1\.([0-9a-f]{12})\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]*)\.([A-Za-z0-9_-]{22})$/;

export type SealCode = 'format' | 'unknown_key' | 'auth' | 'too_large';
/** `format`: not an envelope (or not what was sealed); `unknown_key`: written with a key this server does not have; `auth`: changed, or the wrong key or context. */
export class SealError extends Error {
  constructor(public readonly code: SealCode) {
    super(`seal ${code}`);
    this.name = 'SealError';
  }
}

/** The derived keys of each SealKey, reachable only from this module (not a field: nothing can print or copy them). */
const material = new WeakMap<SealKey, { enc: Buffer; mac: Buffer }>();
const encKey = (k: SealKey) => material.get(k)!.enc;
const macKey = (k: SealKey) => material.get(k)!.mac;

/** One master key, by its kid. The keys derived from it stay inside this module. */
export class SealKey {
  readonly kid: string;
  constructor(master: Uint8Array) {
    if (master.length !== 32) throw new SealError('format');
    const derive = (info: string, len: number) => Buffer.from(hkdfSync('sha256', master, SALT, info, len));
    this.kid = derive('form-mitra/kid', KID_BYTES).toString('hex');
    material.set(this, { enc: derive('form-mitra/enc', 32), mac: derive('form-mitra/mac', 32) });
  }
}

/** The key new forms are sealed with, and every key forms may be opened with (the current one first). */
export interface Keyring {
  readonly current: SealKey;
  readonly keys: readonly SealKey[];
}

export function keyring(current: Uint8Array, ...previous: Uint8Array[]): Keyring {
  const cur = new SealKey(current);
  const keys = [cur];
  for (const p of previous) {
    const k = new SealKey(p);
    if (!keys.some((x) => x.kid === k.kid)) keys.push(k);
  }
  return { current: cur, keys };
}

/** A random key for this process only: the in-memory store's key when FORM_DATA_KEY is not set. */
export const randomKeyring = (): Keyring => keyring(randomBytes(32));

export type KeyProblem = 'missing' | 'format' | 'weak';

/**
 * The keyring from FORM_DATA_KEY (and FORM_DATA_KEY_PREVIOUS, for reading only), or why there is none. A previous key that
 * cannot be read is left out (lib/env.ts reports it): forms written with it then show as unreadable at the desk.
 */
export function keyringFrom(env: Pick<Env, 'formDataKey' | 'formDataKeyPrevious'>): { ok: true; keyring: Keyring } | { ok: false; problem: KeyProblem } {
  const cur = formDataKeyBytes(env.formDataKey);
  if (typeof cur === 'string') return { ok: false, problem: cur };
  const prev = formDataKeyBytes(env.formDataKeyPrevious);
  return { ok: true, keyring: typeof prev === 'string' ? keyring(cur) : keyring(cur, prev) };
}

const b64 = (b: Buffer) => b.toString('base64url');
/** base64url, refused unless it is the one canonical spelling of its bytes (so a changed padding bit is a change too). */
function fromB64(s: string, bytes?: number): Buffer {
  const b = Buffer.from(s, 'base64url');
  if (b64(b) !== s || (bytes !== undefined && b.length !== bytes)) throw new SealError('format');
  return b;
}
const aad = (kid: string, context: string) => Buffer.from(`form-mitra seal ${VERSION}\u0000${kid}\u0000${context}`, 'utf8');

/** Encrypts `plain` with the current key and a fresh random IV, bound to `context` (the row's submit key). */
export function seal(ring: Keyring, context: string, plain: string): string {
  const data = Buffer.from(plain, 'utf8');
  if (data.length > MAX_PLAIN_BYTES) throw new SealError('too_large');
  const k = ring.current;
  const iv = randomBytes(IV_BYTES);
  const c = createCipheriv(ALG, encKey(k), iv, { authTagLength: TAG_BYTES });
  c.setAAD(aad(k.kid, context));
  const ct = Buffer.concat([c.update(data), c.final()]);
  return [VERSION, k.kid, b64(iv), b64(ct), b64(c.getAuthTag())].join('.');
}

/** Decrypts an envelope with the key its kid names. Throws SealError: format, unknown_key or auth (changed, wrong key or context). */
export function unseal(ring: Keyring, context: string, envelope: unknown): string {
  const m = typeof envelope === 'string' && envelope.length <= MAX_SEALED_CHARS ? ENVELOPE_RE.exec(envelope) : null;
  if (!m) throw new SealError('format');
  const [, kid, ivText, ctText, tagText] = m;
  const iv = fromB64(ivText, IV_BYTES);
  const ct = fromB64(ctText);
  const tag = fromB64(tagText, TAG_BYTES);
  const k = ring.keys.find((x) => x.kid === kid);
  if (!k) throw new SealError('unknown_key');
  try {
    const d = createDecipheriv(ALG, encKey(k), iv, { authTagLength: TAG_BYTES });
    d.setAAD(aad(kid, context));
    d.setAuthTag(tag);
    return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
  } catch {
    // Node says only "unable to authenticate data"; nothing of the plaintext is returned or kept.
    throw new SealError('auth');
  }
}

/** JSON with sorted keys at every level, so the same content always gives the same text (and the same MAC). */
export const canonical = (v: unknown): string =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`
      : JSON.stringify(v ?? null);

/** HMAC-SHA256 (hex) of the canonical JSON of `value`, bound to `context`, with `key` (the current one unless given). */
export function contentMac(ring: Keyring, context: string, value: unknown, key: SealKey = ring.current): string {
  return createHmac('sha256', macKey(key)).update(`form-mitra mac ${VERSION}\u0000${context}\u0000`, 'utf8').update(canonical(value), 'utf8').digest('hex');
}

/** The MAC of `value` under every key of the ring, the current one first: the same form sent again matches any of them. */
export const contentMacs = (ring: Keyring, context: string, value: unknown): string[] => ring.keys.map((k) => contentMac(ring, context, value, k));
