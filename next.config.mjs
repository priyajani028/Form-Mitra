const dev = process.env.NODE_ENV !== 'production';

// One id per build. The service worker is registered as /sw.js?v=<id> (components/ServiceWorker.tsx), so each deploy
// installs a new worker with a cache of its own and the old cache is deleted (public/sw.js). It is kept in
// process.env so that the build's workers, which read this file again, all inline the same id.
process.env.FM_BUILD_ID ||= Date.now().toString(36);

// Everything is served from our own origin. 'unsafe-inline' is needed for Next's inline bootstrap scripts.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${dev ? ' ws:' : ''}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'microphone=(self), camera=(), geolocation=()' },
  { key: 'X-Frame-Options', value: 'DENY' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  env: { FM_BUILD_ID: process.env.FM_BUILD_ID },
  async headers() {
    return [
      // The counter desk sets its own noindex and no-store, only in its answers and only when it is on (app/[desk]):
      // a header here would mark its address even when the desk is off.
      { source: '/(.*)', headers: securityHeaders },
      // The service worker is checked on every load, so a new build's worker is found at once (public/sw.js).
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, max-age=0, must-revalidate' }] },
    ];
  },
};

export default nextConfig;
