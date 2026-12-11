'use client';

import { useEffect, useRef, useState } from 'react';
import { LANG_KEY, SCENES, pickLang, type SceneId, type StoryStep } from '../../lib/landing';
import type { Lang } from '../../lib/types';
import { usePopIn } from './Doodles';
import TopBar from './TopBar';
import Counter from './scenes/Counter';
import Footer from './scenes/Footer';
import Hero from './scenes/Hero';
import InHand from './scenes/InHand';
import Problem from './scenes/Problem';
import Proof from './scenes/Proof';
import Solution from './scenes/Solution';
import { startStory, type Story } from './story';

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
  const [step, setStep] = useState<StoryStep>('need'); // the scroll drives it in the moving story; taps in both
  const main = useRef<HTMLElement>(null);
  const story = useRef<Story | null>(null);

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(LANG_KEY); } catch { /* storage blocked: use the browser's language */ }
    setLang(pickLang(saved, navigator.languages ?? [navigator.language]));
  }, []);

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  usePopIn(main); // each scene's doodles pop in as it arrives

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

  const choose = (l: Lang) => {
    setLang(l);
    try { localStorage.setItem(LANG_KEY, l); } catch { /* not remembered; still switched */ }
  };

  return (
    <>
      <TopBar lang={lang} onLang={choose} solid={solid} />
      <main ref={main} className="lp" data-mode="still">
        {SCENES.map((id) => {
          const View = VIEW[id];
          return (
            <section key={id} id={id} className={`lp-scene lp-${id}`} aria-labelledby={`${id}-title`}>
              <View lang={lang} step={step} onStep={tap} />
            </section>
          );
        })}
      </main>
    </>
  );
}
