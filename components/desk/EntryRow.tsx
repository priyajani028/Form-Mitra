import type { Lang } from '@/lib/types';
import type { EntrySummary } from '@/lib/desk/entry';
import { deskText } from './text';
import { skillTitle, timeText } from './format';

/**
 * One line of the desk's list: token, form name (or "cannot be opened"), time, language, status and how many papers are
 * missing. `fresh` marks a form that arrived since the clerk last looked; `current` the one open beside the list.
 */
export default function EntryRow({
  entry: e,
  lang,
  fresh,
  current,
  onOpen,
}: {
  entry: EntrySummary;
  lang: Lang;
  fresh: boolean;
  current: boolean;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className={`desk-row s-${e.status}${fresh ? ' fresh' : ''}${current ? ' current' : ''}`}
        onClick={onOpen}
        aria-current={current ? 'true' : undefined}
      >
        <span className="desk-rowtoken">{e.token}</span>
        <span className="desk-rowmain">
          {e.unreadable ? <b className="desk-rowunread">{deskText(lang, 'desk.unreadable')}</b> : <b>{skillTitle(lang, e.skillId)}</b>}
          <span className="desk-rowmeta">
            {timeText(e.createdAt, lang)}
            {!e.unreadable && <> · {deskText(lang, `desk.lang_${e.lang}`)}</>}
            {e.resubmitted && <> · <em>{deskText(lang, 'desk.resent')}</em></>}
          </span>
        </span>
        <span className="desk-rowside">
          <span className={`desk-badge b-${e.status}`}>{deskText(lang, `desk.status_${e.status}`)}</span>
          {!e.unreadable && (
            <span className={e.papers.missing ? 'desk-miss' : 'desk-ok'}>
              {e.papers.missing ? deskText(lang, 'desk.papers_missing', { n: e.papers.missing }) : deskText(lang, 'desk.papers_all')}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}
