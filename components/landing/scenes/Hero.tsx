import { t, tl } from '../../../lib/i18n';
import { startHref } from '../../../lib/landing';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import { ArtImg, Frame } from '../Frame';

/** 1 · Hero: the promise and both doors; Mitra, palm open toward a big tablet showing the app's greeting. */
export default function Hero({ lang }: { lang: Lang }) {
  return (
    <>
      <div className="lp-copy">
        <h1 id="hero-title">{t(lang, 'landing.hero_title')}</h1>
        <p className="lp-lead">{t(lang, 'landing.hero_lead')}</p>
        <ul className="lp-points">
          {tl(lang, 'landing.hero_points').map((p) => <li key={p}>{p}</li>)}
        </ul>
        <div className="lp-ctas">
          <a className="lp-btn lp-btn-1" href={startHref(lang)}>{t(lang, 'landing.nav_start')}</a>
          <a className="lp-btn lp-btn-2" href="/desk-demo">{t(lang, 'landing.nav_staff')}</a>
        </div>
      </div>
      <Frame
        bg="bg-hero" eager sizes="(min-width: 900px) 118vw, 170vw" className="lp-art"
        label={t(lang, 'landing.art_alt_hero')}
        layers={<ArtImg name={ART['hero-mitra'].src} eager sizes="(min-width: 900px) 30vw, 70vw" className="lp-layer" style={place(ART['hero-mitra'].box)} />}
      >
        <div className="lp-layer lp-hero-tablet" style={place(ART['hero-tablet'].box)}>
          <div className="lp-device">
            <div className="lp-tab lp-tab-greet">
              <p className="lp-tab-mitra">
                {/* the moving story types the greeting into the empty overlay once, over the real text (kept for layout) */}
                <span data-layer="greet">{t(lang, 'landing.hero_tablet_greet')}</span>
                <span className="lp-type" data-layer="type" aria-hidden="true" />
              </p>
              <span className="lp-mic" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="1em" height="1em"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z" /></svg>
              </span>
            </div>
          </div>
        </div>
      </Frame>
    </>
  );
}
