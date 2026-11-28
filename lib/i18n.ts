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

export function monthNames(lang: Lang): string[] {
  const m = dict[lang]['months'];
  return Array.isArray(m) ? (m as string[]) : [];
}
