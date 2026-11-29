import type { Lang } from '../types';
import { normalizeDigits } from '../parsers';

/**
 * Guards for the two kinds of free text a model may write (design D7, §6). Anything that fails is dropped, and the app
 * says its prepared text instead: the model's words are a nicety, never needed for the conversation to work.
 *
 * - An answer to a question may only reword prepared texts. It must cite them by key, every key must have been supplied in
 *   that request, and it must be short, in the session's script, with no web address and no number the cited texts lack.
 * - An acknowledgement ("Got it.") must be a few words in the session's script, with no digit and no word the person said
 *   or the value read back (so it can never carry a name or a value).
 */

export const ANSWER_MAX_WORDS = 45;
export const ANSWER_MAX_CHARS = 360;
export const ANSWER_MAX_SOURCES = 6;
export const ACK_MAX_WORDS = 6;
export const ACK_MAX_CHARS = 40;

const SCRIPT: Record<Lang, RegExp> = {
  gu: /\p{Script=Gujarati}/u,
  hi: /\p{Script=Devanagari}/u,
  en: /\p{Script=Latin}/u,
};

/** True when most letters are in the session language's script. Digits and punctuation do not count. */
export function inScript(text: string, lang: Lang): boolean {
  let ours = 0;
  let all = 0;
  for (const ch of text) {
    if (!/\p{L}/u.test(ch)) continue;
    all++;
    if (SCRIPT[lang].test(ch)) ours++;
  }
  return all > 0 && ours * 2 > all;
}

/** A web address or a bare domain. */
const URL_LIKE = /https?:|www\.|\b[a-z0-9-]+\.(?:com|in|org|net|gov|nic|co|io|info)\b/i;
/** Markup and code characters: a spoken line never needs them. */
const MARKUP = /[<>{}[\]*#`|\\~^_=]/;
/** Control characters other than spacing. */
const hasControl = (s: string) => Array.from(s).some((ch) => {
  const c = ch.charCodeAt(0);
  return (c < 32 && ch !== '\n' && ch !== '\r' && ch !== '\t') || c === 127;
});

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const numbersIn = (s: string) => normalizeDigits(s).match(/\d+/g) ?? [];
const clean = (v: unknown): string => (typeof v === 'string' ? v.normalize('NFC').replace(/\s+/g, ' ').trim() : '');

/**
 * The answer and its sources, or null when any guard fails. `supplied` is every prepared text given to the model in this
 * request, by key (lib/adapters/sources.ts).
 */
export function guardAnswer(answer: unknown, sources: unknown, supplied: Record<string, string>, lang: Lang): { text: string; sources: string[] } | null {
  if (typeof answer === 'string' && hasControl(answer)) return null;
  const text = clean(answer);
  if (!text || text.length > ANSWER_MAX_CHARS || words(text).length > ANSWER_MAX_WORDS) return null;
  if (!Array.isArray(sources) || sources.length === 0 || sources.length > ANSWER_MAX_SOURCES) return null;
  // Every cited key must be one this request supplied: a made-up or foreign key drops the whole answer.
  if (!sources.every((k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(supplied, k))) return null;
  const keys = Array.from(new Set(sources as string[]));
  if (URL_LIKE.test(text) || MARKUP.test(text) || !inScript(text, lang)) return null;
  // A number may appear only if a cited text has it: no invented fee, date, count or time.
  const known = new Set(keys.flatMap((k) => numbersIn(supplied[k])));
  if (numbersIn(text).some((n) => !known.has(n))) return null;
  return { text, sources: keys };
}

/** Words the person said or the value read back: an acknowledgement must not repeat any of them. */
function heardWords(heard: string[]): Set<string> {
  const out = new Set<string>();
  for (const h of heard) for (const w of h.toLowerCase().normalize('NFC').split(/[^\p{L}\p{M}\p{N}]+/u)) if (w.length >= 3) out.add(w);
  return out;
}

/** The acknowledgement, or '' when any guard fails. */
export function guardAck(ack: unknown, lang: Lang, heard: string[] = []): string {
  const text = clean(ack);
  if (!text || text.length > ACK_MAX_CHARS || words(text).length > ACK_MAX_WORDS) return '';
  if (/\p{Nd}/u.test(text) || text.includes('?') || URL_LIKE.test(text) || MARKUP.test(text) || (typeof ack === 'string' && hasControl(ack)) || !inScript(text, lang)) return '';
  const said = heardWords(heard);
  if (text.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).some((w) => w.length >= 3 && said.has(w))) return '';
  return text;
}
