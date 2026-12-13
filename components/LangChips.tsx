'use client';
/**
 * The language chips in the top bar: one round button per language the app speaks (ગુ, हि, En), the current one filled.
 * A tap only reports the language; the screen decides what happens next.
 */
import type { Lang } from '@/lib/types';
import { LANGS } from '@/lib/i18n';

export function LangChips({ lang, onPick }: { lang: Lang; onPick: (l: Lang) => void }) {
  return (
    <div className="chips" role="group" aria-label="Language">
      {LANGS.map((l) => (
        <button key={l.code} className={`chip ${lang === l.code ? 'on' : ''}`} onClick={() => onPick(l.code)}>
          {l.label}
        </button>
      ))}
    </div>
  );
}
