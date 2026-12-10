import type { Lang } from './types';

/** localStorage key for the language chosen on the landing page. */
export const LANG_KEY = 'formmitra.lang';

export function parseLang(v: string | null | undefined): Lang | null {
  return v === 'gu' || v === 'hi' || v === 'en' ? v : null;
}

export function langFromSearch(search: string): Lang | null {
  return parseLang(new URLSearchParams(search).get('lang'));
}

/** Saved choice if valid, else the first browser tag that is Gujarati or Hindi, else English. */
export function pickLang(saved: string | null, browser: readonly string[]): Lang {
  const s = parseLang(saved);
  if (s) return s;
  for (const tag of browser) {
    const b = tag.toLowerCase();
    if (b.startsWith('gu')) return 'gu';
    if (b.startsWith('hi')) return 'hi';
  }
  return 'en';
}

export function startHref(lang: Lang): string {
  return `/start?lang=${lang}`;
}
