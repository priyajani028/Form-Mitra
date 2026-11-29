import { describe, expect, it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { isEntry, problemsIn, secretValues } from '../scripts/check-staged.mjs';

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

describe('commit guard start-up', () => {
  const self = fileURLToPath(new URL('../scripts/check-staged.mjs', import.meta.url));
  it('runs as the hook, stays quiet when imported, and runs the checks whenever it cannot tell', () => {
    expect(isEntry(self, self)).toBe(true);
    expect(isEntry(fileURLToPath(import.meta.url), self)).toBe(false);
    expect(isEntry(undefined, self)).toBe(true);
    expect(isEntry('/no/such/file.mjs', self)).toBe(true);
  });
});
