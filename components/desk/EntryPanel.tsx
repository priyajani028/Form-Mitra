import type { Lang } from '@/lib/types';
import type { EntryDetail } from '@/lib/desk/entry';
import { BackIcon, CheckIcon, PrintIcon } from '@/components/Icons';
import { deskText } from './text';
import { timeText } from './format';
import EntrySheet from './EntrySheet';
import Unreadable from './Unreadable';

/**
 * The open form beside the list: Back, Print and Mark done, any failure or "changed since you opened it" notice, the
 * token, status and times, and then the form sheet (the only part that prints). A form that could not be decrypted has
 * no Print button and no language, and shows a notice in place of the sheet.
 */
export default function EntryPanel({
  entry,
  lang,
  busy = false,
  failText,
  changed = false,
  showDeleteTime = true,
  onBack,
  onDone,
}: {
  entry: EntryDetail;
  lang: Lang;
  /** A request is on its way: Mark done waits. */
  busy?: boolean;
  failText?: string;
  /** The form was sent again with changes after it was opened. */
  changed?: boolean;
  /** The row saying when the form will be deleted; the demo has none. */
  showDeleteTime?: boolean;
  onBack: () => void;
  onDone: () => void;
}) {
  return (
    <section className="desk-detail" aria-label={deskText(lang, 'desk.details')}>
      <div className="desk-actions noprint">
        <button type="button" className="desk-ghost" onClick={onBack}>
          <BackIcon size={18} /> {deskText(lang, 'desk.back')}
        </button>
        <span className="desk-grow" />
        {!entry.unreadable && (
          <button type="button" className="desk-ghost" onClick={() => window.print()}>
            <PrintIcon size={18} /> {deskText(lang, 'desk.print')}
          </button>
        )}
        <button type="button" className="desk-primary" disabled={busy || entry.status === 'done'} onClick={onDone}>
          <CheckIcon size={18} /> {entry.status === 'done' ? deskText(lang, 'desk.status_done') : deskText(lang, 'desk.mark_done')}
        </button>
      </div>
      {/* With a form open the list column may be hidden (tablet), so a failure is said here. */}
      {failText && <p className="desk-error noprint" role="alert">{failText}</p>}
      {changed && entry.status !== 'done' && <p className="desk-changed noprint" role="alert">{deskText(lang, 'desk.changed_notice')}</p>}
      <dl className="desk-card desk-meta noprint">
        <div><dt>{deskText(lang, 'desk.token')}</dt><dd className="desk-bigtoken">{entry.token}</dd></div>
        <div><dt>{deskText(lang, 'desk.status')}</dt><dd><span className={`desk-badge b-${entry.status}`}>{deskText(lang, `desk.status_${entry.status}`)}</span>{entry.resubmitted && <em className="desk-resent">{deskText(lang, 'desk.resent')}</em>}</dd></div>
        {!entry.unreadable && <div><dt>{deskText(lang, 'desk.lang')}</dt><dd>{deskText(lang, `desk.lang_${entry.lang}`)}</dd></div>}
        <div><dt>{deskText(lang, 'desk.sent_at')}</dt><dd>{timeText(entry.createdAt, lang)}</dd></div>
        {entry.resubmitted && <div><dt>{deskText(lang, 'desk.changed_at')}</dt><dd>{timeText(entry.updatedAt, lang)}</dd></div>}
        <div><dt>{deskText(lang, 'desk.handled_by')}</dt><dd>{entry.handledBy ?? '—'}</dd></div>
        {showDeleteTime && <div><dt>{deskText(lang, 'desk.deleted_at')}</dt><dd>{timeText(entry.expiresAt, lang)}</dd></div>}
      </dl>
      {entry.unreadable ? <Unreadable lang={lang} /> : <EntrySheet entry={entry} lang={lang} />}
    </section>
  );
}
