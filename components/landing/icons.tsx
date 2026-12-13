/**
 * The landing page's icons. They draw in the colour of the text around them (currentColor) and keep the landing's
 * own sizes and line weights, so they are kept apart from the app's icons in components/Icons.tsx.
 *
 * Entry points: ResultIcon (the result cards), SearchIcon (the desk window's search box), MicIcon (the hero tablet),
 * PlayIcon and PauseIcon (the railway clip's button) and DemoIcon (the demo buttons).
 */

export type ResultIconName = 'heard' | 'ready' | 'check' | 'token';

const RESULT_PATHS: Record<ResultIconName, JSX.Element> = {
  heard: <><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>,
  ready: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M10 13h5M10 17h5" /></>,
  check: <><circle cx="12" cy="12" r="9" /><path d="m8 12.5 3 3 5-6" /></>,
  token: <><path d="M4 8a2 2 0 0 0 0 4v0a2 2 0 0 1 0 4v2h16v-2a2 2 0 0 1 0-4v0a2 2 0 0 0 0-4V6H4z" /><path d="M14 6v12" strokeDasharray="2 2" /></>,
};

/** A result card's line icon: a microphone (heard), a form (ready), a tick (check) or a ticket (token). */
export function ResultIcon({ name }: { name: ResultIconName }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {RESULT_PATHS[name]}
    </svg>
  );
}

/** A magnifying glass. */
export function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
      <circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" />
    </svg>
  );
}

/** A filled microphone at the text's size (1em). Its wrapper hides it from assistive tech. */
export function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z" /></svg>
  );
}

/** Two bars, on a 20-unit grid. */
export function PauseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect x="4" y="3" width="4" height="14" rx="1.5" fill="currentColor" />
      <rect x="12" y="3" width="4" height="14" rx="1.5" fill="currentColor" />
    </svg>
  );
}

/** A triangle pointing right, on a 20-unit grid. */
export function PlayIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M6 3.5v13l10.5-6.5z" fill="currentColor" />
    </svg>
  );
}

/** A screen with a play mark: the demo button. */
export function DemoIcon({ size = 24 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">
      <rect x="2.5" y="4" width="19" height="13" rx="2.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M10 8v5l4.5-2.5z" fill="currentColor" />
      <path d="M8 20.5h8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
