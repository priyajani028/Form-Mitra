import { t } from '@/lib/i18n';
import { SAMPLE_NAME, SAMPLE_TOKEN, type StoryStep } from '@/lib/landing';
import type { Lang } from '@/lib/types';

/**
 * A mock-up of one app screen on the tablet in her hands (sample data, landing palette; it does not run the engine).
 * Sentences are the app's own where it has them. The sample papers: the child's Aadhaar is there, "your ID" is
 * replaced by a voter ID, the old certificate is missing (the counter desk mock-up shows the same three).
 */

/** One paper tile on the papers screen, with its mark: have it, bringing another, or missing. */
function Paper({ pic, label, mark, note }: { pic: string; label: string; mark: 'have' | 'alt' | 'missing'; note?: string }) {
  return (
    <li className={`lp-paper ${mark}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the app's own paper drawings (SVG) */}
      <img src={`/docs/${pic}.svg`} alt="" loading="lazy" decoding="async" />
      <span className="lp-mark" aria-hidden="true">{mark === 'have' ? '✓' : mark === 'alt' ? '↺' : '✕'}</span>
      <span className="lp-paper-name">{label}</span>
      {note && <span className="lp-paper-note">{note}</span>}
    </li>
  );
}

/** The screen of one story step. */
export default function TabletScreen({ lang, step }: { lang: Lang; step: StoryStep }) {
  const voter = t(lang, 'paper.voter_id');
  const yesNo = (
    <div className="lp-tab-yn" aria-hidden="true">
      <span>{t(lang, 'yes')}</span>
      <span>{t(lang, 'no')}</span>
    </div>
  );
  return (
    <div className={`lp-tab lp-tab-${step}`} data-step={step}>
      {step === 'need' && (
        <>
          <p className="lp-tab-mitra">{t(lang, 'landing.hero_tablet_greet')}</p>
          <p className="lp-tab-heard"><span>{t(lang, 'ui.heard')}</span> {t(lang, 'service.title')}</p>
          <p className="lp-tab-mitra">{t(lang, 'request.confirm')}</p>
          {yesNo}
        </>
      )}
      {step === 'check' && (
        <>
          <p className="lp-tab-label">{t(lang, 'service.title')}</p>
          {/* Two of the form's yes/no rules (skills/birth-cert-name-correction.json), both answered yes. */}
          <ul className="lp-rules">
            {(['gate.registered', 'gate.age'] as const).map((k) => (
              <li key={k} className="lp-rule">
                <span className="lp-rule-q">{t(lang, k)}</span>
                <span className="lp-rule-a"><span className="lp-tick" aria-hidden="true">✓</span>{t(lang, 'yes')}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {step === 'papers' && (
        <>
          <p className="lp-tab-mitra">{t(lang, 'docs.ask')}</p>
          <ul className="lp-papers">
            <Paper pic="birth_certificate" label={t(lang, 'doc.old_certificate')} mark="missing" />
            <Paper pic="aadhaar_card" label={t(lang, 'doc.child_aadhaar')} mark="have" />
            <Paper pic="voter_id" label={t(lang, 'doc.parent_id')} mark="alt" note={t(lang, 'token.alt', { paper: voter })} />
          </ul>
        </>
      )}
      {step === 'question' && (
        <>
          <p className="lp-tab-mitra">{t(lang, 'field.reg_no.ask')}</p>
          <span className="lp-tab-paper">
            {/* eslint-disable-next-line @next/next/no-img-element -- the app's own paper drawing (SVG) */}
            <img src="/docs/birth_certificate.svg" alt="" loading="lazy" decoding="async" />
            {/* The skill's `where` box for reg_no on the old certificate ([7, 7.7, 39.2, 2.9] of the square drawing),
                doubled in height because only the top half of the paper is shown. */}
            <span className="lp-tab-hl" style={{ left: '6%', top: '13.4%', width: '41.2%', height: '8.8%' }} />
          </span>
          <p className="lp-tab-heard"><span>{t(lang, 'ui.heard')}</span> {t(lang, 'field.reg_no.example')}</p>
        </>
      )}
      {step === 'spell' && (
        <>
          <p className="lp-tab-label">{t(lang, 'field.correct_name.label')}</p>
          <div className="lp-tab-look">
            <span className="lp-tab-pic">
              {/* eslint-disable-next-line @next/next/no-img-element -- the app's own paper drawing (SVG) */}
              <img src="/docs/aadhaar_card.svg" alt="" loading="lazy" decoding="async" />
              {/* Where the name is printed: the skill's `where` box for correct_name on the child's Aadhaar. */}
              <span className="lp-tab-hl" style={{ left: '26.2%', top: '25.2%', width: '43.9%', height: '13.7%' }} />
            </span>
            <p className="lp-tab-spell">
              <strong>{SAMPLE_NAME.spelled}</strong>
              <span>{lang === 'gu' ? SAMPLE_NAME.gu : SAMPLE_NAME.latin}</span>
            </p>
          </div>
          <p className="lp-tab-mitra">{t(lang, 'readback.person_name', { spelled: SAMPLE_NAME.spelled, value: SAMPLE_NAME.latin })}</p>
          {yesNo}
        </>
      )}
      {step === 'token' && (
        <>
          <p className="lp-tab-label">{t(lang, 'token.title')}</p>
          <p className="lp-tab-token">
            {SAMPLE_TOKEN.split('').map((d, i) => <span key={i}>{d}</span>)}
          </p>
          <ul className="lp-bring">
            <li className="have">{t(lang, 'doc.child_aadhaar')}</li>
            <li className="alt">{voter}</li>
            <li className="missing">{t(lang, 'doc.old_certificate')}</li>
          </ul>
        </>
      )}
    </div>
  );
}
