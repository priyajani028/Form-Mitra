import type { Lang, SkillField } from './types';
import { t } from './i18n';

/** The example shown on the keypad for a field: the text `field.<id>.example` in i18n/, or '' when the pack has none. */
export function keypadExample(lang: Lang, field: SkillField | null | undefined): string {
  if (!field) return '';
  const key = `field.${field.id}.example`;
  const v = t(lang, key);
  return v === key ? '' : v;
}

/**
 * The keypad's keys, three to a row: 1 to 9, then the letters the example uses, then 0 and delete. '' is an empty cell.
 * An example such as "B/2019/04821" gives one letter key, B, in the bottom-left corner; an all-digit example gives none.
 */
export function keypadKeys(example: string): string[] {
  const letters = Array.from(new Set(example.toUpperCase().match(/[A-Z]/g) ?? []));
  const corner = letters.pop() ?? '';
  while (letters.length % 3) letters.push('');
  return ['1', '2', '3', '4', '5', '6', '7', '8', '9', ...letters, corner, '0', '⌫'];
}
