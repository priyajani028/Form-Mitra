'use client';

import { useEffect, useRef, useState } from 'react';
import { LANG_KEY, NAV_SECTIONS, NAV_TARGET, SCENES, STORY_STEPS, pickLang, type NavSection, type SceneId, type StoryStep } from '@/lib/landing';
import type { Lang } from '@/lib/types';
import TopBar from './TopBar';
import Assisted from './scenes/Assisted';
import Counter from './scenes/Counter';
import Footer from './scenes/Footer';
import Hero from './scenes/Hero';
import InHand from './scenes/InHand';
import Problem from './scenes/Problem';
import Proof from './scenes/Proof';
import Solution from './scenes/Solution';
import { startStory, type Story } from './story';

/**
 * The landing page (/): the top bar, then the scenes in SCENES order, with problem, solution, how it works and the
 * counter held on one story stage. The server markup is the still story (every scene at its final frame), so it reads
 * with no JavaScript, on phones and with reduced motion. On wide screens with motion allowed, the moving story
 * (story.ts) pins and scrubs the same markup with the scroll.
 *
 * Entry point: the default export, Landing. Its effects pick the language, start the moving story, and keep the top
 * bar's look, current section link and progress line in step with the scroll.
 */

/** The scenes the story stage holds, in order (components/landing/story.ts plays them as one pinned stage): the
 * counter is its last beat, so the token flies from the tablet in her hands to the clerk with no scroll in between. */
const STAGE: readonly SceneId[] = ['problem', 'solution', 'inhand', 'counter'];

type ViewProps = { lang: Lang; step: StoryStep; onStep: (s: StoryStep) => void };
const VIEW: Record<SceneId, (p: ViewProps) => JSX.Element> = {
  hero: Hero, problem: Problem, solution: Solution, inhand: InHand, counter: Counter, assisted: Assisted, proof: Proof, footer: Footer,
};

/**
 * The landing page. After mount the language is the saved choice, else the browser's, else English. `initialLang` is
 * the first render's language: the app passes none (English), and the tests pass one to render another language.
 */
export default function Landing({ initialLang = 'en' }: { initialLang?: Lang }) {
  const [lang, setLang] = useState<Lang>(initialLang);
  const [solid, setSolid] = useState(false);
  const [current, setCurrent] = useState<NavSection | null>(null);
  // The scroll sets the step in the moving story; taps set it in both stories.
  const [step, setStep] = useState<StoryStep>('need');
  const main = useRef<HTMLElement>(null);
  const story = useRef<Story | null>(null);

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(LANG_KEY);
    } catch {
      // Storage is blocked: use the browser's language.
    }
    setLang(pickLang(saved, navigator.languages ?? [navigator.language]));
  }, []);

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  // Start the moving story after mount. If GSAP cannot load, the page stays still.
  useEffect(() => {
    const root = main.current;
    if (!root) return;
    const off = new AbortController();
    startStory(root, { onStep: setStep, signal: off.signal }).then((s) => {
      if (off.signal.aborted) s.stop();
      else story.current = s;
    }, () => { /* The page stays still. */ });
    return () => {
      off.abort();
      story.current?.stop();
      story.current = null;
    };
  }, []);

  // A new language changes the text's length, so re-measure the pins once the DOM and its fonts are ready.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    let live = true;
    const fonts = document.fonts?.ready ?? Promise.resolve();
    requestAnimationFrame(() => { fonts.then(() => { if (live) story.current?.refresh(); }, () => {}); });
    return () => { live = false; };
  }, [lang]);

  // A tap on the tablet. In the moving story it scrolls to that step and the scroll then sets it, so the two never
  // disagree.
  const tap = (s: StoryStep) => {
    if (!story.current?.toStep(s)) setStep(s);
  };

  // The bar turns frosted once the hero has scrolled away under it.
  useEffect(() => {
    const hero = document.getElementById('hero');
    if (!hero || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setSolid(!e.isIntersecting), { rootMargin: '-72px 0px 0px 0px' });
    io.observe(hero);
    return () => io.disconnect();
  }, []);

  // The current section link is the one whose section crosses a line a third of the way down the screen. "Services"
  // holds from the services strip to the end of the proof (the screens row after it), so a jump to either link
  // highlights that link. In the moving story "How it works" sits on the pinned stage, which crosses the line for the
  // whole story, so it is current only while the stage shows the six steps (story.ts sets data-beat).
  useEffect(() => {
    const page = main.current;
    const stage = page?.querySelector<HTMLElement>('.lp-stage');
    const el = (n: NavSection) => document.getElementById(NAV_TARGET[n]);
    const [how, proof, services] = NAV_SECTIONS.map(el);
    if (!page) return;
    let raf = 0;
    const pick = () => {
      raf = 0;
      const line = window.innerHeight / 3;
      const across = (top: Element | null, bottom: Element | null = top) =>
        !!top && !!bottom && top.getBoundingClientRect().top <= line && bottom.getBoundingClientRect().bottom > line;
      const full = page.dataset.mode === 'full';
      const on: Record<NavSection, boolean> = {
        how: full ? stage?.dataset.beat === 'steps' : across(how),
        proof: across(proof),
        services: across(services, proof),
      };
      setCurrent(on.services ? 'services' : on.proof ? 'proof' : on.how ? 'how' : null);
    };
    const later = () => { if (!raf) raf = requestAnimationFrame(pick); };
    pick();
    window.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later, { passive: true });
    const mo = typeof MutationObserver === 'undefined' ? null : new MutationObserver(later);
    mo?.observe(page, { attributes: true, attributeFilter: ['data-mode'] });
    if (stage) mo?.observe(stage, { attributes: true, attributeFilter: ['data-beat'] });
    return () => {
      window.removeEventListener('scroll', later);
      window.removeEventListener('resize', later);
      mo?.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  // The thin line under the bar fills with the scroll: a transform only, at most once a frame, from a passive listener.
  useEffect(() => {
    const bar = document.querySelector<HTMLElement>('.lp-progress');
    if (!bar) return;
    let raf = 0;
    const paint = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.transform = `scaleX(${max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0})`;
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(paint); };
    paint();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const scene = (id: SceneId) => {
    const View = VIEW[id];
    return (
      <section key={id} id={id} className={`lp-scene lp-${id}`} aria-labelledby={`${id}-title`}>
        <View lang={lang} step={step} onStep={tap} />
      </section>
    );
  };

  // The top bar's "How it works". In the moving story the steps sit inside the pinned stage, so it scrolls to the
  // first step.
  const nav = (n: NavSection) => n === 'how' && !!story.current?.toStep(STORY_STEPS[0]);

  const choose = (l: Lang) => {
    setLang(l);
    try {
      localStorage.setItem(LANG_KEY, l);
    } catch {
      // The choice is not remembered, but the page still switches.
    }
  };

  return (
    <>
      <TopBar lang={lang} onLang={choose} solid={solid} current={current} onNav={nav} />
      <main ref={main} className="lp" data-mode="still">
        {SCENES.filter((id) => !STAGE.includes(id) || id === STAGE[0]).map((id) =>
          id === STAGE[0] ? (
            // The story stage holds problem, solution, how it works and the counter. The moving story pins it and
            // plays them as one.
            <div key="stage" className="lp-stage">{STAGE.map(scene)}</div>
          ) : scene(id))}
      </main>
    </>
  );
}
