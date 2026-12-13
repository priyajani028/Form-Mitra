import en from '@/i18n/desk.en.json';
import gu from '@/i18n/desk.gu.json';
import hi from '@/i18n/desk.hi.json';
import { t } from '@/lib/i18n';
import type { Lang } from '@/lib/types';

/**
 * The desk's own texts, in i18n/desk.<lang>.json. This is the only file that imports them, and only components/desk, the
 * desk (app/[desk]) and the demo desk (app/desk-demo) import this file, so the applicant's pages never carry them
 * (scripts/check-chunks.mjs checks the build). Shared texts (form titles, field labels, paper names) still come from
 * lib/i18n: a key the desk files do not have falls through to `t`.
 */
const DESK: Record<Lang, Record<string, string>> = { en, gu, hi };

export function deskText(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const raw = DESK[lang][key] ?? DESK.en[key];
  if (raw === undefined) return t(lang, key, vars);
  return raw.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars?.[k] ?? ''));
}
