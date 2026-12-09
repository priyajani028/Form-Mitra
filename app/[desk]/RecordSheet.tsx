import type { Lang, Session } from '@/lib/types';
import { t } from '@/lib/i18n';
import { dt } from './text';
import { getSkill } from '@/lib/skills';
import { describeValue } from '@/lib/engine';
import { keypadOnly } from '@/lib/privacy';
import { paperLabel, type PaperRecord } from '@/lib/submission';
import type { EntryDetail } from '@/lib/counter';
import { timeText } from './deskLang';

/** A form's name for the counter, or its id when this build does not know the form. */
export function skillTitle(lang: Lang, skillId: string): string {
  const sk = getSkill(skillId);
  return sk ? t(lang, sk.titleKey) : skillId;
}

/** A paper's name for the counter: its desk name where the applicant's says "Your …" (desk.doc_<id>), else the shared one. */
function deskPaper(lang: Lang, id: string): string {
  const key = `desk.doc_${id}`;
  const own = dt(lang, key);
  return own === key ? paperLabel(lang, id) : own;
}

function paperState(lang: Lang, p: PaperRecord): string {
  if (p.status === 'have') return dt(lang, 'desk.paper_have');
  if (p.status === 'alt') return dt(lang, 'desk.paper_alt', { paper: p.alt ? paperLabel(lang, p.alt) : '' });
  if (p.status === 'missing') return p.optional ? dt(lang, 'desk.paper_optional') : dt(lang, 'desk.paper_missing');
  return dt(lang, 'desk.paper_unknown');
}

/**
 * One sent form, in the look of the printed sheet: every field of the form with its label, the papers with what the
 * person said about each, and the token. Shown in the detail view, and the only part of the counter page that prints.
 * Labels and values are in the counter's language; a name shows both spellings.
 */
export default function RecordSheet({ entry, lang }: { entry: EntryDetail; lang: Lang }) {
  const sk = getSkill(entry.skillId);
  const view = { lang } as Session;
  const missing = entry.papers.filter((p) => p.status === 'missing' && !p.optional).length;
  return (
    <div className="sheet desk-sheet">
      <div className="desk-sheettoken">
        <span>{dt(lang, 'desk.token')}</span>
        <b>{entry.token}</b>
      </div>
      <h1>{sk ? t(lang, sk.print.titleKey) : entry.skillId}</h1>
      <div>{t(lang, 'print.service')}: <b>{skillTitle(lang, entry.skillId)}</b></div>
      <div className="desk-sheetmeta">
        {dt(lang, 'desk.lang')}: {dt(lang, `desk.lang_${entry.lang}`)} · {dt(lang, 'desk.sent_at')}: {timeText(entry.createdAt, lang)}
        {entry.resubmitted ? ` · ${dt(lang, 'desk.changed_at')}: ${timeText(entry.updatedAt, lang)}` : ''}
      </div>
      <table>
        <tbody>
          {sk
            ? sk.fields.map((f) => {
                const a = entry.answers[f.id];
                const value = a?.value ? describeValue(view, f, a).display : '';
                return (
                  <tr key={f.id}>
                    <td>{t(lang, f.labelKey)}</td>
                    <td className={value ? undefined : 'desk-blank'}>
                      {value
                        ? value.split('\n').map((line, i) => <div key={i}>{line}</div>)
                        : keypadOnly(f)
                          ? dt(lang, 'desk.private_field')
                          : t(lang, 'print.empty')}
                    </td>
                  </tr>
                );
              })
            : Object.entries(entry.answers).map(([id, a]) => (
                <tr key={id}>
                  <td>{id}</td>
                  <td>{a.value}</td>
                </tr>
              ))}
        </tbody>
      </table>
      <h3>
        {dt(lang, 'desk.papers')}
        {missing > 0 && <span className="desk-sheetmiss"> · {dt(lang, 'desk.papers_missing', { n: missing })}</span>}
      </h3>
      <ul className="desk-papers">
        {entry.papers.map((p) => (
          <li key={p.id} className={`p-${p.status}${p.optional ? ' p-optional' : ''}`}>
            <span className="desk-pmark" aria-hidden="true">{p.status === 'have' ? '☑' : p.status === 'alt' ? '⇄' : p.status === 'missing' && !p.optional ? '✗' : '☐'}</span>
            <span className="desk-pname">{deskPaper(lang, p.id)}</span>
            <span className="desk-pstate">{paperState(lang, p)}</span>
          </li>
        ))}
      </ul>
      <div className="note">{dt(lang, 'desk.sheet_note', { token: entry.token })}</div>
    </div>
  );
}
