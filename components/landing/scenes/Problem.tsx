import { t } from '../../../lib/i18n';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import Caption from '../Caption';
import { Doodle, at } from '../Doodles';
import { ArtImg, Frame } from '../Frame';

/** 2 · Problem: the crowded hall, dimmed except for her (the spotlight), and three facts. */
export default function Problem({ lang }: { lang: Lang }) {
  const facts: [string, string][] = [
    ['landing.fact_visitors', 'landing.fact_visitors_note'],
    ['landing.fact_digital', 'landing.fact_digital_note'],
    ['landing.fact_form', 'landing.fact_form_note'],
  ];
  return (
    <>
      <div className="lp-copy">
        <h2 id="problem-title">{t(lang, 'landing.problem_title')}</h2>
        <p className="lp-lead">{t(lang, 'landing.problem_lead')}</p>
        <ul className="lp-facts">
          {facts.map(([k, note]) => (
            <li key={k}><strong>{t(lang, k)}</strong><span>{t(lang, note)}</span></li>
          ))}
        </ul>
      </div>
      <Frame
        bg="bg-queue-empty" sizes="(min-width: 900px) 58vw, 170vw" className="lp-art"
        label={t(lang, 'landing.art_alt_queue')}
        layers={
          <>
            <div className="lp-spot on" data-layer="spot" />
            <ArtImg name={ART['queue-citizen'].src} sizes="(min-width: 900px) 58vw, 170vw" className="lp-layer" style={place(ART['queue-citizen'].box)} layer="queue" />
          </>
        }
      >
        <Caption text={t(lang, 'landing.problem_her')} target="citizen" />
        <Doodle kind="form" style={at(22, 24, 5, 0, -8)} />
        <Doodle kind="token" style={at(73, 26, 5.5, 1.8, 9)} />
      </Frame>
    </>
  );
}
