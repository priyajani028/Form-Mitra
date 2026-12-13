'use client';
import { useState } from 'react';
import type { Lang } from '@/lib/types';
import EyeIcon from '@/components/desk/EyeIcon';
import { deskText } from '@/components/desk/text';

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
        <h1>{deskText(lang, 'desk.signin_title')}</h1>
        <p className="desk-demo-note">{deskText(lang, 'desk.demo_note')}</p>
        <label>
          <span>{deskText(lang, 'desk.demo_user')}</span>
          <input name="username" autoComplete="off" autoCapitalize="none" spellCheck={false} required value={user} onChange={(e) => setUser(e.target.value)} />
        </label>
        <label>
          <span>{deskText(lang, 'desk.demo_password')}</span>
          <span className="desk-demo-pw">
            <input name="password" type={shown ? 'text' : 'password'} autoComplete="off" required value={password} onChange={(e) => setPassword(e.target.value)} />
            <button
              type="button"
              className="desk-demo-eye"
              aria-pressed={shown}
              aria-label={deskText(lang, shown ? 'desk.demo_hide' : 'desk.demo_show')}
              onClick={() => setShown((s) => !s)}
            >
              <EyeIcon struck={shown} />
            </button>
          </span>
        </label>
        <button type="submit" className="desk-primary">{deskText(lang, 'desk.demo_signin')}</button>
        <p className="desk-demo-request">{deskText(lang, 'desk.demo_request')}</p>
        <a className="desk-demo-back" href="/">{deskText(lang, 'desk.demo_back')}</a>
      </form>
    </main>
  );
}
