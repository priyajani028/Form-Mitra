import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { readEnv } from '@/lib/env';
import { COOKIE, readSession, sessionKey } from '@/lib/desk/auth';
import { deskMetadata, deskUsers, isDeskSegment } from '@/lib/desk/server';
import Desk from './Desk';
import SignIn from './SignIn';

/**
 * The counter desk, at a secret address: /<COUNTER_PATH>. This dynamic segment takes every one-segment address the app
 * has no page for (and [...rest] every deeper one), and answers notFound() unless the desk is on (COUNTER_PATH and
 * COUNTER_USERS both set) and the segment is COUNTER_PATH. So every unknown address, the desk's own with the desk off
 * included, goes through this same segment to the app's ordinary 404, with no desk title, robots tag or header.
 * Linked from nowhere. Rendered on every request, so the environment is read at run time.
 */
export const dynamic = 'force-dynamic';

type Props = { params: { desk: string } };

export function generateMetadata({ params }: Props): Metadata {
  return deskMetadata(params.desk);
}

/** Signed in (a valid cookie): the desk. Otherwise only the sign-in form, with nothing else on the page. */
export default function DeskPage({ params }: Props) {
  const env = readEnv();
  if (!isDeskSegment(params.desk, env)) notFound();
  const base = `/${env.counterPath}`;
  const user = readSession(cookies().get(COOKIE)?.value, sessionKey(env), deskUsers(env));
  return user ? <Desk user={user} base={base} /> : <SignIn base={base} />;
}
