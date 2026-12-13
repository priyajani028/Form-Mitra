'use client';
/**
 * The review card of /start: every answer as a row (a tap on a row changes that answer), the row Mitra is reading lit up
 * and kept in view, the papers to bring, and the declaration that the yes to the review's question stands for.
 */
import { useEffect, useRef, type RefObject } from 'react';
import type { Lang, Session, Skill } from '@/lib/types';
import { t } from '@/lib/i18n';
import { checklist, rowDisplay } from '@/lib/engine';
import { insteadLabel } from '@/lib/papers';
import { fieldIcon, type FieldIcon } from '@/lib/screen';
import { reducedMotion } from '@/components/Motion';
import { Card, Chip } from '@/components/ui';
import { CalendarIcon, CheckIcon, DocIcon, HashIcon, PersonIcon, QrIcon } from '@/components/Icons';
import './ReviewCard.css';

const ROW_ICONS: Record<FieldIcon, (p: { size?: number }) => JSX.Element> = { hash: HashIcon, calendar: CalendarIcon, doc: DocIcon, person: PersonIcon };

/**
 * Keeps the row being read aloud in view. Called by the screen, which owns the reading: the rows' box goes to ReviewCard
 * as `rowsRef`.
 */
export function useReadingRowScroll(readingField: string | undefined): RefObject<HTMLDivElement> {
  const rowsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!readingField) return;
    const row = rowsRef.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(readingField)}"]`);
    row?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [readingField]);
  return rowsRef;
}

export function ReviewCard({ lang, s, sk, readingField, rowsRef, onRow }: {
  lang: Lang;
  s: Session;
  sk: Skill;
  /** The field whose row Mitra is reading aloud right now, if any. */
  readingField: string | undefined;
  rowsRef: RefObject<HTMLDivElement>;
  onRow: (fieldId: string) => void;
}) {
  return (
    <Card className="form">
      <h3>
        <span>{t(lang, 'print.title')}</span>
        <QrIcon size={22} />
      </h3>
      <div className="rows" ref={rowsRef}>
        <div className="rrow cur" style={{ cursor: 'default' }}>
          <span className="ic"><DocIcon size={20} /></span>
          <span className="tx">{t(lang, 'print.service')}<b>{t(lang, sk.titleKey)}</b></span>
          <span className="stat ok"><CheckIcon size={14} /></span>
        </div>
        {sk.fields.map((fl) => {
          const a = s.answers[fl.id];
          const val = rowDisplay(s, fl);
          const [main, sub] = val.split(' · ');
          const Icon = ROW_ICONS[fieldIcon(fl.type)];
          return (
            <button key={fl.id} data-field={fl.id} className={`rrow${readingField === fl.id ? ' reading' : ''}`} onClick={() => onRow(fl.id)}>
              <span className="ic"><Icon size={20} /></span>
              <span className="tx">{t(lang, fl.labelKey)}<b>{main || '—'}</b>{sub && <small>{sub}</small>}</span>
              <span className={`stat ${a?.confirmed ? 'ok' : ''}`}>{a?.confirmed && <CheckIcon size={14} />}</span>
            </button>
          );
        })}
      </div>
      <div className="bring">
        <span>{t(lang, 'print.checklist')}</span>
        {checklist(s).map((c) => {
          // A paper said to be missing still goes on the list to bring, marked as missing rather than ticked.
          const miss = !c.optional && s.docs[c.id] === false;
          return (
            <Chip key={c.id} miss={miss}>
              {miss ? <span aria-hidden="true">✗</span> : <CheckIcon size={12} />} {insteadLabel(lang, c.labelKey, c.alt)}
              {miss && <em>· {t(lang, 'print.missing')}</em>}
            </Chip>
          );
        })}
      </div>
      {/* The yes to the review's question ("if everything is correct and true…") is this declaration. */}
      <p className="review-decl">{t(lang, 'declaration')}</p>
    </Card>
  );
}
