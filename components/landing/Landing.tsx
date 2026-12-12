'use client';

import { useEffect, useRef, useState } from 'react';
import { LANG_KEY, NAV_SECTIONS, NAV_TARGET, SCENES, STORY_STEPS, pickLang, type NavSection, type SceneId, type StoryStep } from '../../lib/landing';
import type { Lang } from '../../lib/types';
import TopBar from './TopBar';
import Counter from './scenes/Counter';
import Footer from './scenes/Footer';
import Hero from './scenes/Hero';
import InHand from './scenes/InHand';
import Problem from './scenes/Problem';
import Proof from './scenes/Proof';
import Solution from './scenes/Solution';
import { startStory, type Story } from './story';

/** The scenes the story stage holds, in order (components/landing/story.ts plays them as one pinned stage): the
 * counter is its last beat, so the token flies from the tablet in her hands to the clerk with no scroll in between. */
const STAGE: readonly SceneId[] = ['problem', 'solution', 'inhand', 'counter'];

type ViewProps = { lang: Lang; step: StoryStep; onStep: (s: StoryStep) => void };
const VIEW: Record<SceneId, (p: ViewProps) => JSX.Element> = {
  hero: Hero, problem: Problem, solution: Solution, inhand: InHand, counter: Counter, proof: Proof, footer: Footer,
};

/**
 * The landing page. The server markup is the still story (every scene at its final frame), so it reads with no
 * JavaScript, on phones and with reduced motion. The language is the saved choice, else the browser's, else English.
 * On wide screens with motion allowed, the moving story (story.ts) pins and scrubs the same markup with the scroll.
 */
export default function Landing({ initialLang = 'en' }: { initialLang?: Lang }) {
  const [lang, setLang] = useState<Lang>(initialLang);
  const [solid, setSolid] = useState(false);
  const [current, setCurrent] = useState<NavSection | null>(null);
  const [step, setStep] = useState<StoryStep>('need'); // the scroll drives it in the moving story; taps in both
  const main = useRef<HTMLElement>(null);
  const story = useRef<Story | null>(null);

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(LANG_KEY); } catch { /* storage blocked: use the browser's language */ }
    setLang(pickLang(saved, navigator.languages ?? [navigator.language]));
  }, []);

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  // the moving story, after mount; if GSAP cannot load, the page stays still
  useEffect(() => {
    const root = main.current;
    if (!root) return;
    const off = new AbortController();
    startStory(root, { onStep: setStep, signal: off.signal }).then((s) => {
      if (off.signal.aborted) s.stop();
      else story.current = s;
    }, () => { /* stays still */ });
    return () => {
      off.abort();
      story.current?.stop();
      story.current = null;
    };
  }, []);

  // a new language changes the text's length: re-measure the pins once the DOM and its fonts are ready
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    let live = true;
    const fonts = document.fonts?.ready ?? Promise.resolve();
    requestAnimationFrame(() => { fonts.then(() => { if (live) story.current?.refresh(); }, () => {}); });
    return () => { live = false; };
  }, [lang]);

  // a tap on the tablet: in the moving story, scroll to that step (the scroll then sets it), so they never disagree
  const tap = (s: StoryStep) => {
    if (!story.current?.toStep(s)) setStep(s);
  };

  // the bar turns frosted once the hero has scrolled away under it
  useEffect(() => {
    const hero = document.getElementById('hero');
    if (!hero || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setSolid(!e.isIntersecting), { rootMargin: '-72px 0px 0px 0px' });
    io.observe(hero);
    return () => io.disconnect();
  }, []);

  // the section link of the part of the page in view (the band across the middle of the screen)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const seen = new Map<NavSection, boolean>();
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        const n = NAV_SECTIONS.find((k) => NAV_TARGET[k] === e.target.id);
        if (n) seen.set(n, e.isIntersecting);
      }
      setCurrent(NAV_SECTIONS.find((k) => seen.get(k)) ?? null);
    }, { rootMargin: '-45% 0px -50% 0px' });
    for (const n of NAV_SECTIONS) { const el = document.getElementById(NAV_TARGET[n]); if (el) io.observe(el); }
    return () => io.disconnect();
  }, []);

  // the thin line under the bar fills with the scroll: a transform only, one frame at a time, a passive listener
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

  // the top bar's "How it works": in the moving story the steps sit inside the pinned stage, so scroll to the first step
  const nav = (n: NavSection) => n === 'how' && !!story.current?.toStep(STORY_STEPS[0]);

  const choose = (l: Lang) => {
    setLang(l);
    try { localStorage.setItem(LANG_KEY, l); } catch { /* not remembered; still switched */ }
  };

  return (
    <>
      <TopBar lang={lang} onLang={choose} solid={solid} current={current} onNav={nav} />
      <main ref={main} className="lp" data-mode="still">
        {SCENES.filter((id) => !STAGE.includes(id) || id === STAGE[0]).map((id) =>
          id === STAGE[0] ? (
            // the story stage: problem, solution, how it works and the counter; the moving story pins it and plays them as one
            <div key="stage" className="lp-stage">{STAGE.map(scene)}</div>
          ) : scene(id))}
      </main>
    </>
  );
}
