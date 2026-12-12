import { t } from '../../lib/i18n';
import { SAMPLE_TOKEN } from '../../lib/landing';
import type { Lang } from '../../lib/types';

/** The waiting list: the sample token on top, then two that came before it (made up). */
const WAITING = [SAMPLE_TOKEN, '4817', '4809'] as const;

/**
 * A browser-window mock-up of the counter desk (sample data, landing palette): a window bar, a search box with the
 * token in it, the waiting list, and the form's papers. Uses the landing words only (landing.desk_* and the app's own
 * paper and form names): the real desk's text files and pages must not reach the landing page (check-chunks).
 * `typed` is what the search box shows; the token's row is current once it is the whole token. The moving story
 * types into the box itself, so the box is uncontrolled (defaultValue) and React never puts the old value back.
 */
export default function DeskWindow({ lang, typed = SAMPLE_TOKEN }: { lang: Lang; typed?: string }) {
  const found = typed === SAMPLE_TOKEN;
  return (
    <div className="lp-dw">
      <div className="lp-dw-in">
        <div className="lp-dw-bar">
          <span className="lp-dw-dots" aria-hidden="true">
            <span className="lp-dw-dot" /><span className="lp-dw-dot" /><span className="lp-dw-dot" />
          </span>
          <strong className="lp-dw-title">{t(lang, 'landing.desk_title')}</strong>
        </div>
        <div className="lp-dw-search">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true" focusable="false">
            <circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" />
          </svg>
          <input type="text" readOnly tabIndex={-1} defaultValue={typed} aria-label={t(lang, 'landing.desk_search')} data-layer="typed" />
        </div>
        <div className="lp-dw-body">
          <div className="lp-dw-list">
            <p>{t(lang, 'landing.desk_waiting')}</p>
            <ol>
              {WAITING.map((n) => (
                <li key={n} aria-current={found && n === SAMPLE_TOKEN ? 'true' : undefined}>
                  {n === SAMPLE_TOKEN && <span className="lp-dw-hl" aria-hidden="true" />}
                  <span>{n}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="lp-dw-detail">
            <p className="lp-dw-form"><b>{SAMPLE_TOKEN}</b> {t(lang, 'service.title')}</p>
            <ul>
              <li className="have"><span>{t(lang, 'doc.child_aadhaar')}</span><em>{t(lang, 'landing.desk_have')}</em></li>
              <li className="alt"><span>{t(lang, 'paper.voter_id')}</span><em>{t(lang, 'landing.desk_bringing')}</em></li>
              <li className="missing"><span>{t(lang, 'doc.old_certificate')}</span><em>{t(lang, 'landing.desk_missing')}</em></li>
            </ul>
            <div className="lp-dw-btns" aria-hidden="true">
              <span>{t(lang, 'landing.desk_done')}</span>
              <span>{t(lang, 'landing.desk_print')}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
