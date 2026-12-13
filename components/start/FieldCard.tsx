'use client';
/**
 * The card of the field being asked on /start: where to look on the paper, the answer box (empty slots, then the value
 * read back), the words of a name to pick from when one is wrong, a date picker, and the name's two spellings to correct
 * by hand at the read-back.
 */
import type { Lang, Session, Skill, SkillField } from '@/lib/types';
import { t } from '@/lib/i18n';
import { describeValue, nameFix } from '@/lib/engine';
import { slotCount } from '@/lib/screen';
import { Card } from '@/components/ui';
import NameParts from '@/components/NameParts';
import { FieldVisual } from '@/components/FieldVisual';
import { FieldBox, NameEdit } from '@/components/FieldBox';

export function FieldCard({ lang, s, sk, f, onPickPart, onPickDate, onSaveName }: {
  lang: Lang;
  s: Session;
  sk: Skill | null;
  f: SkillField;
  onPickPart: (idx: number) => void;
  /** A date picked in the browser's date box, as YYYY-MM-DD. */
  onPickDate: (value: string) => void;
  onSaveName: (local: string, latin: string) => void;
}) {
  const fieldView = s.pending ? describeValue(s, f, { value: s.pending, latin: s.pendingLatin, local: s.pendingLocal }) : null;
  const partsView = nameFix(s);
  return (
    <Card className="fieldcard">
      <FieldVisual lang={lang} field={f} skill={sk} s={s} />
      <FieldBox key={s.awaiting === 'confirm' && fieldView ? `v:${fieldView.display}` : 'ask'} lang={lang} field={f} view={s.awaiting === 'confirm' ? fieldView : null} boxes={slotCount(f)} />
      {partsView && <NameParts lang={lang} words={partsView.words} chosen={partsView.chosen} onPick={onPickPart} />}
      {/* Below the box, so the picture and the box stay put when the picker goes away on the read-back. */}
      {f.type === 'date' ? (
        s.awaiting === 'value' && (
          <div style={{ marginTop: 12 }}>
            <input
              className="dateinput"
              type="date"
              aria-label={t(lang, 'ui.pick_date')}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => e.target.value && onPickDate(e.target.value)}
            />
          </div>
        )
      ) : null}
      {s.awaiting === 'confirm' && fieldView?.names && (
        <NameEdit key={`${fieldView.names.local}|${fieldView.names.latin}`} lang={lang} local={fieldView.names.local} latin={fieldView.names.latin} onSave={onSaveName} />
      )}
    </Card>
  );
}
