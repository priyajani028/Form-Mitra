'use client';
import { useEffect } from 'react';
import { sameBuild, swAllowed, swUrl } from '@/lib/pwa';

/** This build's id (next.config.mjs sets it once per `next build`). */
const BUILD = process.env.FM_BUILD_ID ?? 'dev';

/**
 * Registers the service worker (public/sw.js), only from a production build over https or on localhost
 * (lib/pwa.ts swAllowed). It shows nothing. On this fresh load it lets a worker of this same build that is waiting take
 * over, then sends the worker the addresses of the static files this page has loaded, so the app also opens offline
 * after this one visit (the worker checks each address against its own rules before it keeps anything).
 * In development it removes any worker a production run left on this address, so `npm run dev` never gets old files.
 */
export default function ServiceWorker() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const production = process.env.NODE_ENV === 'production';
    if (!production) {
      void navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => void r.unregister()));
      if ('caches' in window) void caches.keys().then((names) => names.filter((n) => n.startsWith('form-mitra-')).forEach((n) => void caches.delete(n)));
      return;
    }
    if (!swAllowed({ production, hasApi: true, protocol: location.protocol, hostname: location.hostname })) return;

    const keep = (worker: ServiceWorker | null | undefined) => {
      const files = performance
        .getEntriesByType('resource')
        .map((e) => e.name)
        .filter((u) => u.startsWith(`${location.origin}/`));
      worker?.postMessage({ type: 'keep', urls: files });
    };
    const onTakeOver = () => keep(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', onTakeOver);

    navigator.serviceWorker
      .register(swUrl(BUILD), { scope: '/', updateViaCache: 'none' })
      .then((reg) => {
        if (reg.waiting && sameBuild(reg.waiting.scriptURL, BUILD)) reg.waiting.postMessage({ type: 'activate' });
        return navigator.serviceWorker.ready;
      })
      .then((reg) => keep(reg.active))
      .catch(() => {
        /* no worker: the app works as a plain web page */
      });
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onTakeOver);
  }, []);
  return null;
}
