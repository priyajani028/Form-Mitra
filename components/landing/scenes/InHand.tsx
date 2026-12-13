import { useEffect, useState } from 'react';
import { t } from '../../../lib/i18n';
import { STEP_CARD, STORY_STEPS, nextStep, startHref, type StoryStep } from '../../../lib/landing';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import { ArtImg } from '../Frame';
import { InHandInk } from '../ink/BoothInk';
import { InkSlot } from '../ink/kit';
import ResultCard from '../ResultCard';
import TabletScreen from '../TabletScreen';

/** The result card a step ends in, if it has one. */
function StepCard({ lang, step }: { lang: Lang; step: StoryStep }) {
  const icon = STEP_CARD[step];
  return icon ? <ResultCard icon={icon} text={t(lang, `landing.how_${step}_card`)} tone={step === 'need' ? 'plain' : 'good'} /> : null;
}

/** Where the tablet is shown (app/landing.css): only there does a step in the list pick what it shows. */
const TABLET_MQ = '(min-width: 900px)';

/** True once mounted on a screen that shows the tablet; false in the server markup (no JavaScript) and on phones. */
function useTablet(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia(TABLET_MQ);
    const set = () => setOn(mq.matches);
    set();
    mq.addEventListener?.('change', set);
    return () => mq.removeEventListener?.('change', set);
  }, []);
  return on;
}

/** A step in the list: a button that picks the tablet's screen where there is a tablet, else plain text. */
export function HowStep({ lang, step, current, tablet, onStep }: {
  lang: Lang; step: StoryStep; current: boolean; tablet: boolean; onStep: (s: StoryStep) => void;
}) {
  const words = (
    <>
      <span className="lp-how-n" aria-hidden="true">{STORY_STEPS.indexOf(step) + 1}</span>
      <span className="lp-how-words">
        <strong>{t(lang, `landing.how_${step}_title`)}</strong>
        <span>{t(lang, `landing.how_${step}_text`)}</span>
      </span>
    </>
  );
  return tablet ? (
    <button type="button" className="lp-how-step" aria-current={current ? 'step' : undefined} onClick={() => onStep(step)}>{words}</button>
  ) : (
    <div className="lp-how-step">{words}</div>
  );
}

/**
 * 4 · How it works: six steps beside one tablet in her hands. A step in the list, a dot's Back / Next, or (in the
 * moving story) the scroll picks which app screen the tablet shows. In the still story on phones, and without
 * JavaScript, the tablet gives way and each step shows its own small screen under its text; there a step has nothing
 * to pick, so it is plain text, not a button (a screen reader would otherwise announce buttons that do nothing).
 */
export default function InHand({ lang, step, onStep }: { lang: Lang; step: StoryStep; onStep: (s: StoryStep) => void }) {
  const first = step === STORY_STEPS[0];
  const last = step === STORY_STEPS[STORY_STEPS.length - 1];
  const tablet = useTablet();
  return (
    <>
      <div className="lp-inhand-bg" aria-hidden="true">
        <InkSlot className="lp-bg" fallback={<ArtImg name="bg-inhand" sizes="100vw" className="lp-bg" />}><InHandInk /></InkSlot>
      </div>
      <div className="lp-how">
        <div className="lp-how-text lp-panel">
          <div className="lp-inhand-head">
            <h2 id="inhand-title">{t(lang, 'landing.inhand_title')}</h2>
            <p>{t(lang, 'landing.inhand_lead')}</p>
          </div>
          <ol className="lp-how-steps">
            {STORY_STEPS.map((s) => (
              <li key={s} data-active={s === step}>
                <HowStep lang={lang} step={s} current={s === step} tablet={tablet} onStep={onStep} />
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
                // a click on a dot is a mouse shortcut for its step in the list (which keyboards and screen readers use)
                <li key={s} className="lp-dot" data-on={s === step || undefined} onClick={() => onStep(s)} />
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
        <style>{'.lp-step{display:none!important}.lp-how-shot{display:flex!important}'}</style>
      </noscript>
    </>
  );
}
