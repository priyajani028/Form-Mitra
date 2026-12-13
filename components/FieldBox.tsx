'use client';
/**
 * The field step's answer box, shaped like a search box: empty slots while the value is asked, then the value read back
 * (in parts, or a name in its two spellings). NameEdit below it lets the person correct a name's two spellings by hand
 * when speech gets them wrong.
 */
import { useEffect, useRef, useState } from 'react';
import type { Lang, SkillField } from '@/lib/types';
import { t } from '@/lib/i18n';
import type { ValueView } from '@/lib/engine';
import { CheckIcon, SearchIcon } from './Icons';
import { reducedMotion } from './Motion';
import './FieldBox.css';

/** The box with `boxes` empty slots, or the captured value. */
export function FieldBox({ lang, field, view, boxes }: { lang: Lang; field: SkillField; view: ValueView | null; boxes: number }) {
  const box = useRef<HTMLDivElement>(null);
  // A value read back ("Is this right?") is brought into view once, as it lands (each read-back mounts a new box): on a
  // phone or a short laptop it would sit below the picture.
  const readBack = !!view;
  useEffect(() => {
    if (readBack) box.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, [readBack]);
  const label = t(lang, field.labelKey);
  const en = lang !== 'en' ? t('en', field.labelKey) : '';
  let chips: string[] | null = null;
  let sep = false;
  if (view) {
    if (field.type === 'regno') { chips = view.parts; sep = true; }
    else if (field.type === 'date') chips = view.display.split(' ');
    else if (field.type === 'amount' || field.type === 'text' || field.type === 'digits') chips = view.parts;
    else chips = null;
  }
  return (
    <div className="fieldbox" ref={box}>
      <div className="fb-label">
        <SearchIcon size={22} />
        <span>{label}{en && <em> · {en}</em>}</span>
      </div>
      {view?.names ? (
        <div className="names">
          <div><small>{t(lang, 'ui.name_gu')}</small><b lang="gu">{view.names.local}</b></div>
          <div><small>{t(lang, 'ui.name_en')}</small><b lang="en">{view.names.latin}</b></div>
        </div>
      ) : chips ? (
        <div className="chipsval">
          {chips.map((c, i) => (
            <span key={i} className="vchip-wrap">
              {sep && i > 0 && <span className="slash">/</span>}
              <span className="vchip">{c}</span>
            </span>
          ))}
        </div>
      ) : (
        <div className="slots" aria-hidden="true">
          {Array.from({ length: boxes }).map((_, i) => <i key={i} />)}
        </div>
      )}
    </div>
  );
}

/** The two spellings of a name, editable by hand when speech gets it wrong. */
export function NameEdit({ lang, local, latin, onSave }: { lang: Lang; local: string; latin: string; onSave: (local: string, latin: string) => void }) {
  const [gu, setGu] = useState(local);
  const [en, setEn] = useState(latin);
  return (
    <form className="nameedit" onSubmit={(e) => { e.preventDefault(); onSave(gu.trim(), en.trim()); }}>
      <div className="edithint">{t(lang, 'ui.edit_hint')}</div>
      <label>
        <span>{t(lang, 'ui.name_gu')}</span>
        <input value={gu} onChange={(e) => setGu(e.target.value)} lang="gu" aria-label={t(lang, 'ui.name_gu')} />
      </label>
      <label>
        <span>{t(lang, 'ui.name_en')}</span>
        <input value={en} onChange={(e) => setEn(e.target.value.toUpperCase())} lang="en" aria-label={t(lang, 'ui.name_en')} />
      </label>
      <button className="pill" type="submit" disabled={!gu.trim() && !en.trim()}><CheckIcon size={20} /> {t(lang, 'ui.save')}</button>
    </form>
  );
}
