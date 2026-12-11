import { t } from '../../../lib/i18n';
import { STEP_CARD, STORY_STEPS, nextStep, startHref, type StoryStep } from '../../../lib/landing';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import { ArtImg } from '../Frame';
import ResultCard from '../ResultCard';
import TabletScreen from '../TabletScreen';

/** The result card a step ends in, if it has one. */
function StepCard({ lang, step }: { lang: Lang; step: StoryStep }) {
  const icon = STEP_CARD[step];
  return icon ? <ResultCard icon={icon} text={t(lang, `landing.how_${step}_card`)} tone={step === 'need' ? 'plain' : 'good'} /> : null;
}

/**
 * 4 · How it works: six steps beside one tablet in her hands. A step in the list, a dot's Back / Next, or (in the
 * moving story) the scroll picks which app screen the tablet shows. In the still story on phones, and without
 * JavaScript, the tablet gives way and each step shows its own small screen under its text.
 */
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
      <div className="lp-how">
        <div className="lp-how-text lp-panel">
          <div className="lp-inhand-head">
            <h2 id="inhand-title">{t(lang, 'landing.inhand_title')}</h2>
            <p>{t(lang, 'landing.inhand_lead')}</p>
          </div>
          <ol className="lp-how-steps">
            {STORY_STEPS.map((s, i) => (
              <li key={s} data-active={s === step}>
                <button type="button" className="lp-how-step" aria-current={s === step ? 'step' : undefined} onClick={() => onStep(s)}>
                  <span className="lp-how-n" aria-hidden="true">{i + 1}</span>
                  <span className="lp-how-words">
                    <strong>{t(lang, `landing.how_${s}_title`)}</strong>
                    <span>{t(lang, `landing.how_${s}_text`)}</span>
                  </span>
                </button>
                {/* the still story on phones, and no JavaScript: this step's own screen, under its text */}
                <div className="lp-how-shot">
                  <div className="lp-how-screen"><TabletScreen lang={lang} step={s} /></div>
                  <StepCard lang={lang} step={s} />
                </div>
              </li>
            ))}
          </ol>
          <a className="lp-btn lp-btn-1" href={startHref(lang)}>{t(lang, 'landing.try_it')}</a>
        </div>
        <div className="lp-step">
          <div className="lp-hold">
            <div className="lp-hold-frame">
              <ArtImg name={ART['hands-tablet'].src} sizes="(min-width: 900px) 46vw, 150vw" className="lp-layer" style={place(ART['hands-tablet'].box)} layer="hands" />
              <div className="lp-layer lp-hold-screen" style={place(ART['hands-screen'].box)} data-layer="screen">
                <TabletScreen lang={lang} step={step} />
              </div>
            </div>
          </div>
          <div className="lp-step-card" aria-live="polite">
            <StepCard lang={lang} step={step} />
          </div>
          <div className="lp-step-nav">
            <button type="button" className="lp-btn lp-btn-2" disabled={first} onClick={() => onStep(nextStep(step, -1))}>
              {t(lang, 'landing.tablet_back')}
            </button>
            {/* the list of steps names them for assistive tech; the dots only show where you are */}
            <ol className="lp-dots" aria-hidden="true">
              {STORY_STEPS.map((s) => (
                <li key={s} className="lp-dot" data-on={s === step || undefined} />
              ))}
            </ol>
            <button type="button" className="lp-btn lp-btn-1" disabled={last} onClick={() => onStep(nextStep(step, 1))}>
              {t(lang, 'landing.tablet_next')}
            </button>
          </div>
        </div>
      </div>
      {/* no JavaScript: nothing can be tapped, so the tablet gives way to each step's own screen (JS browsers skip this) */}
      <noscript>
        <style>{'.lp-step{display:none!important}.lp-how-shot{display:flex!important}.lp-how-step{pointer-events:none}'}</style>
      </noscript>
    </>
  );
}
