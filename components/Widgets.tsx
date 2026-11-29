'use client';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Lang, Session, Skill, SkillDoc, SkillField } from '@/lib/types';
import { LANGS, t } from '@/lib/i18n';
import type { ValueView } from '@/lib/engine';
import { GENERIC_PICTURE, NO_ZOOM, cleanBox, getPicture, pictureOf, whereZoom, type Box, type Picture } from '@/lib/pictures';
import { CheckIcon, DocIcon, SearchIcon, XIcon } from './Icons';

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

/* ---------- a paper's picture: a photo or a drawing from public/docs, always stamped SAMPLE ---------- */
/** Draws the picture at its own shape. Children are placed in percent of the picture. */
function DocPicture({ pic, style, children }: { pic: Picture; style?: CSSProperties; children?: ReactNode }) {
  const [broken, setBroken] = useState(false);
  const p = broken ? getPicture(GENERIC_PICTURE) : pic;
  const diag = Math.hypot(p.width, p.height);
  const len = diag * 0.55;
  const fs = len / 4.6;
  const turn = `rotate(${(-Math.atan2(p.height, p.width) * 180) / Math.PI} ${p.width / 2} ${p.height / 2})`;
  return (
    <div className="docpic" style={{ aspectRatio: `${p.width} / ${p.height}`, '--r': p.width / p.height, ...style } as CSSProperties}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small same-origin files; the box needs the plain image at its own shape */}
      <img src={p.src} alt="" draggable={false} onError={() => setBroken(true)} />
      <svg className="docpic-wm" viewBox={`0 0 ${p.width} ${p.height}`} aria-hidden="true">
        <g transform={turn}>
          <rect x={(p.width - len) / 2 - fs * 0.3} y={p.height / 2 - fs * 0.62} width={len + fs * 0.6} height={fs * 1.24} rx={fs * 0.14} strokeWidth={fs * 0.06} />
          <text x={p.width / 2} y={p.height / 2} fontSize={fs} textLength={len} lengthAdjust="spacingAndGlyphs" dominantBaseline="central" textAnchor="middle">SAMPLE</text>
        </g>
      </svg>
      {children}
    </div>
  );
}

/* ---------- this step's picture: the paper to look at, with the asked part highlighted ---------- */
export function FieldVisual({ lang, field, documents }: { lang: Lang; field: SkillField; documents: SkillDoc[] }) {
  const where = field.where;
  if (!where) {
    return (
      <div className="where none">
        <SearchIcon size={20} />
        <span>{t(lang, 'where.none')}</span>
      </div>
    );
  }
  const doc = documents.find((d) => d.id === where.doc);
  const docName = doc ? t(lang, doc.labelKey) : '';
  const fieldName = t(lang, field.labelKey);
  const pic = pictureOf(documents, where.doc);
  const box = cleanBox(where.box);
  return (
    <div className="where">
      <div className="where-cap" aria-hidden="true">
        <span><DocIcon size={16} /> {docName}</span>
        <b>{t(lang, 'where.sample')}</b>
      </div>
      <WherePicture
        key={`${field.id}|${pic.id}|${box.join(',')}`}
        pic={pic}
        box={box}
        label={docName ? t(lang, 'where.alt', { field: fieldName, doc: docName }) : t(lang, 'where.alt_any', { field: fieldName })}
      />
    </div>
  );
}

/** Shows the whole paper, then zooms gently towards the box. */
function WherePicture({ pic, box, label }: { pic: Picture; box: Box; label: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<[number, number] | null>(null);
  const [zoomed, setZoomed] = useState(false);
  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => setSize([el.clientWidth, el.clientHeight]);
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (ro) ro.observe(el);
    else window.addEventListener('resize', measure);
    const timer = window.setTimeout(() => setZoomed(true), 700);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      window.clearTimeout(timer);
    };
  }, []);
  const z = zoomed && size ? whereZoom(box, pic.width / pic.height, size[0], size[1]) : NO_ZOOM;
  const [x, y, w, h] = box;
  const style = {
    transformOrigin: `${x + w / 2}% ${y + h / 2}%`,
    transform: `translate(${z.shiftX}%, ${z.shiftY}%) scale(${z.scale})`,
    '--z': z.scale,
  } as CSSProperties;
  return (
    <div className="where-frame" ref={frame} role="img" aria-label={label}>
      <DocPicture key={pic.id} pic={pic} style={style}>
        <span className="where-box" style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }} />
      </DocPicture>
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

/* ---------- keypad sheet ---------- */
export function Keypad({ onDone, lang }: { onDone: (digits: string) => void; lang: Lang }) {
  const [v, setV] = useState('');
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'B', '0', '⌫'];
  return (
    <div className="sheetpanel">
      <div className="kdisplay">{v || <span style={{ opacity: .35 }}>B/2019/04821</span>}</div>
      <div className="keypad">
        {keys.map((k) => (
          <button key={k} className={`key ${k === 'B' ? 'alt' : ''}`} onClick={() => setV((x) => (k === '⌫' ? x.slice(0, -1) : x + k))}>
            {k}
          </button>
        ))}
      </div>
      <button className="pill" disabled={!v} onClick={() => { onDone(v); setV(''); }}>
        <CheckIcon size={22} /> {t(lang, 'ui.send')}
      </button>
    </div>
  );
}
