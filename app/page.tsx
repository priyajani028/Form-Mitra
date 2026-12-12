import type { Metadata } from 'next';
import Landing from '../components/landing/Landing';
import './landing.css';

export const metadata: Metadata = { title: 'Form Mitra: fill civic forms by talking' };

export default function Home() {
  return <Landing />;
}
