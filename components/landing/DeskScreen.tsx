import { t } from '../../lib/i18n';
import { SAMPLE_TOKEN } from '../../lib/landing';
import type { Lang } from '../../lib/types';

/**
 * A mock-up of the counter desk on the clerk's monitor (sample data, landing palette). Uses landing.desk_* words only:
 * the desk's own text files must not reach the landing page (check-chunks). Paper and form names are the app's.
 */
export default function DeskScreen({ lang }: { lang: Lang }) {
  return (
    <div className="lp-desk">
      <div className="lp-desk-head">
        <strong>{t(lang, 'landing.desk_title')}</strong>
        <span className="lp-desk-box">{SAMPLE_TOKEN}</span>
      </div>
      <div className="lp-desk-body">
        <div className="lp-desk-list">
          <p>{t(lang, 'landing.desk_waiting')}</p>
          <ol>
            <li aria-current="true">{SAMPLE_TOKEN}</li>
            <li>4817</li>
            <li>4809</li>
          </ol>
        </div>
        <div className="lp-desk-form">
          <p className="lp-desk-title"><b>{SAMPLE_TOKEN}</b> {t(lang, 'service.title')}</p>
          <ul>
            <li className="have"><span>{t(lang, 'doc.child_aadhaar')}</span><em>{t(lang, 'landing.desk_have')}</em></li>
            <li className="alt"><span>{t(lang, 'paper.voter_id')}</span><em>{t(lang, 'landing.desk_bringing')}</em></li>
            <li className="missing"><span>{t(lang, 'doc.old_certificate')}</span><em>{t(lang, 'landing.desk_missing')}</em></li>
          </ul>
          <div className="lp-desk-btns" aria-hidden="true">
            <span>{t(lang, 'landing.desk_done')}</span>
            <span>{t(lang, 'landing.desk_print')}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
