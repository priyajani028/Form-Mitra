import { capabilities, readEnv } from '@/lib/env';

export const dynamic = 'force-dynamic';

/** Never reveals a key. `ok` is true whenever the app itself is up; the flags say which optional upgrades are on. */
export async function GET() {
  const env = readEnv();
  return Response.json({ ok: true, env: env.problems.length === 0, ...capabilities(env) });
}
