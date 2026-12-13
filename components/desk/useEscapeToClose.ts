import { useEffect, useRef } from 'react';

/**
 * While a form is open, Escape closes it (on the real desk and the demo). `open` is the open form, or null; the key
 * listener is added again whenever it changes, and calls the latest `close`.
 */
export function useEscapeToClose(open: unknown, close: () => void): void {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
}
