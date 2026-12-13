import type { Lang } from '@/lib/types';
import { t } from '@/lib/i18n';
import { getSkill } from '@/lib/skills';

/**
 * How the desk writes a time and a form's name, in the counter's language. Used by the list rows, the detail panel and
 * the form sheet, on the real desk and the demo.
 */

const LOCALE: Record<Lang, string> = { en: 'en-IN', gu: 'gu-IN', hi: 'hi-IN' };

/** "10:42", or "8 Dec, 10:42" when it was not today. */
export function timeText(isoTime: string | null | undefined, lang: Lang, now = new Date()): string {
  if (!isoTime) return '';
  const d = new Date(isoTime);
  const sameDay = d.toDateString() === now.toDateString();
  const time = d.toLocaleTimeString(LOCALE[lang], { hour: '2-digit', minute: '2-digit' });
  return sameDay ? time : `${d.toLocaleDateString(LOCALE[lang], { day: 'numeric', month: 'short' })}, ${time}`;
}

/** A form's name for the counter, or its id when this build does not know the form. */
export function skillTitle(lang: Lang, skillId: string): string {
  const sk = getSkill(skillId);
  return sk ? t(lang, sk.titleKey) : skillId;
}
