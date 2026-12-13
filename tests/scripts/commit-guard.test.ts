import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { isEntry, problemsIn, secretValues } from '@/scripts/check-staged.mjs';

// A made-up env file. None of these values is real.
const ENV = [
  '# comment line',
  'SARVAM_API_KEY=sarvam-test-value-123',
  'GROQ_API_KEY="gsk-test-value-4567"',
  'SESSION_SECRET=not-a-real-secret',
  'GITHUB_TOKEN=tok-test-value-89',
  'ADMIN_PASSWORD=pass-test-value',
  'SARVAM_STT_MODEL=saaras:v4',
  'SARVAM_TTS_SPEAKER=shubh_enhi_companion',
  'GEMINI_MODEL=gemini-flash-lite-latest',
  'LLM_PROVIDER=gemini',
  'LLM_TIMEOUT_MS=60000000',
  'SHORT_KEY=abc',
].join('\n');

describe('commit guard', () => {
  it('collects only the values of KEY, SECRET, TOKEN and PASSWORD variables', () => {
    expect([...secretValues(ENV)].sort()).toEqual(['gsk-test-value-4567', 'not-a-real-secret', 'pass-test-value', 'sarvam-test-value-123', 'tok-test-value-89']);
  });

  it('lets a file that mentions a model or voice name from your .env through', () => {
    const local = secretValues(ENV);
    expect(problemsIn('lib/env.ts', "sttModel: src.SARVAM_STT_MODEL || 'saaras:v4', speaker: 'shubh_enhi_companion'", local)).toEqual([]);
  });

  it('still stops a secret value, a committed env file, a well-known key shape and a filled-in example', () => {
    const local = secretValues(ENV);
    expect(problemsIn('lib/x.ts', 'const k = "sarvam-test-value-123";', local)).toHaveLength(1);
    expect(problemsIn('.env', '', local)[0]).toMatch(/env files must not be committed/);
    expect(problemsIn('config/.env.local', '', local)[0]).toMatch(/env files must not be committed/);
    expect(problemsIn('a.ts', `const g = "AIza${'x'.repeat(35)}";`, local)[0]).toMatch(/Google API key/);
    expect(problemsIn('a.ts', `const g = "gsk_${'a'.repeat(24)}";`, local)[0]).toMatch(/Groq API key/);
    expect(problemsIn('.env.example', 'GROQ_API_KEY=abc\nGROQ_MODEL=openai/gpt-oss-20b', local)).toEqual(['.env.example: GROQ_API_KEY must have no value']);
    expect(problemsIn('.env.example', 'GROQ_API_KEY=\nGROQ_MODEL=', local)).toEqual([]);
  });
});

describe('commit guard: counter desk secrets', () => {
  // Built from parts so this file never holds a whole key shape. None of these values is real.
  const users = ['COUNTER_USERS="desk1:', 'first-test-pass,desk2:', 'second-test-pass"'].join('');
  it('treats COUNTER_USERS as a secret, with each password on its own', () => {
    const local = secretValues(`${users}\nCOUNTER_SESSION_SECRET=${'s'.repeat(40)}\nSUPABASE_URL=https://demo.supabase.co`);
    expect(local.has('first-test-pass')).toBe(true);
    expect(local.has('second-test-pass')).toBe(true);
    expect(local.has('s'.repeat(40))).toBe(true);
    expect(local.has('https://demo.supabase.co')).toBe(false);
    expect(problemsIn('notes.md', 'the desk password is second-test-pass', local)).toHaveLength(1);
  });
  it('treats COUNTER_PATH as a secret: its value never goes into a commit, nor into the example', () => {
    const local = secretValues('COUNTER_PATH=desk-test-path-q8\nSUBMISSION_TTL_HOURS=24');
    expect([...local]).toEqual(['desk-test-path-q8']);
    expect(problemsIn('README.md', 'open https://centre.example/desk-test-path-q8', local)).toHaveLength(1);
    expect(problemsIn('.env.example', 'COUNTER_PATH=desk-test-path-q8', new Set())).toEqual(['.env.example: COUNTER_PATH must have no value']);
    expect(problemsIn('.env.example', 'COUNTER_PATH=\nCOUNTER_USERS=', new Set())).toEqual([]);
  });
  it('stops a Supabase secret key, a JWT and a scrypt password hash, and a filled-in COUNTER_USERS in the example', () => {
    expect(problemsIn('a.ts', `k = "${['sb', 'secret', 'abcdefghijklmnop1234'].join('_')}"`, new Set())[0]).toMatch(/Supabase secret key/);
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJyb2xlIjoic2VydmljZV9yb2xlIn0', 'abcdefghijklmnopqrstuvwxyz'].join('.');
    expect(problemsIn('a.ts', jwt, new Set())[0]).toMatch(/JWT/);
    expect(problemsIn('a.ts', ['scrypt', 'A'.repeat(22), 'B'.repeat(43)].join(':'), new Set())[0]).toMatch(/password hash/);
    expect(problemsIn('.env.example', 'COUNTER_USERS=desk1:pw', new Set())).toEqual(['.env.example: COUNTER_USERS must have no value']);
    expect(problemsIn('.env.example', 'SUPABASE_SERVICE_ROLE_KEY=x\nSUPABASE_URL=\nCOUNTER_USERS=\nSUBMISSION_TTL_HOURS=24', new Set())).toEqual(['.env.example: SUPABASE_SERVICE_ROLE_KEY must have no value']);
  });
});

describe('commit guard start-up', () => {
  const self = fileURLToPath(new URL('../../scripts/check-staged.mjs', import.meta.url));
  it('runs as the hook, stays quiet when imported, and runs the checks whenever it cannot tell', () => {
    expect(isEntry(self, self)).toBe(true);
    expect(isEntry(fileURLToPath(import.meta.url), self)).toBe(false);
    expect(isEntry(undefined, self)).toBe(true);
    expect(isEntry('/no/such/file.mjs', self)).toBe(true);
  });
});
