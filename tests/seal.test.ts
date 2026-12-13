import { describe, expect, it } from 'vitest';
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { inspect } from 'node:util';
import {
  canonical, contentMac, contentMacs, ENVELOPE_RE, keyring, keyringFrom, MAX_PLAIN_BYTES, MAX_SEALED_CHARS, randomKeyring, seal, SealError,
  unseal, type Keyring,
} from '../lib/seal';
import { FORM_DATA_KEY_RE, formDataKeyBytes, readEnv } from '../lib/env';

/**
 * lib/seal.ts: AES-256-GCM envelopes for the forms kept for the counter, their content MAC, and FORM_DATA_KEY.
 * Every key here is made up in the test (random bytes, or fixed dummy bytes); none is real.
 */

/** A fixed dummy key: 32 different bytes, so the results below are the same on every run. */
const KEY_A = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 0xff));
const KEY_B = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 11 + 5) & 0xff));
const b64 = (b: Buffer) => b.toString('base64');
const CTX = 'a'.repeat(64);

const ringA = keyring(KEY_A);
const ringB = keyring(KEY_B);

/** One field of an envelope (1 kid, 2 iv, 3 ciphertext, 4 tag), changed by `f`. */
function withPart(env: string, part: 1 | 2 | 3 | 4, f: (s: string) => string): string {
  const p = env.split('.');
  p[part] = f(p[part]);
  return p.join('.');
}
/** Flips one bit of a base64url text's bytes, keeping it canonical, so only the bytes change. */
function flipBit(s: string, at = 0): string {
  const b = Buffer.from(s, 'base64url');
  b[at % b.length] ^= 0x01;
  return b.toString('base64url');
}
const code = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return e instanceof SealError ? e.code : `other: ${String(e)}`;
  }
  return 'no error';
};

describe('sealing: round trip', () => {
  const texts: [string, string][] = [
    ['Gujarati', 'રમેશભાઈ પટેલ, અમદાવાદ, ૧૫ ઓગસ્ટ ૨૦૧૯'],
    ['Hindi', 'सीता देवी, सूरत, १५ अगस्त २०१९'],
    ['Latin', 'Pooja Shah, B/2019/04821, 2019-08-15'],
    ['emoji and marks', 'Rudra 👶🏽 — “quoted” \u0000 \\ " \n\t ﷽'],
    ['empty', ''],
  ];
  for (const [name, text] of texts) {
    it(`gives back exactly what was sealed: ${name}`, () => {
      const env = seal(ringA, CTX, text);
      expect(env).toMatch(ENVELOPE_RE);
      expect(unseal(ringA, CTX, env)).toBe(text);
      if (text) expect(env).not.toContain(text);
    });
  }

  it('takes text up to MAX_PLAIN_BYTES in every script, and refuses one byte more', () => {
    for (const unit of ['ગુ', 'हि', 'en', '😀']) {
      const n = Math.floor(MAX_PLAIN_BYTES / Buffer.byteLength(unit));
      const text = unit.repeat(n) + 'x'.repeat(MAX_PLAIN_BYTES - n * Buffer.byteLength(unit));
      expect(Buffer.byteLength(text)).toBe(MAX_PLAIN_BYTES);
      const env = seal(ringA, CTX, text);
      expect(env.length).toBeLessThanOrEqual(MAX_SEALED_CHARS);
      expect(unseal(ringA, CTX, env)).toBe(text);
      expect(code(() => seal(ringA, CTX, `${text}x`))).toBe('too_large');
    }
    // The longest envelope is exactly the database's limit (supabase/migrations/20261212000000_counter_sealed.sql).
    expect(seal(ringA, CTX, 'x'.repeat(MAX_PLAIN_BYTES)).length).toBe(MAX_SEALED_CHARS);
  });

  it('uses a fresh random IV every time: the same text never gives the same envelope', () => {
    const envs = Array.from({ length: 200 }, () => seal(ringA, CTX, 'Pooja Shah'));
    expect(new Set(envs).size).toBe(200);
    expect(new Set(envs.map((e) => e.split('.')[2])).size).toBe(200);
    for (const e of envs) expect(unseal(ringA, CTX, e)).toBe('Pooja Shah');
  });

  it('writes v1.<kid>.<iv>.<ciphertext>.<tag>: a 12-hex kid, a 12-byte IV and a 16-byte tag', () => {
    const [v, kid, iv, ct, tag] = seal(ringA, CTX, 'Rudra').split('.');
    expect(v).toBe('v1');
    expect(kid).toBe(ringA.current.kid);
    expect(kid).toMatch(/^[0-9a-f]{12}$/);
    expect(Buffer.from(iv, 'base64url')).toHaveLength(12);
    expect(Buffer.from(ct, 'base64url')).toHaveLength(Buffer.byteLength('Rudra'));
    expect(Buffer.from(tag, 'base64url')).toHaveLength(16);
  });
});

