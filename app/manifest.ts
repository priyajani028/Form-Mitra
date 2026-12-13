import type { MetadataRoute } from 'next';
import { LANGS, t } from '@/lib/i18n';

/** Next's type has no form_factor or label yet; browsers read both (narrow: a phone, wide: a laptop). */
type Screenshot = NonNullable<MetadataRoute.Manifest['screenshots']>[number] & { form_factor: 'narrow' | 'wide'; label: string };
const SCREENSHOTS: Screenshot[] = [
  { src: '/screenshots/start-narrow.webp', sizes: '780x1688', type: 'image/webp', form_factor: 'narrow', label: 'Mitra greets you in Gujarati: tap the mic and speak, or pick your form' },
  { src: '/screenshots/start-wide.webp', sizes: '1440x900', type: 'image/webp', form_factor: 'wide', label: 'Fill civic-centre forms by speaking, in Gujarati, Hindi or English' },
];

/**
 * Lets the app be installed: added to a phone's home screen, or run full-screen on a service-desk tablet or a laptop.
 * - `id` stays '/' so the copies people already installed keep their identity; `scope` '/' keeps /token and /print
 *   inside the app's window (a narrower scope would show the browser's bar on them).
 * - No `orientation`: a lock to portrait turned the app sideways on tablets mounted in landscape, and the app has a wide
 *   layout from 900px. Without one, the device and the person's own rotation setting decide.
 * - The colours are the palette's page (#ecf0f9, the splash behind the icon) and navy (#292e7f, the title bar).
 * - Shortcuts (a long press on the icon) open the app in each language, named in that language.
 * - The maskable icon keeps its picture inside the middle 80% circle (tests/app/pwa-manifest.test.ts checks the pixels).
 * - Screenshots (Chrome's fuller install dialog) are the app's own first screen as people see it, keys set: Gujarati
 *   on a phone, English on a laptop. Take them again when that screen changes (public/screenshots/).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Form Mitra',
    short_name: 'Form Mitra',
    description: 'Speak. Mitra helps you fill the form. Demo with dummy data.',
    lang: 'en',
    dir: 'ltr',
    start_url: '/start',
    scope: '/',
    display: 'standalone',
    background_color: '#ecf0f9',
    theme_color: '#292e7f',
    categories: ['government', 'utilities', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    screenshots: SCREENSHOTS,
    shortcuts: LANGS.map(({ code }) => ({
      name: t(code, 'pwa.shortcut'),
      url: `/start?lang=${code}`,
      icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    })),
  };
}
