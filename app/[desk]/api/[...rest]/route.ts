import { missing } from '@/lib/counter';

/**
 * Every other address under /<segment>/api/: the same bare 404 as a desk route gives where there is no desk, for every
 * method, so a desk route cannot be told from a missing one (lib/counter.ts).
 */
export const dynamic = 'force-dynamic';

const gone = (): Response => missing();
export { gone as GET, gone as POST, gone as PUT, gone as PATCH, gone as DELETE, gone as OPTIONS };
