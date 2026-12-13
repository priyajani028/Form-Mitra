import type { Lang } from '@/lib/types';
import { deskText } from './text';

/**
 * In place of the form sheet, for a kept form the server could not decrypt (`unreadable` in lib/adapters/store): it was
 * changed in storage, or written with a key this server does not have. Only the token, status and times are known.
 * Its styles are at the end of desk.css.
 */
export default function Unreadable({ lang }: { lang: Lang }) {
  return (
    <div className="desk-card desk-unreadable" role="alert">
      <h2>{deskText(lang, 'desk.unreadable_title')}</h2>
      <p>{deskText(lang, 'desk.unreadable_text')}</p>
    </div>
  );
}
