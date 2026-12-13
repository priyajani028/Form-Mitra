import type { Metadata } from 'next';
import '@/components/desk/desk.css';
import './demo.css';

export const metadata: Metadata = {
  title: 'Counter desk demo',
  robots: { index: false },
};

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return children;
}
