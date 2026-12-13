'use client';
import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import './NameParts.css';

/**
 * "Which detail do you want to change?": each filled detail as a large button, with its label and its value.
 * A tap only reports which field; the engine decides what happens next.
 */
export default function ChangePicker({ lang, options, onPick }: { lang: Lang; options: { id: string; label: string; value: string }[]; onPick: (id: string) => void }) {
  return (
    <div className="nameparts changepick" role="group" aria-label={t(lang, 'change.which')}>
      {options.map((o) => (
        <button key={o.id} type="button" className="namepart" onClick={() => onPick(o.id)}>
          <b>{o.label}</b>
          <small>{o.value}</small>
        </button>
      ))}
    </div>
  );
}
