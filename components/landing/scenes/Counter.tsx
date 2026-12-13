import { t, tl } from '../../../lib/i18n';
import { SAMPLE_TOKEN } from '../../../lib/landing';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import DeskWindow from '../DeskWindow';
import { ArtImg, Frame } from '../Frame';
import { CLERK_CLIP, CounterBack, CounterFront } from '../ink/CounterInk';
import { InkSlot } from '../ink/kit';

/** The token as a paper card: the token screen's label and its four digits (decorative; the desk window reads it). */
function TokenCard({ lang }: { lang: Lang }) {
  return (
    <span className="lp-token">
      <span className="lp-token-label">{t(lang, 'token.title')}</span>
      <span className="lp-token-n">{SAMPLE_TOKEN.split('').map((d, i) => <span key={i}>{d}</span>)}</span>
    </span>
  );
}

/**
 * 5 · At the counter: her token in the clerk's hand, and a browser-window mock-up of the counter desk floating in front
 * of the illustration, to the right of him, with 4821 typed into its search box and its row current. The drawn monitor
 * stays as drawn. In the moving story (story.ts) the token card lifts off the tablet in her hands and flies here.
 */
export default function Counter({ lang }: { lang: Lang }) {
  return (
    <>
      <div className="lp-copy">
        <h2 id="counter-title">{t(lang, 'landing.counter_title')}</h2>
        <p className="lp-lead">{t(lang, 'landing.counter_lead')}</p>
        <ul className="lp-points">
          {tl(lang, 'landing.counter_points').map((p) => <li key={p}>{p}</li>)}
        </ul>
      </div>
      <div className="lp-counter-art">
        <Frame
          bg="bg-counter-clerk-smile" sizes="(min-width: 900px) 95vw, 290vw" className="lp-art" label={t(lang, 'landing.art_alt_counter')}
          backdrop={
            <>
              {/* the room in ink behind him; he stays the painting, cut out (both looks, for the story's glance up); the
                  desk in ink in front of him */}
              <InkSlot className="lp-bg" fallback={<ArtImg name="bg-counter-clerk-smile" sizes="95vw" className="lp-bg" />}><CounterBack /></InkSlot>
              <ArtImg name="bg-counter-clerk-smile" sizes="(min-width: 900px) 95vw, 290vw" className="lp-bg ink-clerk" style={{ clipPath: CLERK_CLIP }} />
              <ArtImg name="bg-counter-clerk" sizes="95vw" className="lp-bg lp-clerk-look ink-clerk" style={{ clipPath: CLERK_CLIP }} layer="clerk-look" />
              <InkSlot className="lp-bg ink-front-slot" fallback={null}><CounterFront /></InkSlot>
            </>
          }
        >
          {/* the token in his hand, over the slip drawn there */}
          <div className="lp-layer lp-token-rest" style={{ ...place(ART['counter-card'].box), height: 'auto' }} aria-hidden="true" data-layer="card">
            <TokenCard lang={lang} />
          </div>
        </Frame>
        <div className="lp-counter-desk" data-layer="desk">
          <DeskWindow lang={lang} />
        </div>
      </div>
      {/* moving story only: the card that flies from her tablet to his hand */}
      <div className="lp-token-fly" data-layer="fly" aria-hidden="true">
        <TokenCard lang={lang} />
      </div>
    </>
  );
}
