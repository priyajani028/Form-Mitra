'use client';
/**
 * The field step's picture: the paper to look at, with the asked part marked.
 *
 * Where to look for the value asked: the paper's sample picture with the spot marked. When the person brings another paper
 * in its place (Session.alts), that paper's picture and its own spot (`where.alts`), with "instead of {paper}" under its
 * name. When they lack an optional paper and bring nothing for it, no picture: the value is said without it.
 */
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Lang, Session, Skill, SkillField, WhereBox } from '@/lib/types';
import { t } from '@/lib/i18n';
import { NO_ZOOM, cleanBox, getPicture, whereZoom, type Picture } from '@/lib/pictures';
import { fieldSource, inline, kindLabel } from '@/lib/papers';
import { DocIcon, SearchIcon } from './Icons';
import { DocPicture } from './DocPicture';
import './FieldVisual.css';

/** How long the whole paper shows before the picture zooms towards the asked part. */
const ZOOM_AFTER_MS = 700;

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
function WherePicture({ pic, box, label }: { pic: Picture; box: WhereBox; label: string }) {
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
    const timer = window.setTimeout(() => setZoomed(true), ZOOM_AFTER_MS);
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
