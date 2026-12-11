'use client';
import { useState } from 'react';
import type { Lang } from '@/lib/types';
import { dt } from '../[desk]/text';

/** Any non-empty name and password go in. */
export const canSignIn = (user: string, password: string): boolean => Boolean(user.trim() && password);

/** The demo's sign-in: any non-empty name and password go in. Nothing is sent anywhere. */
export default function DemoSignIn({ lang, onIn }: { lang: Lang; onIn: (user: string) => void }) {
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (canSignIn(user, password)) onIn(user.trim());
  };

  return (
    <main className="desk desk-signin" lang={lang}>
      <form className="desk-card desk-login" onSubmit={submit}>
        <h1>{dt(lang, 'desk.signin_title')}</h1>
        <p className="desk-demo-note">{dt(lang, 'desk.demo_note')}</p>
        <label>
          <span>{dt(lang, 'desk.demo_user')}</span>
          <input name="username" autoComplete="off" autoCapitalize="none" spellCheck={false} required value={user} onChange={(e) => setUser(e.target.value)} />
        </label>
        <label>
          <span>{dt(lang, 'desk.demo_password')}</span>
          <span className="desk-demo-pw">
            <input name="password" type={shown ? 'text' : 'password'} autoComplete="off" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <button
              type="button"
              className="desk-demo-eye"
              aria-pressed={shown}
              aria-label={dt(lang, shown ? 'desk.demo_hide' : 'desk.demo_show')}
              onClick={() => setShown((s) => !s)}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
                <circle cx="12" cy="12" r="3" />
                {shown && <path d="M4 4l16 16" />}
              </svg>
            </button>
          </span>
        </label>
        <button type="submit" className="desk-primary">{dt(lang, 'desk.demo_signin')}</button>
        <p className="desk-demo-request">{dt(lang, 'desk.demo_request')}</p>
        <a className="desk-demo-back" href="/">{dt(lang, 'desk.demo_back')}</a>
      </form>
    </main>
  );
}
