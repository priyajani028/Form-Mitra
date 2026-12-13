import type { Session, Skill } from '@/lib/types';
import { t } from '@/lib/i18n';
import { checklist, rowDisplay } from '@/lib/engine';
import { paperNoteKey } from '@/lib/submit/papers';
import { insteadLabel } from '@/lib/papers';

/** A checklist row; `optional` marks a paper that is only needed if the person has it. */
type Paper = ReturnType<typeof checklist>[number] & { optional?: boolean };

/**
 * The SAMPLE-marked sheet that is printed: the form's rows, the QR for the employee, the papers to bring, the declaration
 * and a box to sign (or put a thumb impression), date and place. It is the only part of the print page that prints.
 */
export default function PrintSheet({ s, sk, qr }: { s: Session; sk: Skill; qr: string }) {
  const lang = s.lang;
  const papers: Paper[] = checklist(s);
  return (
    <div className="sheet">
      <div className="wm" aria-hidden="true">{sk.print.watermark}</div>
      <div className="qr">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {qr && <img src={qr} alt={t(lang, 'print.qr')} width={150} height={150} />}
        <div>{t(lang, 'print.qr')}</div>
      </div>
      <h1>{t(lang, sk.print.titleKey)}</h1>
      <div>{t(lang, 'print.service')}: <b>{t(lang, sk.titleKey)}</b></div>
      <div className="sample">{t(lang, 'print.sample')}</div>
      <table>
        <tbody>
          {sk.fields.map((f) => (
            <tr key={f.id}>
              <td>{t(lang, f.labelKey)}</td>
              <td>{rowDisplay(s, f) || t(lang, 'print.empty')}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>{t(lang, 'print.checklist')}</h3>
      <ul>
        {papers.map((c) => {
          const note = paperNoteKey(c);
          return (
            <li key={c.id}>
              {c.have ? '☑' : '☐'} {insteadLabel(lang, c.labelKey, c.alt)}{note ? ` (${t(lang, note)})` : ''}
            </li>
          );
        })}
      </ul>
      <div className="decl">{t(lang, 'declaration')}</div>
      <div className="signbox">
        <div className="sign">{t(lang, 'print.sign')}</div>
        <div className="dp">
          <div>{t(lang, 'print.date')}</div>
          <div>{t(lang, 'print.place')}</div>
        </div>
      </div>
      <div className="note">{t(lang, 'print.note')} {t(lang, 'ui.sample_note')}</div>
    </div>
  );
}
