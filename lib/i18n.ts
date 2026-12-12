import gu from '../i18n/gu.json';
import hi from '../i18n/hi.json';
import en from '../i18n/en.json';
import type { Lang } from './types';

type Dict = Record<string, unknown>;
const dict: Record<Lang, Dict> = {
  gu: gu as unknown as Dict,
  hi: hi as unknown as Dict,
  en: en as unknown as Dict,
};

export const LANGS: { code: Lang; label: string; bcp: string }[] = [
  { code: 'gu', label: 'ગુ', bcp: 'gu-IN' },
  { code: 'hi', label: 'हि', bcp: 'hi-IN' },
  { code: 'en', label: 'En', bcp: 'en-IN' },
];

export function t(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const raw = dict[lang][key] ?? dict.en[key] ?? key;
  if (typeof raw !== 'string') return key;
  return raw.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars?.[k] ?? ''));
}

/** A list text (a JSON array of lines) in the language, falling back to English; [] if the key is not a list. */
export function tl(lang: Lang, key: string): string[] {
  const raw = Array.isArray(dict[lang][key]) ? dict[lang][key] : dict.en[key];
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
}

export function monthNames(lang: Lang): string[] {
  const m = dict[lang]['months'];
  return Array.isArray(m) ? (m as string[]) : [];
}

/** The words for 0 to 9 ("શૂન્ય", "एक", "two"), so a token number is said digit by digit in the person's language. */
export function digitWords(lang: Lang): string[] {
  const d = dict[lang]['token.digits'];
  return Array.isArray(d) && d.length === 10 ? (d as string[]) : [];
}
