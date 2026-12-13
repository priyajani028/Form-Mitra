import { LANGS, t } from '@/lib/i18n';
import { NAV_KEY, NAV_SECTIONS, NAV_TARGET, startHref, type NavSection } from '@/lib/landing';
import type { Lang } from '@/lib/types';
import DemoButton from './DemoPicker';

/**
 * The fixed bar: name, language switch, the demo picker and the two doors. Clear over the hero, frosted (`solid`) after it. `onNav`
 * may take over a section link (true: it scrolled there itself, so the link does not jump).
 */
export default function TopBar({ lang, onLang, solid, current = null, onNav }: {
  lang: Lang; onLang: (l: Lang) => void; solid: boolean; current?: NavSection | null; onNav?: (n: NavSection) => boolean;
}) {
  return (
    <header className={`lp-bar${solid ? ' solid' : ''}`}>
      <a className="lp-brand" href="#hero">
        {/* eslint-disable-next-line @next/next/no-img-element -- a 192 px app icon shown at 36 px; nothing to optimise */}
        <img src="/icons/icon-192.png" alt="" width={36} height={36} />
        <span>Form Mitra</span>
      </a>
      <nav className="lp-nav" aria-label={t(lang, 'landing.nav_sections')}>
        {NAV_SECTIONS.map((n) => (
          <a key={n} href={`#${NAV_TARGET[n]}`} aria-current={current === n ? 'true' : undefined}
            onClick={(e) => { if (onNav?.(n)) e.preventDefault(); }}>{t(lang, NAV_KEY[n])}</a>
        ))}
      </nav>
      <div className="lp-langs" role="group" aria-label={t(lang, 'landing.nav_lang')}>
        {LANGS.map((l) => (
          <button key={l.code} type="button" lang={l.code} aria-label={t(l.code, 'lang.self')} aria-pressed={l.code === lang} onClick={() => onLang(l.code)}>
            {l.label}
          </button>
        ))}
      </div>
      <DemoButton lang={lang} variant="bar" />
      <a className="lp-btn lp-btn-2 lp-bar-staff" href="/desk-demo">{t(lang, 'landing.nav_staff')}</a>
      <a className="lp-btn lp-btn-1" href={startHref(lang)}>{t(lang, 'landing.nav_start')}</a>
      <div className="lp-progress" aria-hidden="true" />
    </header>
  );
}
