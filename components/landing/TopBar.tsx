import { LANGS, t } from '../../lib/i18n';
import { startHref } from '../../lib/landing';
import type { Lang } from '../../lib/types';

/** The fixed bar: name, language switch and the two doors. Clear over the hero, frosted (`solid`) after it. */
export default function TopBar({ lang, onLang, solid }: { lang: Lang; onLang: (l: Lang) => void; solid: boolean }) {
  return (
    <header className={`lp-bar${solid ? ' solid' : ''}`}>
      <a className="lp-brand" href="#hero">
        {/* eslint-disable-next-line @next/next/no-img-element -- a 192 px app icon shown at 36 px; nothing to optimise */}
        <img src="/icons/icon-192.png" alt="" width={36} height={36} />
        <span>Form Mitra</span>
      </a>
      <div className="lp-langs" role="group" aria-label={t(lang, 'landing.nav_lang')}>
        {LANGS.map((l) => (
          <button key={l.code} type="button" lang={l.code} aria-label={t(l.code, 'lang.self')} aria-pressed={l.code === lang} onClick={() => onLang(l.code)}>
            {l.label}
          </button>
        ))}
      </div>
      <a className="lp-btn lp-btn-2 lp-bar-staff" href="/desk-demo">{t(lang, 'landing.nav_staff')}</a>
      <a className="lp-btn lp-btn-1" href={startHref(lang)}>{t(lang, 'landing.nav_start')}</a>
    </header>
  );
}
