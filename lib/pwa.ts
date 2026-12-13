/*
 * Installing the app on a phone, tablet or laptop: when the service worker may be registered, and what the install
 * button offers. Pure functions of what the browser reports, so they are tested without a browser
 * (tests/app/install-app.test.ts). The worker is public/sw.js; the button is components/InstallApp.tsx.
 */

/** What the install button offers: nothing, the browser's own install prompt, or the steps for iPhone and iPad. */
export type InstallView = 'none' | 'prompt' | 'ios';

export interface InstallEnv {
  /** Already running as an installed app (display-mode standalone and the like, or iOS navigator.standalone). */
  installed: boolean;
  /** The browser offered its install prompt (Chrome, Edge, Samsung Internet: beforeinstallprompt). */
  canPrompt: boolean;
  ua: string;
  /** navigator.maxTouchPoints: an iPad reports a Mac's user agent, and touch gives it away. */
  touchPoints: number;
}

/** The display modes an installed app runs in. */
export const INSTALLED_QUERY = '(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui), (display-mode: window-controls-overlay)';

/** iPhone, iPod or iPad (an iPad on iPadOS 13 or later says it is a Mac, but has a touch screen). */
export function isIOS(ua: string, touchPoints: number): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

/**
 * On iOS a page can be added to the home screen from the Share menu of Safari, and of Chrome, Edge and Firefox (iOS 16.4
 * and later), but not from the browsers inside other apps (Facebook, Instagram, the Google app, LINE), whose user
 * agents also lack the "Safari/" word.
 */
export function iosCanAdd(ua: string): boolean {
  return /Safari\//.test(ua) && !/FBAN|FBAV|FB_IAB|Instagram|GSA\/|Line\//.test(ua);
}

/** What the install button shows, if anything. */
export function installView(env: InstallEnv): InstallView {
  if (env.installed) return 'none';
  if (env.canPrompt) return 'prompt';
  if (isIOS(env.ua, env.touchPoints) && iosCanAdd(env.ua)) return 'ios';
  return 'none';
}

/** The button's words: a phone or tablet has a home screen; a laptop installs an app. */
export function installLabelKey(view: InstallView, ua: string): string {
  return view === 'ios' || /Android|Mobi/i.test(ua) ? 'pwa.add_home' : 'pwa.install';
}

/**
 * The service worker is registered only by a production build, and only where browsers allow it: over https, or on
 * this computer (localhost) for `npm start` and `docker compose up`.
 */
export function swAllowed(env: { production: boolean; hasApi: boolean; protocol: string; hostname: string }): boolean {
  if (!env.production || !env.hasApi) return false;
  return env.protocol === 'https:' || env.hostname === 'localhost' || env.hostname === '127.0.0.1' || env.hostname === '[::1]';
}

/** The worker's address for this build: a new build id means a new worker with a cache of its own. */
export function swUrl(build: string): string {
  return `/sw.js?v=${encodeURIComponent(build)}`;
}

/** True when a worker's script address is this build's (so it may take over now: it serves this page's own files). */
export function sameBuild(scriptURL: string, build: string): boolean {
  try {
    return new URL(scriptURL).searchParams.get('v') === build;
  } catch {
    return false;
  }
}
