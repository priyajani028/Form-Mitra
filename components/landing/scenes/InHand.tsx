import { t } from '../../../lib/i18n';
import { STORY_STEPS, nextStep, startHref, type StoryStep } from '../../../lib/landing';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import Caption from '../Caption';
import { Doodle, at } from '../Doodles';
import { ArtImg } from '../Frame';
import TabletScreen from '../TabletScreen';

/** 4 · In her hands: one tablet in her hands, tapped through the four app steps with Back / Next. */
export default function InHand({ lang, step, onStep }: { lang: Lang; step: StoryStep; onStep: (s: StoryStep) => void }) {
  const first = step === STORY_STEPS[0];
  const last = step === STORY_STEPS[STORY_STEPS.length - 1];
  return (
    <>
      <div className="lp-inhand-bg" aria-hidden="true">
        <ArtImg name="bg-inhand" sizes="100vw" className="lp-bg" />
      </div>
      {/* moving story only: the booth again, which the camera zooms into until its tablet is the one in her hands */}
      <div className="lp-zoom" data-layer="zoom" aria-hidden="true">
        <div className="lp-zoom-frame">
          <ArtImg name="bg-booth" sizes="100vw" className="lp-bg" />
          <ArtImg name={ART['booth-citizen'].src} sizes="10vw" className="lp-layer" style={place(ART['booth-citizen'].box)} />
          <span className="lp-layer lp-booth-screen lit" style={place(ART['booth-tablet'].box)} />
        </div>
      </div>
      <div className="lp-inhand-head">
        <h2 id="inhand-title">{t(lang, 'landing.inhand_title')}</h2>
        <a className="lp-btn lp-btn-1" href={startHref(lang)}>{t(lang, 'landing.try_it')}</a>
      </div>
      <div className="lp-step">
        <h3>{t(lang, `landing.step_${step}`)}</h3>
        <Doodle kind="wave" className="lp-dd-edge" style={at(-2, 14, 9, 0, -8)} />
        <Doodle kind="mic" className="lp-dd-edge" style={at(94, 30, 7, 2, 10)} />
        <div className="lp-hold">
          <div className="lp-hold-frame">
            <ArtImg name={ART['hands-tablet'].src} sizes="(min-width: 900px) 46vw, 150vw" className="lp-layer" style={place(ART['hands-tablet'].box)} layer="hands" />
            <div className="lp-layer lp-hold-screen" style={place(ART['hands-screen'].box)} data-layer="screen">
              <TabletScreen lang={lang} step={step} />
            </div>
          </div>
        </div>
        <div className="lp-step-say" aria-live="polite">
          <Caption text={t(lang, `landing.caption_${step}`)} target={`screen-${step}`} />
        </div>
        <div className="lp-step-nav">
          <button type="button" className="lp-btn lp-btn-2" disabled={first} onClick={() => onStep(nextStep(step, -1))}>
            {t(lang, 'landing.tablet_back')}
          </button>
          <ol className="lp-dots">
            {STORY_STEPS.map((s) => (
              <li key={s} className="lp-dot" aria-label={t(lang, `landing.step_${s}`)} aria-current={s === step ? 'step' : undefined} />
            ))}
          </ol>
          <button type="button" className="lp-btn lp-btn-1" disabled={last} onClick={() => onStep(nextStep(step, 1))}>
            {t(lang, 'landing.tablet_next')}
          </button>
        </div>
      </div>
      {/* no JavaScript: the tablet cannot be tapped, so show all four steps (browsers with JS skip this block) */}
      <noscript>
        <style>{'.lp-step{display:none!important}'}</style>
        <ol className="lp-strip">
          {STORY_STEPS.map((s) => (
            <li key={s} className="lp-strip-step">
              <h3>{t(lang, `landing.step_${s}`)}</h3>
              <div className="lp-strip-screen"><TabletScreen lang={lang} step={s} /></div>
              <Caption text={t(lang, `landing.caption_${s}`)} target={`screen-${s}`} />
            </li>
          ))}
        </ol>
      </noscript>
    </>
  );
}
