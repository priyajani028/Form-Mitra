'use client';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { Interp, Lang, Out, Session, Skill } from '@/lib/types';
import { t } from '@/lib/i18n';
import { pickAlt, skillOf } from '@/lib/engine';
import { kbKey } from '@/lib/kb';
import { CHECKIN_FAQ } from '@/lib/faq';
import { altsOf, inline, kindLabel, mustHave, mustTag, ownKind } from '@/lib/papers';
import { paperKind } from '@/lib/skills';
import { getPicture, pictureOf } from '@/lib/pictures';
import { CheckIcon, ChevronDownIcon, XIcon } from './Icons';
import { reducedMotion } from './Motion';
import { DocPicture } from './Widgets';
import './paper-swap.css';
import './paper-need.css';

/**
 * "What is this paper?": one of the form's papers at a time, with its picture, what it is, why this form needs it, where to
 * get it and, only when the form lists any, what can be brought instead (tap one to say "I have this one"). Opened by the
 * "?" on a paper tile, or by a turn about that paper (Out.paper). It never blocks the conversation: the mic, yes / no and
 * listening go on while it is open (the dock sits above its backdrop), taps go through the backdrop to the screen beneath,
 * and the panel closes with its ×, Escape, or the next turn that is not about this paper. The panel only reads the session;
 * a pick goes through the engine (pickAlt) like a spoken turn.
 */

/**
 * Which paper's panel is open. `alts`: bring the alternatives into view. `seq` changes on every turn that opens it.
 * `tapped`: the person opened it with a tap (the "?" on a tile), so focus moves into it.
 */
export interface PaperOpen {
  id: string;
  alts: boolean;
  seq: number;
  tapped?: boolean;
}

let seqN = 0;
export const openPaper = (id: string, alts = false, tapped = false): PaperOpen => ({ id, alts, seq: ++seqN, ...(tapped ? { tapped } : {}) });

/** Whether this element takes typed text (the typing box): focus is never taken from it. */
export const isTyping = (el: Pick<Element, 'tagName'> | null | undefined): boolean =>
  !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable === true);

/**
 * Whether the panel takes focus as it opens or changes: on its first opening and when the person tapped to open it, never
 * while they are typing. A turn that only switches the panel to another paper, or offers its alternatives, leaves focus
 * where it is.
 */
export const takesFocus = (first: boolean, open: Pick<PaperOpen, 'tapped'>, typing: boolean): boolean => !typing && (first || !!open.tapped);

/** The first line of a check-in turn (lib/checkin.ts). */
const CHECKIN_KEYS = new Set(CHECKIN_FAQ.map((id) => `faq.${id}`));

/**
 * The panel after a turn: the paper the turn was about (Out.paper), or the one already open while the engine still waits on
 * its alternatives ("repeat" says the offer again without naming the paper), or while the turn was only a check-in ("thank
 * you", "can you hear me?": nothing changed, about no paper), or none. Its alternatives are brought into view when the engine
 * offers or says them (Out.alts), or when the question asked for them (a model's answer to it is said under one key, so the
 * reply alone does not show it). `before`: the session before the turn.
 */
export function paperAfterTurn(cur: PaperOpen | null, out: Out, askedAlts = false, before?: Session): PaperOpen | null {
  const sk = skillOf(out.session);
  const d = out.paper ? sk?.documents.find((x) => x.id === out.paper) : undefined;
  if (d) return openPaper(d.id, altsOf(d).length > 0 && (askedAlts || out.alts === d.id));
  if (cur && out.session.altAsk?.doc === cur.id) return cur;
  if (cur && before && CHECKIN_KEYS.has(out.say[0]?.key ?? '') && JSON.stringify(out.session) === JSON.stringify(before)) return cur;
  return null;
}

/** Text keys of "what can be brought instead" (kb.<paper>.alt, or a form's own such as kb.aadhaar.alt_income). */
const isAltKey = (k: string): boolean => /^kb\.[^.]+\.alt(?:_|$)/.test(k);

/**
 * Whether a turn asked what can be brought instead ("I don't have the bill, what else?"): the kind of paper named, or the
 * texts the model's answer rewords. A model's answer is said under one key, so the reply alone does not show it.
 */
export function asksAlts(i: Pick<Interp, 'alt' | 'sources' | 'extra'>): boolean {
  return !!i.alt || !!i.sources?.some(isAltKey) || !!i.extra?.sources?.some(isAltKey);
}

