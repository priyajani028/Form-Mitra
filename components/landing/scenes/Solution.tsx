import { t, tl } from '../../../lib/i18n';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import Caption from '../Caption';
import { Doodle, at } from '../Doodles';
import { ArtImg, Frame } from '../Frame';

/** 3 · Solution: she is at the booth's tablet stand; the tablet is lit and greets her. */
export default function Solution({ lang }: { lang: Lang }) {
  return (
    <>
      <div className="lp-copy">
        <h2 id="solution-title">{t(lang, 'landing.solution_title')}</h2>
        <p className="lp-lead">{t(lang, 'landing.solution_lead')}</p>
        <ul className="lp-points">
          {tl(lang, 'landing.solution_points').map((p) => <li key={p}>{p}</li>)}
        </ul>
      </div>
      <Frame
        bg="bg-booth" sizes="(min-width: 900px) 58vw, 220vw" className="lp-art"
        label={t(lang, 'landing.art_alt_booth')}
        layers={
          <>
            {/* moving story only: she walks in to the stand */}
            <div className="lp-layer lp-walk" data-layer="walk-in" style={place(ART['booth-citizen'].box)}>
              <ArtImg name="cut-citizen-walk" sizes="8vw" />
            </div>
            <ArtImg name={ART['booth-citizen'].src} sizes="(min-width: 900px) 8vw, 25vw" className="lp-layer" style={place(ART['booth-citizen'].box)} layer="at-tablet" />
            <span className="lp-layer lp-booth-screen lit" style={place(ART['booth-tablet'].box)} data-layer="glow" />
            {/* moving story only: the queue hall she leaves, laid over the booth until the scene changes */}
            <div className="lp-hall" data-layer="hall">
              <div className="lp-hall-frame">
                <ArtImg name="bg-queue-empty" sizes="58vw" className="lp-bg" />
                <div className="lp-spot" data-layer="hall-spot" />
                <ArtImg name={ART['queue-citizen'].src} sizes="58vw" className="lp-layer" style={place(ART['queue-citizen'].box)} layer="queue" />
                <div className="lp-layer lp-walk" data-layer="walk-out" style={place(ART['queue-walk'].box)}>
                  <ArtImg name={ART['queue-walk'].src} sizes="8vw" />
                </div>
              </div>
            </div>
          </>
        }
      >
        <Caption text={t(lang, 'landing.hero_tablet_greet')} target="booth-tablet" />
        <Doodle kind="wave" style={at(37, 36, 3.6, 0.8, -6)} />
        <Doodle kind="token" style={at(68, 68, 4, 2.4, 8)} />
      </Frame>
    </>
  );
}
