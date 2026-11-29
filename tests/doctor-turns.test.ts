import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { mockAnthropicFetch } from '../lib/adapters/anthropic';
import { TURNS, runTurns } from '../scripts/doctor-turns';

/** `npm run doctor -- --turns`, run here against a fake network: it uses the app's own adapter and never prints a key. */

afterEach(() => vi.unstubAllGlobals());

describe('doctor --turns', () => {
  it('sends a dozen dummy sentences in three languages through the real adapter and reports cache reads', async () => {
    const seen = new Set<string>();
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { system: { text: string }[] };
      const prefix = body.system[0].text;
      const read = seen.has(prefix) ? 2000 : 0;
      seen.add(prefix);
      return mockAnthropicFetch({ intent: 'value', value: 'Aarav', fields: [], docs: [], service: '', choices: [], faq: '', sources: [], answer: '', ack: '', confidence: 0.9 }, 'end_turn', { cache_read_input_tokens: read, cache_creation_input_tokens: read ? 0 : 2000 })(url, init);
    });
    const lines: string[] = [];
    const failed = await runTurns({ LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'doctor-secret-key' }, { log: (l) => lines.push(l) });
    expect(failed).toBe(0);
    expect(TURNS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(TURNS.map((c) => c.ctx.lang))).toEqual(new Set(['gu', 'hi', 'en']));
    const out = lines.join('\n');
    expect(out.match(/ OK /g)).toHaveLength(TURNS.length);
    expect(out).toMatch(/cache_read=2000/);
    expect(out).toMatch(/turn\(s\) read the instruction from the prompt cache/);
    expect(out).not.toContain('doctor-secret-key');
    // Answers and acknowledgements are shown as word counts unless asked for.
    expect(out).not.toMatch(/answer="/);
  });
  it('is reachable from npm run doctor', () => {
    const doctor = readFileSync(new URL('../scripts/check-keys.mjs', import.meta.url), 'utf8');
    expect(doctor).toContain("process.argv.includes('--turns')");
    expect(doctor).toContain('./doctor-turns.ts');
  });
});
