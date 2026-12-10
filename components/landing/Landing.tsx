'use client';

import { useEffect, useState } from 'react';
import { LANG_KEY, SCENES, pickLang, type SceneId, type StoryStep } from '../../lib/landing';
import type { Lang } from '../../lib/types';
import TopBar from './TopBar';
import Counter from './scenes/Counter';
import Footer from './scenes/Footer';
import Hero from './scenes/Hero';
import InHand from './scenes/InHand';
import Problem from './scenes/Problem';
import Proof from './scenes/Proof';
import Solution from './scenes/Solution';

type ViewProps = { lang: Lang; step: StoryStep; onStep: (s: StoryStep) => void };
const VIEW: Record<SceneId, (p: ViewProps) => JSX.Element> = {
  hero: Hero, problem: Problem, solution: Solution, inhand: InHand, counter: Counter, proof: Proof, footer: Footer,
};

/**
 * The landing page. The server markup is the still story (every scene at its final frame), so it reads with no
 * JavaScript, on phones and with reduced motion. The language is the saved choice, else the browser's, else English.
 */
export default function Landing({ initialLang = 'en' }: { initialLang?: Lang }) {
  const [lang, setLang] = useState<Lang>(initialLang);
  const [solid, setSolid] = useState(false);
  const [step, setStep] = useState<StoryStep>('need'); // still mode: the visitor taps; Task 7 drives it from scroll

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem(LANG_KEY); } catch { /* storage blocked: use the browser's language */ }
    setLang(pickLang(saved, navigator.languages ?? [navigator.language]));
  }, []);

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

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
      <main className="lp" data-mode="still">
        {SCENES.map((id) => {
          const View = VIEW[id];
          return (
            <section key={id} id={id} className={`lp-scene lp-${id}`} aria-labelledby={`${id}-title`}>
              <View lang={lang} step={step} onStep={setStep} />
            </section>
          );
        })}
      </main>
    </>
  );
}
