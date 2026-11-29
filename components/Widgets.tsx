'use client';
import { useState } from 'react';
import type { Lang, Session, Skill, SkillField } from '@/lib/types';
import { LANGS, t } from '@/lib/i18n';
import type { ValueView } from '@/lib/engine';
import { keypadExample, keypadKeys } from '@/lib/keypad';
import { CheckIcon, SearchIcon, XIcon } from './Icons';

export function LangChips({ lang, onPick }: { lang: Lang; onPick: (l: Lang) => void }) {
  return (
    <div className="chips" role="group" aria-label="Language">
      {LANGS.map((l) => (
        <button key={l.code} className={`chip ${lang === l.code ? 'on' : ''}`} onClick={() => onPick(l.code)}>
          {l.label}
        </button>
      ))}
    </div>
  );
}

/* ---------- document tiles (old certificate, Aadhaar, ID) ---------- */
function DocArt({ id }: { id: string }) {
  if (id === 'old_certificate') {
    return (
      <svg viewBox="0 0 64 80" className="docart">
        <rect x="3" y="3" width="58" height="74" rx="6" fill="#fbf1d0" stroke="#e6cf86" strokeWidth="2" />
        <circle cx="16" cy="16" r="6" fill="none" stroke="#c9a640" strokeWidth="2.5" />
        <rect x="26" y="12" width="28" height="4" rx="2" fill="#d9bf6a" />
        <rect x="12" y="30" width="40" height="4" rx="2" fill="#e6cf86" />
        <rect x="12" y="40" width="34" height="4" rx="2" fill="#e6cf86" />
        <rect x="12" y="50" width="38" height="4" rx="2" fill="#e6cf86" />
        <rect x="12" y="60" width="24" height="4" rx="2" fill="#e6cf86" />
      </svg>
    );
  }
  const top = id.includes('aadhaar') ? '#f5a721' : id === 'address_proof' ? '#4b7bec' : id === 'income_proof' ? '#a55eea' : '#2f9e63';
  return (
    <svg viewBox="0 0 64 80" className="docart">
      <rect x="3" y="14" width="58" height="52" rx="6" fill="#fff" stroke="#d6dcef" strokeWidth="2" />
      <path d="M3 20a6 6 0 0 1 6-6h46a6 6 0 0 1 6 6v6H3z" fill={top} />
      <circle cx="19" cy="40" r="6" fill="#c7cde6" />
      <path d="M9 58a10 8 0 0 1 20 0z" fill="#c7cde6" />
      <rect x="36" y="36" width="20" height="4" rx="2" fill="#c7cde6" />
      <rect x="36" y="46" width="14" height="4" rx="2" fill="#dfe3f2" />
    </svg>
  );
}

export function DocCards({ skill, s, onToggle }: { skill: Skill; s: Session; onToggle: (id: string) => void }) {
  return (
    <div className="card">
      <div className="docs" style={{ gridTemplateColumns: `repeat(${Math.min(skill.documents.length, 3)}, 1fr)` }}>
        {skill.documents.map((d, i) => {
          const focus = s.docMode === 'each' && s.docIdx === i;
          const state = s.docs[d.id];
          return (
            <button key={d.id} type="button" className={`doc ${focus ? 'focus' : ''}`} onClick={() => onToggle(d.id)} aria-pressed={state === true}>
              <div className="docbox">
                <DocArt id={d.id} />
                {state === true && <span className="badge ok"><CheckIcon size={14} /></span>}
                {state === false && <span className="badge no"><XIcon size={14} /></span>}
              </div>
              <span>{t(s.lang, d.labelKey)}</span>
            </button>
          );
        })}
      </div>
      <div className="dochint">{t(s.lang, 'ui.doc_hint')}</div>
    </div>
  );
}

/* ---------- the two spellings of a name, editable by hand when speech gets it wrong ---------- */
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

/* ---------- document illustration with the asked part highlighted ---------- */
export function FieldVisual({ variant }: { variant: 'cert' | 'aadhaar' }) {
  if (variant === 'aadhaar') {
    return (
      <div className="visual aadhaar" aria-hidden="true">
        <div className="vbar" />
        <div className="vrow">
          <div className="photo"><svg viewBox="0 0 40 40"><circle cx="20" cy="15" r="7" fill="#b9c0de" /><path d="M6 38a14 12 0 0 1 28 0z" fill="#b9c0de" /></svg></div>
          <div className="vlines">
            <div className="hl"><i /></div>
            <div className="ln" style={{ width: '60%' }} />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="visual cert" aria-hidden="true">
      <div className="seal" />
      <div className="ln" style={{ width: '70%' }} />
      <div className="hl"><b /><i /></div>
      <div className="ln" style={{ width: '88%' }} />
      <div className="ln" style={{ width: '64%' }} />
      <div className="ln" style={{ width: '78%' }} />
    </div>
  );
}

/* ---------- the "search" style field box with empty slots or the captured value ---------- */
export function FieldBox({ lang, field, view, boxes }: { lang: Lang; field: SkillField; view: ValueView | null; boxes: number }) {
  const label = t(lang, field.labelKey);
  const en = lang !== 'en' ? t('en', field.labelKey) : '';
  let chips: string[] | null = null;
  let sep = false;
  if (view) {
    if (field.type === 'regno') { chips = view.parts; sep = true; }
    else if (field.type === 'date') chips = view.display.split(' ');
    else if (field.type === 'amount' || field.type === 'text') chips = view.parts;
    else chips = null;
  }
  return (
    <div className="fieldbox">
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

/* ---------- keypad sheet: the example and any letter keys come from the field (lib/keypad.ts) ---------- */
export function Keypad({ onDone, lang, field }: { onDone: (digits: string) => void; lang: Lang; field?: SkillField | null }) {
  const [v, setV] = useState('');
  const example = keypadExample(lang, field);
  const keys = keypadKeys(example);
  return (
    <div className="sheetpanel">
      <div className="kdisplay">{v || <span style={{ opacity: .35 }}>{example}</span>}</div>
      <div className="keypad">
        {keys.map((k, i) => k ? (
          <button key={k} className={`key ${/^[A-Z]$/.test(k) ? 'alt' : ''}`} onClick={() => setV((x) => (k === '⌫' ? x.slice(0, -1) : x + k))}>
            {k}
          </button>
        ) : <span key={`gap-${i}`} aria-hidden="true" />)}
      </div>
      <button className="pill" disabled={!v} onClick={() => { onDone(v); setV(''); }}>
        <CheckIcon size={22} /> {t(lang, 'ui.send')}
      </button>
    </div>
  );
}
