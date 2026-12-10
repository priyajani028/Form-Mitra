import { t, tl } from '../../../lib/i18n';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import Caption from '../Caption';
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
            <ArtImg name={ART['booth-citizen'].src} sizes="(min-width: 900px) 8vw, 25vw" className="lp-layer" style={place(ART['booth-citizen'].box)} />
            <span className="lp-layer lp-booth-screen lit" style={place(ART['booth-tablet'].box)} />
          </>
        }
      >
        <Caption text={t(lang, 'landing.hero_tablet_greet')} target="booth-tablet" />
      </Frame>
    </>
  );
}
