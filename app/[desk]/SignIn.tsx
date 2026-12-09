'use client';
import { useEffect, useState } from 'react';
import type { Lang } from '@/lib/types';
import { dt } from './text';
import { savedDeskLang } from './deskLang';

/** The only thing an unsigned visitor sees: a plain sign-in form. No links, no hints. */
export default function SignIn({ base }: { base: string }) {
  const [lang, setLang] = useState<Lang>('en');
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setLang(savedDeskLang()), []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await fetch(`${base}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user, password }),
        cache: 'no-store',
      });
      if (r.ok) return void window.location.reload();
      setPassword('');
      setError(r.status === 401 ? 'desk.signin_wrong' : r.status === 429 ? 'desk.signin_busy' : 'desk.signin_error');
    } catch {
      setError('desk.signin_error');
    }
    setBusy(false);
  };

  return (
    <main className="desk desk-signin" lang={lang}>
      <form className="desk-card desk-login" onSubmit={submit}>
        <h1>{dt(lang, 'desk.signin_title')}</h1>
        <label>
          <span>{dt(lang, 'desk.user')}</span>
          <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={user} onChange={(e) => setUser(e.target.value)} />
        </label>
        <label>
          <span>{dt(lang, 'desk.password')}</span>
          <input name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="desk-error" role="alert">{dt(lang, error)}</p>}
        <button type="submit" className="desk-primary" disabled={busy}>{dt(lang, 'desk.signin')}</button>
      </form>
    </main>
  );
}
