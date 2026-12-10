import { t } from '../../../lib/i18n';
import { startHref } from '../../../lib/landing';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import { ArtImg, Frame } from '../Frame';

/** 8 · Footer: the building at sunset, Mitra waving, a last Start a form. (Links and the flipbook button come later.) */
export default function Footer({ lang }: { lang: Lang }) {
  return (
    <>
      <div className="lp-copy">
        <h2 id="footer-title">{t(lang, 'landing.footer_title')}</h2>
        <div className="lp-ctas">
          <a className="lp-btn lp-btn-1" href={startHref(lang)}>{t(lang, 'landing.nav_start')}</a>
        </div>
      </div>
      <Frame
        bg="bg-footer" sizes="(min-width: 900px) 118vw, 170vw" className="lp-art"
        label={t(lang, 'landing.art_alt_footer')}
        layers={<ArtImg name={ART['footer-mitra'].src} sizes="(min-width: 900px) 24vw, 60vw" className="lp-layer" style={place(ART['footer-mitra'].box)} />}
      />
    </>
  );
}
