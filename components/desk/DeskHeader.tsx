import type { Lang } from '@/lib/types';
import { LANGS, t } from '@/lib/i18n';
import { SpeakerIcon } from '@/components/Icons';
import { deskText } from './text';

/**
 * The desk's top bar, on the real desk and the demo: the title, a button per language (each in its own script), the
 * new-form chime switch (real desk only), who is signed in, and Sign out. Hidden when printing.
 */
export default function DeskHeader({
  lang,
  onLang,
  user,
  onSignOut,
  sound,
}: {
  lang: Lang;
  onLang: (l: Lang) => void;
  user: string;
  onSignOut: () => void;
  /** The chime switch; without it, no button. */
  sound?: { on: boolean; toggle: () => void };
}) {
  return (
    <header className="desk-top noprint">
      <h1>{deskText(lang, 'desk.title')}</h1>
      <div className="desk-tools">
        <div className="desk-langs" role="group">
          {LANGS.map((l) => (
            <button key={l.code} type="button" lang={l.code} aria-pressed={lang === l.code} onClick={() => onLang(l.code)}>
              {t(l.code, 'lang.self')}
            </button>
          ))}
        </div>
        {sound && (
          <button type="button" className="desk-sound" aria-pressed={sound.on} onClick={sound.toggle} title={deskText(lang, 'desk.sound')}>
            <SpeakerIcon size={18} /> <span>{deskText(lang, 'desk.sound')}</span>
          </button>
        )}
        <span className="desk-user">{deskText(lang, 'desk.signed_in', { user })}</span>
        <button type="button" className="desk-ghost" onClick={onSignOut}>{deskText(lang, 'desk.signout')}</button>
      </div>
    </header>
  );
}
