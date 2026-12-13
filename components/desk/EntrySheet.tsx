import type { Lang, Session, SkillField } from '@/lib/types';
import { t } from '@/lib/i18n';
import { getSkill } from '@/lib/skills';
import { describeValue } from '@/lib/engine';
import { keypadOnly } from '@/lib/privacy';
import { paperCounts, paperLabel, type PaperRecord } from '@/lib/submit';
import type { EntryDetail } from '@/lib/desk/entry';
import { deskText } from './text';
import { skillTitle, timeText } from './format';

/**
 * One sent form, in the look of the printed sheet: every field of the form with its label, the papers with what the
 * person said about each, and the token. Shown in the detail view, and the only part of the counter page that prints.
 * Labels and values are in the counter's language; a name shows both spellings. Used by the desk and the demo desk.
 */

/** A paper's name for the counter: its desk name where the applicant's says "Your …" (desk.doc_<id>), else the shared one. */
function deskPaper(lang: Lang, id: string): string {
  const key = `desk.doc_${id}`;
  const own = deskText(lang, key);
  return own === key ? paperLabel(lang, id) : own;
}

function paperState(lang: Lang, p: PaperRecord): string {
  if (p.status === 'have') return deskText(lang, 'desk.paper_have');
  if (p.status === 'alt') return deskText(lang, 'desk.paper_alt', { paper: p.alt ? paperLabel(lang, p.alt) : '' });
  if (p.status === 'missing') return p.optional ? deskText(lang, 'desk.paper_optional') : deskText(lang, 'desk.paper_missing');
  return deskText(lang, 'desk.paper_unknown');
}

/** The box before a paper: has it, brings another, missing (and needed), or not asked or optional. */
function paperMark(p: PaperRecord): string {
  if (p.status === 'have') return '☑';
  if (p.status === 'alt') return '⇄';
  if (p.status === 'missing' && !p.optional) return '✗';
  return '☐';
}

/** What an empty field says: a keypad-only number is never sent (ask the person for it); anything else was left blank. */
function blankText(lang: Lang, f: SkillField): string {
  return keypadOnly(f) ? deskText(lang, 'desk.private_field') : t(lang, 'print.empty');
}

export default function EntrySheet({ entry, lang }: { entry: EntryDetail; lang: Lang }) {
  const sk = getSkill(entry.skillId);
  const view = { lang } as Session;
  const { missing } = paperCounts(entry.papers);
  return (
    <div className="sheet desk-sheet">
      <div className="desk-sheettoken">
        <span>{deskText(lang, 'desk.token')}</span>
        <b>{entry.token}</b>
      </div>
      <h1>{sk ? t(lang, sk.print.titleKey) : entry.skillId}</h1>
      <div>{t(lang, 'print.service')}: <b>{skillTitle(lang, entry.skillId)}</b></div>
      <div className="desk-sheetmeta">
        {deskText(lang, 'desk.lang')}: {deskText(lang, `desk.lang_${entry.lang}`)} · {deskText(lang, 'desk.sent_at')}: {timeText(entry.createdAt, lang)}
        {entry.resubmitted ? ` · ${deskText(lang, 'desk.changed_at')}: ${timeText(entry.updatedAt, lang)}` : ''}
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
                      {value ? value.split('\n').map((line, i) => <div key={i}>{line}</div>) : blankText(lang, f)}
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
        {deskText(lang, 'desk.papers')}
        {missing > 0 && <span className="desk-sheetmiss"> · {deskText(lang, 'desk.papers_missing', { n: missing })}</span>}
      </h3>
      <ul className="desk-papers">
        {entry.papers.map((p) => (
          <li key={p.id} className={`p-${p.status}${p.optional ? ' p-optional' : ''}`}>
            <span className="desk-pmark" aria-hidden="true">{paperMark(p)}</span>
            <span className="desk-pname">{deskPaper(lang, p.id)}</span>
            <span className="desk-pstate">{paperState(lang, p)}</span>
          </li>
        ))}
      </ul>
      <div className="note">{deskText(lang, 'desk.sheet_note', { token: entry.token })}</div>
    </div>
  );
}
