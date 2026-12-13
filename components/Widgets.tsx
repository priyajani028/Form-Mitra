'use client';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Lang, Session, Skill, SkillDoc, SkillField } from '@/lib/types';
import { LANGS, t } from '@/lib/i18n';
import type { ValueView } from '@/lib/engine';
import { GENERIC_PICTURE, NO_ZOOM, cleanBox, getPicture, pictureOf, whereZoom, type Box, type Picture } from '@/lib/pictures';
import { fieldSource, inline, kindLabel, mustHave, mustTag, paperStates } from '@/lib/papers';
import { paperKind } from '@/lib/skills';
import { CheckIcon, DocIcon, SearchIcon, XIcon } from './Icons';
import { reducedMotion } from './Motion';
import './paper-swap.css';
import './paper-need.css';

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

/* ---------- paper tiles: each paper's own picture, or what is brought in its place ---------- */
/**
 * A tap on a tile marks the paper missing (or back); the "?" in its corner, a separate button, opens the paper's panel.
 * A paper covered by something brought in its place (Session.alts, said or tapped in the panel) shows that paper instead:
 * its picture and name, "instead of {paper}" under it, and the tick, so the list reads what the person will bring. A tap on
 * it is "I don't have this after all" (toggleDoc): the paper goes back to missing, showing itself with its cross. Its "?"
 * opens the form's own paper, where the one brought instead is marked as chosen.
 */
export function DocCards({ skill, s, onToggle, onInfo }: { skill: Skill; s: Session; onToggle: (id: string) => void; onInfo?: (id: string) => void }) {
  const states = paperStates(skill, s);
  return (
    <div className="card">
      <div className="docs" style={{ gridTemplateColumns: `repeat(${Math.min(skill.documents.length, 3)}, 1fr)` }}>
        {skill.documents.map((d, i) => {
          const focus = s.docMode === 'each' && s.docIdx === i;
          const state = s.docs[d.id];
          const name = t(s.lang, d.labelKey);
          const alt = states[i]?.status === 'alt' ? paperKind(states[i].alt) : null;
          const pic = alt ? getPicture(alt.picture) : pictureOf(skill.documents, d.id);
          return (
            <div key={d.id} className="docslot">
              <button type="button" className={`doc ${focus ? 'focus' : ''}${alt ? ' swapped' : ''}`} data-paper={d.id} onClick={() => onToggle(d.id)} aria-pressed={state === true}>
                <div className="docbox">
                  <DocPicture key={pic.id} pic={pic} />
                  {state === true && <span className="badge ok"><CheckIcon size={14} /></span>}
                  {state === false && <span className="badge no"><XIcon size={14} /></span>}
                </div>
                <span>{alt ? kindLabel(s.lang, alt.id) : name}</span>
                {alt && <small className="doc-instead">{t(s.lang, 'ui.doc_instead', { doc: inline(s.lang, name) })}</small>}
                {/* A paper the form cannot be done without (its questions read from it), while it is not there. */}
                {state !== true && mustHave(skill, d) && <small className="doc-must">{mustTag(s.lang, d)}</small>}
              </button>
              {onInfo && (
                <button type="button" className="docinfo" data-paper-info={d.id} aria-label={t(s.lang, 'ui.paper_info', { doc: inline(s.lang, name) })} onClick={() => onInfo(d.id)}>
                  <span className="docinfo-mark" aria-hidden="true">?</span>
                </button>
              )}
            </div>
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
export function DocPicture({ pic, style, children }: { pic: Picture; style?: CSSProperties; children?: ReactNode }) {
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
/**
 * Where to look for the value asked: the paper's sample picture with the spot marked. When the person brings another paper
 * in its place (Session.alts), that paper's picture and its own spot (`where.alts`), with "instead of {paper}" under its
 * name. When they lack an optional paper and bring nothing for it, no picture: the value is said without it.
 */
export function FieldVisual({ lang, field, skill, s }: { lang: Lang; field: SkillField; skill: Skill | null; s: Pick<Session, 'docs' | 'alts'> }) {
  const where = field.where;
  const src = fieldSource(skill, s, field);
  if (!where || !src) {
    return (
      <div className="where none">
        <SearchIcon size={20} />
        <span>{t(lang, where ? 'where.no_paper' : 'where.none')}</span>
      </div>
    );
  }
  const doc = skill?.documents.find((d) => d.id === src.doc);
  const ownName = doc ? t(lang, doc.labelKey) : '';
  const docName = src.kind ? kindLabel(lang, src.kind) : ownName;
  const fieldName = t(lang, field.labelKey);
  const pic = getPicture(src.picture);
  const box = cleanBox(src.box);
  return (
    <div className="where">
      <div className="where-cap" aria-hidden="true">
        <span>
          <DocIcon size={16} /> {docName}
          {src.kind && ownName ? <small className="where-instead"> ({t(lang, 'ui.doc_instead', { doc: inline(lang, ownName) })})</small> : null}
        </span>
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
