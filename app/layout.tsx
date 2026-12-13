/**
 * The root layout every page renders inside: the shared styles (app/globals.css), the title, icons and home-screen
 * metadata, and the viewport with the theme colour.
 */
import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Form Mitra',
  description: 'Speak. Mitra helps you fill the form. Demo with dummy data.',
  icons: {
    icon: [
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/icons/apple-touch-icon.png',
  },
  appleWebApp: { capable: true, title: 'Form Mitra', statusBarStyle: 'default' },
  // the standard name of Apple's tag above; Chrome warns when only Apple's is present
  other: { 'mobile-web-app-capable': 'yes' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#292e7f' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