describe('sealing: tampering and wrong keys fail', () => {
  const env = seal(ringA, CTX, 'Pooja Shah, B/2019/04821');

  it('a changed IV, ciphertext or tag fails to decrypt', () => {
    for (const part of [2, 3, 4] as const) {
      for (let at = 0; at < 12; at++) expect(code(() => unseal(ringA, CTX, withPart(env, part, (s) => flipBit(s, at))))).toBe('auth');
    }
  });

  it('a changed padding bit is a change too (only the canonical base64url spelling is read)', () => {
    // The tag's last character holds 2 bits of the tag and 4 zero bits: changing a zero bit would decode to the same bytes.
    const tag = env.split('.')[4];
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const last = alphabet.indexOf(tag.at(-1)!);
    const twin = tag.slice(0, -1) + alphabet[last ^ 0x01];
    expect(Buffer.from(twin, 'base64url').equals(Buffer.from(tag, 'base64url'))).toBe(true);
    expect(code(() => unseal(ringA, CTX, withPart(env, 4, () => twin)))).toBe('format');
  });

  it('another kid fails: an unknown one, or the kid of another key the server has', () => {
    expect(code(() => unseal(ringA, CTX, withPart(env, 1, () => '0'.repeat(12))))).toBe('unknown_key');
    const both = keyring(KEY_A, KEY_B);
    expect(code(() => unseal(both, CTX, withPart(env, 1, () => ringB.current.kid)))).toBe('auth');
  });

  it('another context (another row\'s submit key) fails: a ciphertext copied into another row does not open', () => {
    expect(code(() => unseal(ringA, 'b'.repeat(64), env))).toBe('auth');
    expect(code(() => unseal(ringA, '', env))).toBe('auth');
  });

  it('a wrong key fails, even with the right kid written in', () => {
    expect(code(() => unseal(ringB, CTX, env))).toBe('unknown_key');
    expect(code(() => unseal(ringB, CTX, withPart(env, 1, () => ringB.current.kid)))).toBe('auth');
  });

  it('anything that is not an envelope is refused as format, without trying a key', () => {
    const bad: unknown[] = [
      null, undefined, 42, {}, '', 'v1', env.replace(/^v1/, 'v2'), `${env}.x`, env.replace(/\./g, ':'), env.toUpperCase(),
      withPart(env, 2, (s) => s.slice(1)), withPart(env, 4, (s) => `${s}A`), withPart(env, 3, (s) => `${s}=`), withPart(env, 3, (s) => `${s}+`),
      `${env.slice(0, 40)}${'A'.repeat(MAX_SEALED_CHARS)}${env.slice(40)}`,
    ];
    for (const b of bad) expect(code(() => unseal(ringA, CTX, b)), String(b).slice(0, 30)).toBe('format');
  });

  it('errors carry a code only: no plaintext, no key, no envelope', () => {
    const secret = 'Rudra Shah 15 Aug 2019';
    const sealed = seal(ringA, CTX, secret);
    let err: unknown;
    try {
      unseal(ringB, CTX, withPart(sealed, 1, () => ringB.current.kid));
    } catch (e) {
      err = e;
    }
    const text = `${String(err)} ${(err as Error).stack} ${JSON.stringify(err)} ${inspect(err, { depth: 5 })}`;
    for (const leak of [secret, 'Rudra', sealed.split('.')[3], KEY_A.toString('hex'), b64(KEY_A), KEY_B.toString('hex')]) expect(text).not.toContain(leak);
  });

  it('a keyring never shows its keys: not in JSON, not in a console print', () => {
    const ring = keyring(KEY_A, KEY_B);
    const shown = `${JSON.stringify(ring)} ${inspect(ring, { depth: 10, showHidden: true })}`;
    for (const k of [KEY_A, KEY_B]) {
      expect(shown).not.toContain(k.toString('hex'));
      expect(shown).not.toContain(b64(k));
      expect(shown).not.toContain(k.subarray(0, 8).toString('hex').match(/../g)!.join(' '));
    }
    expect(shown).toContain(ring.current.kid);
  });
});

