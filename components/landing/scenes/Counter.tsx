import { t, tl } from '../../../lib/i18n';
import { SAMPLE_TOKEN } from '../../../lib/landing';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import DeskScreen from '../DeskScreen';
import { Doodle, at } from '../Doodles';
import { ArtImg, Frame } from '../Frame';

/** 5–6 · At the counter: the clerk smiles with her token slip; his monitor shows the counter desk with 4821 on top. */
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
      <Frame
        bg="bg-counter-clerk-smile" sizes="(min-width: 900px) 95vw, 290vw" className="lp-art" label={t(lang, 'landing.art_alt_counter')}
        layers={<ArtImg name="bg-counter-clerk" sizes="95vw" className="lp-bg lp-clerk-look" layer="clerk-look" />}
      >
        <div className="lp-layer lp-monitor" style={place(ART['counter-monitor'].box)} data-layer="monitor">
          <DeskScreen lang={lang} />
        </div>
        <div className="lp-layer lp-slip" style={place(ART['counter-slip'].box)} aria-hidden="true" data-layer="slip">
          <span>{SAMPLE_TOKEN}</span>
        </div>
        <Doodle kind="stamp" style={at(4, 33, 3.8, 0, -10)} />
        <Doodle kind="form" style={at(50, 32, 4.4, 1.5, 8)} />
        <Doodle kind="tick" style={at(30.5, 33, 3.4, 2.8, -6)} />
      </Frame>
      {/* moving story only: the token slip that flies from her tablet to his desk */}
      <div className="lp-slip lp-fly" data-layer="fly" aria-hidden="true">
        <span>{SAMPLE_TOKEN}</span>
      </div>
    </>
  );
}