export default function PaperPanel({
  s, skill, open, onPick, onClose,
}: { s: Session; skill: Skill; open: PaperOpen; onPick: (docId: string, kind: string) => void; onClose: () => void }) {
  const lang: Lang = s.lang;
  const d = skill.documents.find((x) => x.id === open.id);
  const box = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const altsBox = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // On a phone the sheet runs to the bottom of the screen and the dock (mic, yes / no, typing box) sits on it: the sheet's
  // own content ends above the dock, measured here.
  const [below, setBelow] = useState(0);
  // Whether the alternatives are in view: while they are not, a pill at the foot of the panel points to them.
  const [altsSeen, setAltsSeen] = useState(true);

  // When the panel closes, focus goes back to the paper's tile (or what had it before), only if it was in the panel: never
  // away from the typing box or a button the person has just used.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const id = open.id;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const now = document.activeElement;
      if (now && now !== document.body && !now.closest('.pp')) return;
      const live = (el: Element | null): el is HTMLElement => el instanceof HTMLElement && el.isConnected && !el.closest('.scene-ghost, .pp');
      const tile = document.querySelector(`.scene-live [data-paper-info="${CSS.escape(id)}"]`);
      const back = [tile, opener, document.querySelector('.dock .mic, .dock .pill')].find(live);
      back?.focus({ preventScroll: true });
    };
    // Mounted once per opening: a switch to another paper keeps the first opener.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new paper, or a turn that offered this paper's alternatives: start at the top or show the alternatives; focus moves into
  // the panel only as takesFocus says. On the next frame: when the panel has just opened, the room left above the dock (below)
  // is measured after this runs, and scrolling before it would leave the alternatives behind the dock on a phone.
  // The opening the panel mounted with (kept through React's checks that run effects twice in development).
  const mounted = useRef(open);
  useEffect(() => {
    if (takesFocus(open === mounted.current, { tapped: open.tapped }, isTyping(document.activeElement))) box.current?.focus({ preventScroll: true });
    const f = requestAnimationFrame(() => {
      if (open.alts && altsBox.current) altsBox.current.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
      else if (body.current) body.current.scrollTop = 0;
    });
    return () => cancelAnimationFrame(f);
  }, [open]);

  const hasAlts = altsOf(d ?? null).length > 0;
  useEffect(() => {
    const el = altsBox.current;
    if (!el || !body.current || typeof IntersectionObserver === 'undefined') return setAltsSeen(true);
    const io = new IntersectionObserver(([e]) => setAltsSeen(e.isIntersecting), { root: body.current, threshold: 0, rootMargin: '0px 0px -60px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [open.id, hasAlts]);
  const toAlts = () => altsBox.current?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });

  useLayoutEffect(() => {
    const measure = () => {
      const tops = ['.app > .dock', '.app > .sheetpanel']
        .map((q) => document.querySelector<HTMLElement>(q))
        .filter((el): el is HTMLElement => !!el)
        .map((el) => el.getBoundingClientRect().top);
      setBelow(tops.length ? Math.max(0, Math.round(window.innerHeight - Math.min(...tops))) : 0);
    };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ['.app > .dock', '.app > .main', '.app > .talk'].forEach((q) => {
      const el = document.querySelector(q);
      if (el) ro?.observe(el);
    });
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  if (!d) return null;
  const name = t(lang, d.labelKey);
  const own = paperKind(ownKind(d)) ? kindLabel(lang, ownKind(d)) : '';
  const kinds = altsOf(d).filter((k) => !!paperKind(k));
  // What the person brings in this paper's place, if anything: marked on its tile, and said under the title so it is seen
  // at once (the panel opened from a tile that shows it, with the "?").
  const chosen = s.docs[d.id] === true && s.alts?.[d.id] && kinds.includes(s.alts[d.id]) ? s.alts[d.id] : undefined;
  // Tiles are tappable only where the engine takes a pick (it says something); elsewhere they only show what is listed.
  const canPick = kinds.length > 0 && pickAlt(s, d.id, kinds[0]).say.length > 0;
  const sections: [string, string][] = [
    ['ui.paper_what', kbKey(d, 'what')],
    ['ui.paper_why', kbKey(d, 'why')],
    ['ui.paper_where', kbKey(d, 'where')],
  ];
  const style = { '--pp-below': `${below}px` } as CSSProperties;

  return (
    <>
      <div className="pp-back" aria-hidden="true" />
      <section ref={box} className="pp" role="dialog" aria-labelledby="pp-title" tabIndex={-1} style={style}>
        <header className="pp-head">
          <div className="pp-title">
            <h2 id="pp-title">{name}</h2>
            {own && own !== name && <span>{own}</span>}
            {chosen && <span className="pp-bringing"><CheckIcon size={14} /> {t(lang, 'ui.paper_bringing', { alt: kindLabel(lang, chosen) })}</span>}
            {!chosen && mustHave(skill, d) && <span className="pp-must">{mustTag(lang, d)}</span>}
          </div>
          <button type="button" className="pp-x" onClick={onClose} aria-label={t(lang, 'ui.close')}><XIcon size={22} /></button>
        </header>
        <div className="pp-body" ref={body}>
          <div className="pp-pic">
            <DocPicture key={d.id} pic={pictureOf(skill.documents, d.id)} />
          </div>
          {sections.map(([head, key]) => (
            <section key={head} className="pp-sec">
              <h3>{t(lang, head)}</h3>
              <p>{t(lang, key)}</p>
            </section>
          ))}
          {kinds.length > 0 && (
            <section ref={altsBox} className={`pp-sec pp-alts${open.alts ? ' offered' : ''}`}>
              <h3>{t(lang, 'ui.paper_alts')}</h3>
              <p className="pp-hint">{t(lang, canPick ? 'ui.paper_alts_tap' : 'ui.paper_alts_note')}</p>
              <div className="pp-altgrid">
                {kinds.map((k) => {
                  const label = kindLabel(lang, k);
                  const on = chosen === k;
                  const inner = (
                    <>
                      <span className="docbox"><DocPicture pic={getPicture(paperKind(k)?.picture ?? k)} /></span>
                      <span className="pp-altname">{label}</span>
                      {on && <span className="pp-chosen"><CheckIcon size={14} /> {t(lang, 'ui.paper_chosen')}</span>}
                    </>
                  );
                  return canPick ? (
                    <button key={k} type="button" className={`pp-alt${on ? ' on' : ''}`} aria-pressed={on} aria-label={t(lang, 'ui.paper_alt_pick', { alt: inline(lang, label) })} onClick={() => onPick(d.id, k)}>
                      {inner}
                    </button>
                  ) : (
                    <div key={k} className={`pp-alt still${on ? ' on' : ''}`}>{inner}</div>
                  );
                })}
              </div>
            </section>
          )}
          {kinds.length > 0 && !altsSeen && (
            <button type="button" className="pp-more" onClick={toAlts}>
              {t(lang, 'ui.paper_alts_more')} <ChevronDownIcon size={20} />
            </button>
          )}
        </div>
      </section>
    </>
  );
}
