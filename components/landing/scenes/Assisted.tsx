import { t, tl } from '../../../lib/i18n';
import type { Lang } from '../../../lib/types';
import RailwayClip from '../RailwayClip';

/** WION's report of the clip (6 July 2022), which the clipping links to. */
const WION = 'https://www.wionews.com/india-news/india-viral-video-shows-railway-employee-churning-out-4-tickets-in-10-seconds-495062';

/**
 * Assisted use, after the story stage and before the proof: not everyone fills the form themselves. A real clip of a railway station
 * attendant working a ticket machine for passengers, framed like a print with its caption, beside a clipping of WION's
 * report; then what it shows, and the credit, which says plainly that this is a railway station, not Form Mitra.
 */
export default function Assisted({ lang }: { lang: Lang }) {
  return (
    <>
      <div className="lp-copy lp-assisted-head">
        <h2 id="assisted-title">{t(lang, 'landing.assisted_title')}</h2>
        <p className="lp-lead">{t(lang, 'landing.assisted_lead')}</p>
      </div>
      <div className="lp-assisted-media">
        <figure className="lp-print">
          <RailwayClip label={t(lang, 'landing.assisted_video')} play={t(lang, 'landing.assisted_play')} pause={t(lang, 'landing.assisted_pause')} />
          <figcaption>{t(lang, 'landing.assisted_caption')}</figcaption>
        </figure>
        <a className="lp-cutting" href={WION}>
          {/* eslint-disable-next-line @next/next/no-img-element -- one same-origin clipping, already sized; its alt names the report */}
          <img src="/landing/media/wion-article.webp" width={900} height={1082} alt={t(lang, 'landing.assisted_clip_alt')} loading="lazy" decoding="async" />
          <span className="lp-cutting-link">{t(lang, 'landing.assisted_clip_link')}<span aria-hidden="true">↗</span></span>
        </a>
      </div>
      <div className="lp-assisted-insight">
        <h3>{t(lang, 'landing.assisted_insight_title')}</h3>
        {tl(lang, 'landing.assisted_insight').map((p) => <p key={p}>{p}</p>)}
        <p className="lp-assisted-fit">{t(lang, 'landing.assisted_fit')}</p>
        <p className="lp-credit">
          {t(lang, 'landing.assisted_credit')}
          <br />
          <em>{t(lang, 'landing.assisted_reference')}</em>
        </p>
      </div>
    </>
  );
}
