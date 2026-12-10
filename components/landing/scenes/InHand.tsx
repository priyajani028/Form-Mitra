import { t } from '../../../lib/i18n';
import { STORY_STEPS, startHref } from '../../../lib/landing';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import Caption from '../Caption';
import { ArtImg } from '../Frame';
import TabletScreen from '../TabletScreen';

/** 4 · In her hands: the tablet in her hands at each of the four app steps, each with a caption card. */
export default function InHand({ lang }: { lang: Lang }) {
  return (
    <>
      <div className="lp-inhand-bg" aria-hidden="true">
        <ArtImg name="bg-inhand" sizes="100vw" className="lp-bg" />
      </div>
      <div className="lp-inhand-head">
        <h2 id="inhand-title">{t(lang, 'landing.inhand_title')}</h2>
        <a className="lp-btn lp-btn-1" href={startHref(lang)}>{t(lang, 'landing.try_it')}</a>
      </div>
      <ol className="lp-strip">
        {STORY_STEPS.map((s) => (
          <li key={s} className="lp-step">
            <h3>{t(lang, `landing.step_${s}`)}</h3>
            <div className="lp-hold">
              <div className="lp-hold-frame">
                <ArtImg name={ART['hands-tablet'].src} sizes="(min-width: 900px) 46vw, 150vw" className="lp-layer" style={place(ART['hands-tablet'].box)} />
                <div className="lp-layer lp-hold-screen" style={place(ART['hands-screen'].box)}>
                  <TabletScreen lang={lang} step={s} />
                </div>
              </div>
            </div>
            <Caption text={t(lang, `landing.caption_${s}`)} target={`screen-${s}`} />
          </li>
        ))}
      </ol>
    </>
  );
}