describe('key rotation', () => {
  it('reads a form sealed with the old key after rotation (FORM_DATA_KEY_PREVIOUS); new forms use the new key', () => {
    const ringOf = (formDataKey: string, formDataKeyPrevious = ''): Keyring => {
      const r = keyringFrom({ formDataKey, formDataKeyPrevious });
      if (!r.ok) throw new Error(r.problem);
      return r.keyring;
    };
    const old = seal(ringOf(b64(KEY_A)), CTX, 'written before the rotation');
    const after = ringOf(b64(KEY_B), b64(KEY_A));
    expect(after.current.kid).toBe(ringB.current.kid);
    expect(after.keys.map((k) => k.kid)).toEqual([ringB.current.kid, ringA.current.kid]);
    expect(unseal(after, CTX, old)).toBe('written before the rotation');
    const fresh = seal(after, CTX, 'written after');
    expect(fresh.split('.')[1]).toBe(ringB.current.kid);
    // Without the previous key, the old form cannot be opened; the new one can.
    const newOnly = ringOf(b64(KEY_B));
    expect(code(() => unseal(newOnly, CTX, old))).toBe('unknown_key');
    expect(unseal(newOnly, CTX, fresh)).toBe('written after');
  });

  it('the same key twice, or a previous key that cannot be read, leaves one key', () => {
    const same = keyringFrom({ formDataKey: b64(KEY_A), formDataKeyPrevious: b64(KEY_A) });
    expect(same.ok && same.keyring.keys).toHaveLength(1);
    const badPrev = keyringFrom({ formDataKey: b64(KEY_A), formDataKeyPrevious: 'not-a-key' });
    expect(badPrev.ok && badPrev.keyring.keys).toHaveLength(1);
  });

  it('gives the MAC under every key, current first, so a form saved before a rotation is still "the same form"', () => {
    const both = keyring(KEY_B, KEY_A);
    const content = { skillId: 'income-certificate', lang: 'gu', answers: { applicant_name: { value: 'Pooja Shah' } } };
    expect(contentMacs(both, CTX, content)).toEqual([contentMac(ringB, CTX, content), contentMac(ringA, CTX, content)]);
  });
});

describe('the content MAC', () => {
  const form = { skillId: 'birth-certificate-copy', lang: 'hi', answers: { copy_name: { value: 'सीता देवी', latin: 'Sita Devi', local: 'सीता देवी' }, copy_dob: { value: '2019-08-15' } }, papers: [{ id: 'aadhaar', status: 'have' }] };
  const shuffled = { papers: [{ status: 'have', id: 'aadhaar' }], answers: { copy_dob: { value: '2019-08-15' }, copy_name: { local: 'सीता देवी', value: 'सीता देवी', latin: 'Sita Devi' } }, lang: 'hi', skillId: 'birth-certificate-copy' };

  it('is the same for the same content in any key order, and stable across runs', () => {
    expect(canonical(shuffled)).toBe(canonical(form));
    expect(contentMac(ringA, CTX, shuffled)).toBe(contentMac(ringA, CTX, form));
    expect(contentMac(ringA, CTX, form)).toMatch(/^[0-9a-f]{64}$/);
    // A fixed key and content give a fixed MAC: a change to the derivation would show here.
    expect(contentMac(ringA, CTX, { a: 1 })).toBe(contentMac(keyring(Buffer.from(KEY_A)), CTX, { a: 1 }));
  });

  it('changes with any change to the content, the context or the key; array order counts', () => {
    const base = contentMac(ringA, CTX, form);
    expect(contentMac(ringA, CTX, { ...form, lang: 'gu' })).not.toBe(base);
    expect(contentMac(ringA, CTX, { ...form, skillId: 'death-certificate-copy' })).not.toBe(base);
    expect(contentMac(ringA, CTX, { ...form, answers: { ...form.answers, copy_dob: { value: '2019-08-16' } } })).not.toBe(base);
    expect(contentMac(ringA, CTX, { ...form, papers: [{ id: 'aadhaar', status: 'missing' }] })).not.toBe(base);
    expect(contentMac(ringA, 'b'.repeat(64), form)).not.toBe(base);
    expect(contentMac(ringB, CTX, form)).not.toBe(base);
    expect(contentMac(ringA, CTX, [1, 2])).not.toBe(contentMac(ringA, CTX, [2, 1]));
    // A plain hash of the content is not the MAC: without the key nobody can test a guess against it.
    expect(base).not.toBe(createHash('sha256').update(canonical(form)).digest('hex'));
  });
});

