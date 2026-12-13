/**
 * Every sentence Mitra says or shows, in Gujarati, Hindi and English (i18n/*.json), and the language list.
 * t() fills one sentence's {placeholders}; tl() reads a list of lines; monthNames() and digitWords() serve the date and token
 * readers; isLang, parseLang and langFromSearch check a language code. Shared by the browser and the server.
 */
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

/** The locale of each language, for the browser's and the vendor's speech services and the desk's dates and times. */
export const LOCALE: Record<Lang, string> = { gu: 'gu-IN', hi: 'hi-IN', en: 'en-IN' };

/** True for a language the app speaks: the check every route makes on a `lang` it is sent. */
export const isLang = (v: unknown): v is Lang => v === 'gu' || v === 'hi' || v === 'en';

/** The language code if it is one of the app's three, else null. */
export function parseLang(v: string | null | undefined): Lang | null {
  return isLang(v) ? v : null;
}

/** The language named by a query string's `lang` parameter, or null. */
export function langFromSearch(search: string): Lang | null {
  return parseLang(new URLSearchParams(search).get('lang'));
}

export const LANGS: { code: Lang; label: string; bcp: string }[] = [
  { code: 'gu', label: 'ગુ', bcp: LOCALE.gu },
  { code: 'hi', label: 'हि', bcp: LOCALE.hi },
  { code: 'en', label: 'En', bcp: LOCALE.en },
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
