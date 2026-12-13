/**
 * The landing page at /. A server component: it sets the title, loads landing.css and renders the client component
 * Landing (components/landing/Landing.tsx), whose server markup is the still story. The app itself is at /start.
 */
import type { Metadata } from 'next';
import Landing from '@/components/landing/Landing';
import './landing.css';

export const metadata: Metadata = { title: 'Form Mitra: fill civic forms by talking' };

export default function Home() {
  return <Landing />;
}