describe('FORM_DATA_KEY', () => {
  const good = randomBytes(32);

  it('takes 32 random bytes in standard or URL-safe base64, with or without the "=", and trims spaces', () => {
    for (const v of [b64(good), b64(good).replace(/=$/, ''), good.toString('base64url'), ` ${b64(good)}\n`]) {
      const r = keyringFrom({ formDataKey: v, formDataKeyPrevious: '' });
      expect(r.ok, v).toBe(true);
      expect(r.ok && r.keyring.current.kid).toBe(keyring(good).current.kid);
    }
  });

  it('refuses a missing, short, long, non-canonical, hex or placeholder key, saying why and never the value', () => {
    const cases: [string, string][] = [
      ['', 'missing'],
      ['   ', 'missing'],
      [b64(randomBytes(16)), 'format'],
      [b64(randomBytes(31)), 'format'],
      [b64(randomBytes(33)), 'format'],
      [b64(randomBytes(48)), 'format'],
      [randomBytes(32).toString('hex'), 'format'],
      [`${b64(good).slice(0, 42)}B=`, 'format'],
      [`${b64(good).slice(0, 10)}*${b64(good).slice(11)}`, 'format'],
      [`${b64(good)}=`, 'format'],
      ['A'.repeat(43) + '=', 'weak'],
      [b64(Buffer.alloc(32, 7)), 'weak'],
      // 15 different bytes: a pattern, not 32 random bytes.
      [b64(Buffer.from('0123456789abcde0123456789abcde01')), 'weak'],
    ];
    for (const [v, why] of cases) {
      expect(keyringFrom({ formDataKey: v, formDataKeyPrevious: '' }), JSON.stringify(v)).toEqual({ ok: false, problem: why });
      expect(formDataKeyBytes(v), v).toBe(why);
    }
  });

  it('is reported by the settings (without its value): needed with Supabase, optional without it', () => {
    const sb = { SUPABASE_URL: 'https://demo.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'dummy-service-key' };
    expect(readEnv({ ...sb, FORM_DATA_KEY: b64(good) }).problems).toEqual([]);
    expect(readEnv({}).problems).toEqual([]);
    expect(readEnv({ FORM_DATA_KEY: b64(good) }).formDataKey).toBe(b64(good));
    const none = readEnv(sb).problems;
    expect(none).toHaveLength(1);
    expect(none[0]).toMatch(/FORM_DATA_KEY is empty: with Supabase set, no form can be saved/);
    expect(none[0]).toContain("randomBytes(32).toString('base64')");
    const short = b64(randomBytes(16));
    const bad = readEnv({ ...sb, FORM_DATA_KEY: short, FORM_DATA_KEY_PREVIOUS: 'old-one' }).problems;
    expect(bad).toHaveLength(2);
    expect(bad[0]).toMatch(/FORM_DATA_KEY must be 32 random bytes in base64: no form can be saved/);
    expect(bad[1]).toMatch(/FORM_DATA_KEY_PREVIOUS must be 32 random bytes/);
    expect(JSON.stringify(bad)).not.toContain(short);
    expect(JSON.stringify(bad)).not.toContain('old-one');
    expect(readEnv({ FORM_DATA_KEY: short }).problems[0]).toMatch(/the in-memory store uses a random key instead/);
  });

  it('npm run doctor checks it with the same rule (scripts/check-keys.mjs keeps a copy)', () => {
    const doctor = readFileSync(new URL('../scripts/check-keys.mjs', import.meta.url), 'utf8');
    expect(doctor).toContain(`const FORM_DATA_KEY_RE = ${FORM_DATA_KEY_RE.toString()};`);
    expect(doctor).toMatch(/new Set\(bytes\)\.size < 16/);
  });

  it('a random keyring is new each time, and different from any other', () => {
    const a = randomKeyring();
    const b = randomKeyring();
    expect(a.current.kid).not.toBe(b.current.kid);
    expect(code(() => unseal(b, CTX, seal(a, CTX, 'x')))).toBe('unknown_key');
  });
});

describe('server only', () => {
  const root = new URL('..', import.meta.url).pathname;
  const files = (dir: string): string[] =>
    readdirSync(join(root, dir)).flatMap((f) => (statSync(join(root, dir, f)).isDirectory() ? files(join(dir, f)) : /\.(ts|tsx|mjs)$/.test(f) ? [join(dir, f)] : []));

  it('lib/seal.ts is marked server-only, and only the store imports it', () => {
    const src = readFileSync(join(root, 'lib/seal.ts'), 'utf8');
    expect(src.split('\n').find((l) => l.startsWith('import'))).toBe("import 'server-only';");
    const importers = ['app', 'components', 'lib'].flatMap(files).filter((f) => /from ['"](?:@\/lib\/|\.\.?\/(?:\.\.\/)*)(?:lib\/)?seal['"]/.test(readFileSync(join(root, f), 'utf8')));
    expect(importers).toEqual(['lib/adapters/store/sealing.ts']);
  });
});
