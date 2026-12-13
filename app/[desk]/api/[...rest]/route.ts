import { bareNotFound } from '@/lib/desk/server';

/**
 * Every other address under /<segment>/api/: the same bare 404 as a desk route gives where there is no desk, for every
 * method, so a desk route cannot be told from a missing one (lib/desk/server.ts).
 */
export const dynamic = 'force-dynamic';

const noRoute = (): Response => bareNotFound();
export { noRoute as GET, noRoute as POST, noRoute as PUT, noRoute as PATCH, noRoute as DELETE, noRoute as OPTIONS };
