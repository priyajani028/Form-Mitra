import type { Lang } from '@/lib/types';
import { dt } from './text';
import './unreadable.css';

/**
 * In place of the form sheet, for a kept form the server could not decrypt (lib/adapters/store.ts `unreadable`): it was
 * changed in storage, or written with a key this server does not have. Only the token, status and times are known.
 */
export default function Unreadable({ lang }: { lang: Lang }) {
  return (
    <div className="desk-card desk-unreadable" role="alert">
      <h2>{dt(lang, 'desk.unreadable_title')}</h2>
      <p>{dt(lang, 'desk.unreadable_text')}</p>
    </div>
  );
}
