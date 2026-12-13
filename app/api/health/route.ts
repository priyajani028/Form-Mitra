/**
 * GET /api/health: the app is up, and which optional services are on (the server's speech to text, its voice, a model),
 * whether every setting was usable (`env`), and how long the server waits for a model. Each page reads it once
 * (lib/voice/health.ts). It never reveals a key.
 */
import { capabilities, readEnv } from '@/lib/env';

export const dynamic = 'force-dynamic';

/**
 * Never reveals a key. `ok` is true whenever the app itself is up; the flags say which optional upgrades are on.
 * `llmTimeoutMs` lets the browser wait just longer than the server, so there is one timeout setting.
 */
export async function GET() {
  const env = readEnv();
  return Response.json({ ok: true, env: env.problems.length === 0, ...capabilities(env), llmTimeoutMs: env.llmTimeoutMs });
}
