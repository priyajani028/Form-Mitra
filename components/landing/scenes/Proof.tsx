import { t, tl } from '../../../lib/i18n';
import { SERVICES_PLANNED, SERVICES_WORKING } from '../../../lib/landing';
import type { Lang } from '../../../lib/types';
import { Doodle } from '../Doodles';

/** 7 · Proof: what it changes for citizens, for civic centres, and for privacy; then today's services. */
export default function Proof({ lang }: { lang: Lang }) {
  const cards: [string, string][] = [
    ['landing.proof_citizen_title', 'landing.proof_citizen'],
    ['landing.proof_centre_title', 'landing.proof_centre'],
    ['landing.proof_privacy_title', 'landing.proof_privacy'],
  ];
  return (
    <>
      <Doodle kind="tick" className="lp-dd-proof lp-dd-proof-1" />
      <Doodle kind="token" className="lp-dd-proof lp-dd-proof-2" />
      <h2 id="proof-title">{t(lang, 'landing.proof_title')}</h2>
      <div className="lp-cards">
        {cards.map(([title, list]) => (
          <article key={title} className="lp-card">
            <h3>{t(lang, title)}</h3>
            <ul>{tl(lang, list).map((p) => <li key={p}>{p}</li>)}</ul>
          </article>
        ))}
      </div>
      <div className="lp-services">
        <p><strong>{t(lang, 'landing.services_strip', { working: SERVICES_WORKING.length, planned: SERVICES_PLANNED.length })}</strong></p>
        <ul>
          {SERVICES_WORKING.map((k) => <li key={k} className="on">{t(lang, k)}</li>)}
          {SERVICES_PLANNED.map((k) => <li key={k}>{t(lang, k)}</li>)}
        </ul>
      </div>
    </>
  );
}
