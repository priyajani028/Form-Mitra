import { t, tl } from '../../../lib/i18n';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import Caption from '../Caption';
import { ArtImg, Frame } from '../Frame';
import BoothInk from '../ink/BoothInk';
import HallInk from '../ink/HallInk';
import { InkSlot } from '../ink/kit';

/**
 * 3 · Solution: she is at the booth's tablet stand; the tablet is lit and greets her. In the moving story the wide
 * hall (hidden in the still story, so it is never downloaded there) replaces the booth picture.
 */
export default function Solution({ lang }: { lang: Lang }) {
  return (
    <>
      {/* moving story only: the wide hall, the camera that glides across it to the stand, and her on its floor (the
          frame below keeps the picture's one label) */}
      <div className="lp-wide" data-layer="wide" aria-hidden="true">
        <div className="lp-wide-frame">
          <InkSlot className="lp-bg" fallback={<ArtImg name="bg-hall-wide" sizes="160vw" className="lp-bg" />}><HallInk /></InkSlot>
          <div className="lp-layer lp-walk" data-layer="hall-walk" style={place(ART['hall-queue-spot'].box)}>
            <ArtImg name={ART['hall-queue-spot'].src} sizes="14vw" />
          </div>
          <span className="lp-layer lp-hall-glow" style={place(ART['hall-stand'].box)} data-layer="hall-glow" />
          <ArtImg name={ART['hall-touch'].src} sizes="14vw" className="lp-layer lp-touch" style={place(ART['hall-touch'].box)} layer="hall-touch" />
        </div>
      </div>
      <div className="lp-copy">
        <h2 id="solution-title">{t(lang, 'landing.solution_title')}</h2>
        <p className="lp-lead">{t(lang, 'landing.solution_lead')}</p>
        <ul className="lp-points">
          {tl(lang, 'landing.solution_points').map((p) => <li key={p}>{p}</li>)}
        </ul>
      </div>
      <Frame
        bg="bg-booth" sizes="(min-width: 900px) 58vw, 220vw" className="lp-art"
        backdrop={<InkSlot className="lp-bg" fallback={<ArtImg name="bg-booth" sizes="(min-width: 900px) 58vw, 220vw" className="lp-bg" />}><BoothInk /></InkSlot>}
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
