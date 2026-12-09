import { notFound } from 'next/navigation';

/**
 * Every unknown address of two or more segments. The desk has no pages below its own, so this is always the app's ordinary
 * 404; it is here so that every unknown address, one segment or more, is answered by the same [desk] segment and looks
 * the same whether or not the desk is on (app/[desk]/page.tsx).
 */
export const dynamic = 'force-dynamic';

export default function Missing(): never {
  notFound();
}
