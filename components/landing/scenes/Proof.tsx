'use client';

import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { t, tl } from '@/lib/i18n';
import { SERVICES_PLANNED, SERVICES_WORKING, type StoryStep } from '@/lib/landing';
import type { Lang } from '@/lib/types';
import DeskWindow from '../DeskWindow';
import TabletScreen from '../TabletScreen';
import { useInView } from '../useInView';

/** 7 · Proof: what it changes for citizens, for civic centres, and for privacy; today's services; four screens. */

/** The screens the row shows: three from the tablet, then the counter desk. */
const SHOTS: readonly StoryStep[] = ['question', 'spell', 'token'];

/**
 * A group that rises in once it comes into view. The server markup, reduced motion, no IntersectionObserver, and a
 * group already in view or above it at load all show it at once ('still'); only a group still below the fold waits
 * ('wait') and then comes in ('in'), its items one after another (CSS, by --i).
 */
function useRise(ref: RefObject<HTMLElement>): 'still' | 'wait' | 'in' {
  const [armed, setArmed] = useState(false);
  const seen = useInView(ref, { rootMargin: '0px 0px -12% 0px' });
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    // Already in view or past it: show it at once.
    if (el.getBoundingClientRect().top < window.innerHeight * 0.88) return;
    setArmed(true);
  }, [ref]);
  if (!armed) return 'still';
  return seen ? 'in' : 'wait';
}

/**
 * Whether a row scrolls sideways (wider than its box). True in the server markup, so without JavaScript a phone's row
 * can still be reached and scrolled with the keyboard; after mount it follows the row's size.
 */
function useScrolls(ref: RefObject<HTMLElement>): boolean {
  const [scrolls, setScrolls] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setScrolls(el.scrollWidth > el.clientWidth + 1);
    check();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [ref]);
  return scrolls;
}

const order = (i: number) => ({ '--i': i }) as CSSProperties;

export default function Proof({ lang }: { lang: Lang }) {
  const cardsRef = useRef<HTMLDivElement>(null);
  const servicesRef = useRef<HTMLDivElement>(null);
  const screensRef = useRef<HTMLDivElement>(null);
  const cards = useRise(cardsRef);
  const services = useRise(servicesRef);
  const screens = useRise(screensRef);
  const scrolls = useScrolls(screensRef);
  const rise = (r: 'still' | 'wait' | 'in') => (r === 'still' ? undefined : r);
  const list: [string, string][] = [
    ['landing.proof_citizen_title', 'landing.proof_citizen'],
    ['landing.proof_centre_title', 'landing.proof_centre'],
    ['landing.proof_privacy_title', 'landing.proof_privacy'],
  ];
  return (
    <>
      <h2 id="proof-title">{t(lang, 'landing.proof_title')}</h2>
      <div ref={cardsRef} className="lp-cards lp-rise" data-rise={rise(cards)}>
        {list.map(([title, items], i) => (
          <article key={title} className="lp-card" style={order(i)}>
            <h3>{t(lang, title)}</h3>
            <ul>{tl(lang, items).map((p) => <li key={p}>{p}</li>)}</ul>
          </article>
        ))}
      </div>
      {/* The top bar's "Services" link lands here. */}
      <div ref={servicesRef} id="services" className="lp-services lp-rise" data-rise={rise(services)}>
        <p><strong>{t(lang, 'landing.services_strip', { working: SERVICES_WORKING.length, planned: SERVICES_PLANNED.length })}</strong></p>
        <ul>
          {/* The working services come first, then the planned ones. */}
          {SERVICES_WORKING.map((k, i) => <li key={k} className="on" style={order(i)}>{t(lang, k)}</li>)}
          {SERVICES_PLANNED.map((k, i) => <li key={k} style={order(SERVICES_WORKING.length + 2 + i)}>{t(lang, k)}</li>)}
        </ul>
      </div>
      {/* A row of product screens: side by side on wide screens, a sideways scroll (with snap) on phones. While it
          scrolls, the row takes focus, so a keyboard can scroll it too. */}
      <div ref={screensRef} className="lp-screens lp-rise" data-rise={rise(screens)} role="region" tabIndex={scrolls ? 0 : undefined} aria-label={t(lang, 'landing.screens_label')}>
        <ul>
          {SHOTS.map((s, i) => (
            <li key={s} className="lp-screen" style={order(i)}>
              <div className="lp-screen-box lp-screen-tab"><TabletScreen lang={lang} step={s} /></div>
              <p>{t(lang, `landing.how_${s}_title`)}</p>
            </li>
          ))}
          <li className="lp-screen" style={order(SHOTS.length)}>
            <div className="lp-screen-box"><DeskWindow lang={lang} /></div>
            <p>{t(lang, 'landing.desk_title')}</p>
          </li>
        </ul>
      </div>
    </>
  );
}
