'use client';
/**
 * The welcome screen of /start: Mitra says hello in Gujarati, Hindi and English in turn, above every form by category.
 * On a laptop the first screenful is Mitra and the mic only, with a hint that points to the forms below it (globals.css,
 * "Welcome on a tablet or laptop"); the hint fades once the forms are in view.
 */
import { useEffect, useState } from 'react';
import type { Lang } from '@/lib/types';
import { LANGS, t } from '@/lib/i18n';
import Mitra from '@/components/Mitra';
import { reducedMotion, Scene } from '@/components/Motion';
import Catalogue from '@/components/Catalogue';
import { ChevronDownIcon } from '@/components/Icons';

/** The id of the form list, for the hint that scrolls to it. */
const FORMS_ID = 'forms';
/** The greeting changes language this often. */
const HELLO_EVERY_MS = 2200;
/** The forms count as in view once their top is 15% of the screen above its bottom edge. */
const FORMS_IN_VIEW_MARGIN = '0px 0px -15% 0px';

/** Counts up while the welcome screen shows, to rotate the greeting's language. */
export function useHelloRotation(started: boolean): number {
  const [helloIdx, setHelloIdx] = useState(0);
  useEffect(() => {
    if (started) return;
    const id = window.setInterval(() => setHelloIdx((x) => x + 1), HELLO_EVERY_MS);
    return () => window.clearInterval(id);
  }, [started]);
  return helloIdx;
}

/** The greeting's language: the screen's own first, then the next ones in turn. */
export const helloLangFor = (lang: Lang, helloIdx: number): Lang => LANGS[(LANGS.findIndex((l) => l.code === lang) + helloIdx) % LANGS.length].code;

/** Whether the forms are in view (the hint below the mic then fades), and a scroll to them. */
export function useFormsHint(started: boolean): { formsInView: boolean; toForms: () => void } {
  const [formsInView, setFormsInView] = useState(false);
  useEffect(() => {
    const el = started ? null : document.getElementById(FORMS_ID);
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setFormsInView(e.isIntersecting), { rootMargin: FORMS_IN_VIEW_MARGIN });
    io.observe(el);
    return () => io.disconnect();
  }, [started]);
  const toForms = () => document.getElementById(FORMS_ID)?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
  return { formsInView, toForms };
}

export function Welcome({ lang, helloLang, formsInView, onToForms, onChoose }: {
  lang: Lang; helloLang: Lang; formsInView: boolean; onToForms: () => void; onChoose: (id: string) => void;
}) {
  return (
    <div className="main">
      <div className="welcome">
        <div className="halo">
          <Mitra mood="hello" />
          <div className="hello"><Scene kind="text" k={helloLang}><span lang={helloLang}>{t(helloLang, 'hello')}</span></Scene></div>
        </div>
        <div className="sub">{t(lang, 'ui.welcome_sub')}</div>
        {/* laptop only: the first screenful is Mitra and the mic; this points to the forms below it */}
        <button type="button" className={`scrollhint${formsInView ? ' gone' : ''}`} onClick={onToForms}>
          <span>{t(lang, 'ui.forms_below')}</span>
          <ChevronDownIcon size={26} />
        </button>
        <Catalogue id={FORMS_ID} lang={lang} onChoose={onChoose} />
        <div className="askhint">{t(lang, 'ui.ask_anything_welcome')}</div>
      </div>
    </div>
  );
}
