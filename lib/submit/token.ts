import type { Lang } from '../types';
import { digitWords } from '../i18n';

/**
 * The token: the four-digit number the person tells the counter staff (the store hands it out, lib/adapters/store).
 * Its shape (TOKEN_RE), and how it is shown (spacedToken) and said (spokenToken).
 */

/** Four digits, never starting with 0 (people drop a leading zero when they say a number): 1000 to 9999. */
export const TOKEN_RE = /^[1-9]\d{3}$/;
export const TOKEN_MIN = 1000;
export const TOKEN_MAX = 9999;

/** "4 8 2 1": the token as shown on screen, one digit at a time. */
export const spacedToken = (token: string): string => token.split('').join(' ');

/** The token said digit by digit in the person's language ("ચાર, આઠ, બે, એક"), so no voice reads it as "four thousand…". */
export function spokenToken(lang: Lang, token: string): string {
  const words = digitWords(lang);
  return token.split('').map((d) => words[Number(d)] ?? d).join(', ');
}
