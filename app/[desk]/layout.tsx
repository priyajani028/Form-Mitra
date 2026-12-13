import '@/components/desk/desk.css';

/**
 * The [desk] segment answers every address the app has no page for (app/[desk]/page.tsx and [...rest]). It only adds the
 * desk's styles, the same on every answer, so a 404 at one address looks like a 404 at any other; the page decides.
 */
export default function DeskSegment({ children }: { children: React.ReactNode }) {
  return children;
}
