import type { Metadata } from 'next';
import '@/components/desk/desk.css';
import './demo.css';

/**
 * The demo desk at /desk-demo: the real desk's styles (components/desk/desk.css) and the demo's own (sign-in note, eye
 * button, banner), and a title that asks search engines not to index it.
 */
export const metadata: Metadata = {
  title: 'Counter desk demo',
  robots: { index: false },
};

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return children;
}
