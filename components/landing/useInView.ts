'use client';

import { useEffect, useState, type RefObject } from 'react';

/**
 * True once the element has entered the viewport, then stays true. True at once where there is no
 * IntersectionObserver.
 */
export function useInView(ref: RefObject<Element>, opts?: IntersectionObserverInit): boolean {
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (seen || !el) return;
    if (typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); }
    }, opts);
    io.observe(el);
    return () => io.disconnect();
    // opts is a plain config object, and observing again for each new object would reset the wait.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, seen]);
  return seen;
}
