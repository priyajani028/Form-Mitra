/**
 * The desk page's POSTs to its own API (<base>/api/login, logout, open and done): JSON in, never cached. The list's
 * poll is a GET and lives in useEntriesPoll. When the server says the sign-in has gone, the page reloads, and the
 * server then answers with the sign-in form.
 */

type DeskRoute = 'login' | 'logout' | 'open' | 'done';

/** POSTs `body` as JSON (no body and no Content-Type when it is undefined). */
export function deskPost(base: string, route: DeskRoute, body?: unknown): Promise<Response> {
  const json = body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  return fetch(`${base}/api/${route}`, { method: 'POST', ...json, cache: 'no-store' });
}

/** Reloads the page; with the sign-in gone (or signed out), the server shows the sign-in form. */
export const reloadToSignIn = (): void => window.location.reload();
