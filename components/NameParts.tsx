'use client';
import { useEffect, useRef } from 'react';
import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import { reducedMotion } from './Motion';
import './NameParts.css';

/**
 * "Which part is wrong?": each word of the name as a large button, in Gujarati and English letters.
 * A tap only reports which word; the engine decides what happens next.
 */
export default function NameParts({ lang, words, chosen, onPick }: { lang: Lang; words: { local: string; latin: string }[]; chosen: number | null; onPick: (i: number) => void }) {
  const group = useRef<HTMLDivElement>(null);
  // "Say or tap": the words are scrolled into view when they appear, or they would sit below the picture and the name.
  useEffect(() => {
    group.current?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }, []);
  return (
    <div className="nameparts" role="group" aria-label={t(lang, 'fix.which')} ref={group}>
      {words.map((w, i) => (
        <button key={i} type="button" className={`namepart ${chosen === i ? 'on' : ''}`} aria-pressed={chosen === i} onClick={() => onPick(i)}>
          <b lang="gu">{w.local}</b>
          <small lang="en">{w.latin}</small>
        </button>
      ))}
    </div>
  );
}
