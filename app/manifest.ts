import type { MetadataRoute } from 'next';

/** Lets the app be added to a phone's home screen or run full-screen on a service-desk tablet. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Form Mitra',
    short_name: 'Form Mitra',
    description: 'Speak. Mitra helps you fill the form. Demo with dummy data.',
    id: '/',
    start_url: '/start',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#ecf0f9',
    theme_color: '#292e7f',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
