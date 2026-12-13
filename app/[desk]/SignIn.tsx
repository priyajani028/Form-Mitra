'use client';
import { useState } from 'react';
import { useDeskLang } from '@/components/desk/deskLang';
import { deskText } from '@/components/desk/text';
import { deskPost } from './deskApi';

/**
 * The only thing an unsigned visitor sees: a plain sign-in form. No links, no hints. A good name and password set the
 * session cookie, and the reload then shows the desk; the error says only wrong, busy (too many tries) or failed.
 */
export default function SignIn({ base }: { base: string }) {
  const [lang] = useDeskLang();
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const r = await deskPost(base, 'login', { user, password });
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
        <h1>{deskText(lang, 'desk.signin_title')}</h1>
        <label>
          <span>{deskText(lang, 'desk.user')}</span>
          <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={user} onChange={(e) => setUser(e.target.value)} />
        </label>
        <label>
          <span>{deskText(lang, 'desk.password')}</span>
          <input name="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="desk-error" role="alert">{deskText(lang, error)}</p>}
        <button type="submit" className="desk-primary" disabled={busy}>{deskText(lang, 'desk.signin')}</button>
      </form>
    </main>
  );
}
