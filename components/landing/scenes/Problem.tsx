'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { t } from '../../../lib/i18n';
import type { Lang } from '../../../lib/types';
import { ART, place } from '../art';
import Caption from '../Caption';
import CountUp from '../CountUp';
import { ArtImg, Frame } from '../Frame';
import { InkSlot } from '../ink/kit';
import ProblemInk from '../ink/ProblemInk';

/** The figures worth counting up: thousands with commas, and percentages. Other numbers in a sentence stay plain. */
const FIGURE = /(\d{1,3}(?:,\d{3})+|\d+%)/;

function Figures({ text, lang }: { text: string; lang: Lang }) {
  return (
    <>
      {text.split(FIGURE).map((part, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        const pct = part.endsWith('%');
        return <CountUp key={i} to={Number(part.replace(/[,%]/g, ''))} suffix={pct ? '%' : ''} lang={lang} />;
      })}
    </>
  );
}

/**
 * The three facts as steps. Still mode shows every one at full strength; in the moving story the timeline sets
 * data-active on one at a time. Ownership of data-active: React renders it from `active` (the first fact, or with
 * reduced motion the one in the middle of the screen); in the moving story story.ts writes it directly on every scroll
 * update and is its only writer there (`active` stays 0, as `io` is off whenever the moving story can run). On a wide screen with reduced motion (still mode, but room to spare) the step nearest
 * the middle of the screen is the active one, so the list still reads one fact at a time.
 */
function Steps({ lang, facts }: { lang: Lang; facts: [string, string][] }) {
  const list = useRef<HTMLOListElement>(null);
  const [active, setActive] = useState(0);
  const [io, setIo] = useState(false);

  useEffect(() => {
    const ol = list.current;
    if (!ol || typeof IntersectionObserver === 'undefined' || !window.matchMedia) return;
    const wide = window.matchMedia('(min-width: 900px)');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    let obs: IntersectionObserver | null = null;
    const apply = () => {
      obs?.disconnect();
      obs = null;
      const on = wide.matches && calm.matches;
      setIo(on);
      if (!on) { setActive(0); return; }
      const items = Array.from(ol.children);
      const inBand = new Set<number>();
      obs = new IntersectionObserver((es) => {
        for (const e of es) {
          const i = items.indexOf(e.target);
          if (e.isIntersecting) inBand.add(i); else inBand.delete(i);
        }
        if (inBand.size) setActive(Math.min(...inBand));
      }, { rootMargin: '-45% 0px -45% 0px' });
      items.forEach((li) => obs!.observe(li));
    };
    apply();
    wide.addEventListener?.('change', apply);
    calm.addEventListener?.('change', apply);
    return () => { obs?.disconnect(); wide.removeEventListener?.('change', apply); calm.removeEventListener?.('change', apply); };
  }, []);

  return (
    <ol className="lp-steps" ref={list} data-io={io ? 'true' : undefined}>
      {facts.map(([k, note], i) => (
        <li key={k} data-active={i === active ? 'true' : 'false'}>
          <strong><Figures text={t(lang, k)} lang={lang} /></strong><span>{t(lang, note)}</span>
        </li>
      ))}
    </ol>
  );
}

/** 2 · Problem: the crowded hall (an etching, ink/ProblemInk.tsx), dimmed except for her (the spotlight), and three facts. */
export default function Problem({ lang }: { lang: Lang }) {
  const facts: [string, string][] = [
    ['landing.fact_visitors', 'landing.fact_visitors_note'],
    ['landing.fact_digital', 'landing.fact_digital_note'],
    ['landing.fact_form', 'landing.fact_form_note'],
  ];
  return (
    <>
      <div className="lp-copy">
        <h2 id="problem-title">{t(lang, 'landing.problem_title')}</h2>
        <p className="lp-lead">{t(lang, 'landing.problem_lead')}</p>
        <Steps lang={lang} facts={facts} />
      </div>
      <Frame
        bg="bg-queue-empty" sizes="(min-width: 900px) 58vw, 170vw" className="lp-art"
        backdrop={<InkSlot className="lp-bg" fallback={<ArtImg name="bg-queue-empty" sizes="(min-width: 900px) 58vw, 170vw" className="lp-bg" />}><ProblemInk /></InkSlot>}
        label={t(lang, 'landing.art_alt_queue')}
        layers={
          <>
            <div className="lp-spot on" data-layer="spot" />
            <ArtImg name={ART['queue-citizen'].src} sizes="(min-width: 900px) 58vw, 170vw" className="lp-layer" style={place(ART['queue-citizen'].box)} layer="queue" />
            {/* moving story only: she turns to leave, her walking pose standing where she stands in the queue */}
            <div className="lp-layer lp-walk" data-layer="walk" style={place(ART['queue-walk'].box)}>
              <ArtImg name={ART['queue-walk'].src} sizes="12vw" />
            </div>
          </>
        }
      >
        <Caption text={t(lang, 'landing.problem_her')} target="citizen" />
      </Frame>
    </>
  );
}
