import data from './voices.json';
import type { Lang } from './types';

/**
 * The voices a person may choose, and the speed settings, in one place. Shared by the browser and the server.
 *
 * Every id in voices.json was checked against Sarvam's docs (links in its "sources"). A speaker works only with
 * its own model, so the server sends the model and speaker from this list and never a string from the browser.
 * `npm run doctor -- --voices` asks Sarvam to speak with each one.
 */
export type TtsModel = 'bulbul:v4-flash' | 'bulbul:v3';
export type VoiceStyle = 'conversational' | 'customer' | 'companion' | 'standard';

export interface VoiceOption {
  /** The vendor's speaker id. */
  id: string;
  model: TtsModel;
  /** The speaker's name, shown as is in every language. */
  label: string;
  gender: 'female' | 'male';
  style: VoiceStyle;
  /** Languages the docs recommend this voice for. Any voice can speak all three. */
  best: Lang[];
}

export const VOICES: VoiceOption[] = (data.voices as unknown as (VoiceOption & { why: string })[]).map(({ id, model, label, gender, style, best }) => ({
  id, model, label, gender, style, best,
}));

/** The listed voice with this id, or null. Exact match only. */
export function findVoice(id: unknown): VoiceOption | null {
  if (typeof id !== 'string' || !id) return null;
  return VOICES.find((v) => v.id === id) ?? null;
}

/**
 * The server voice for each language when the person picked none in the voice sheet (audit Tier 1 #8): a woman's voice the
 * vendor recommends for that language. SARVAM_TTS_SPEAKER and SARVAM_TTS_SPEAKER_GU / _HI / _EN override it (lib/env.ts).
 */
export const DEFAULT_VOICES: Record<Lang, string> = data.defaults as Record<Lang, string>;

/** Voices recommended for this language first, in list order, then the rest. */
export function voicesFor(lang: Lang): VoiceOption[] {
  return [...VOICES.filter((v) => v.best.includes(lang)), ...VOICES.filter((v) => !v.best.includes(lang))];
}

/* ---------------------------------- speed ---------------------------------- */

/** What the person chose in the voice settings. "Slowly" in the conversation slows one reply further. */
export type Pace = 'normal' | 'slower';
export const PACES: readonly Pace[] = ['normal', 'slower'];
export const isPace = (v: unknown): v is Pace => v === 'normal' || v === 'slower';

/**
 * Sarvam's `pace` (allowed 0.5 to 2.0). The docs start conversational agents at 1.0 and suggest 0.8 to 0.9
 * for accessibility and instructions. The voice is made at this speed, so it is never time-stretched.
 */
const SARVAM_PACE: Record<Pace, { base: number; slow: number }> = {
  normal: { base: 1.0, slow: 0.8 },
  slower: { base: 0.85, slow: 0.7 },
};
export const ttsPace = (pace: Pace, slow: boolean): number => SARVAM_PACE[pace][slow ? 'slow' : 'base'];

/** Browser speech synthesis speaks at its own rate (not a stretch), and its voices run fast, so normal stays a little under 1. */
const BROWSER_RATE: Record<Pace, { base: number; slow: number }> = {
  normal: { base: 0.95, slow: 0.75 },
  slower: { base: 0.85, slow: 0.7 },
};
export const browserRate = (pace: Pace, slow: boolean): number => BROWSER_RATE[pace][slow ? 'slow' : 'base'];

/** Pre-recorded clips can only be stretched, so they are slowed gently. When the server voice is on, slow replies skip clips. */
const CLIP_RATE: Record<Pace, { base: number; slow: number }> = {
  normal: { base: 1.0, slow: 0.85 },
  slower: { base: 0.9, slow: 0.8 },
};
export const clipRate = (pace: Pace, slow: boolean): number => CLIP_RATE[pace][slow ? 'slow' : 'base'];

/* ------------------------------ saved choices ------------------------------ */

/** Per-device choice: a server voice and a browser voice per language, and the speed. Not personal data. */
export interface VoicePrefs {
  server: Partial<Record<Lang, string>>;
  browser: Partial<Record<Lang, string>>;
  pace: Pace;
}

const LANGS: Lang[] = ['gu', 'hi', 'en'];
export const defaultPrefs = (): VoicePrefs => ({ server: {}, browser: {}, pace: 'normal' });

/** Keeps only what is valid: listed server voices, short browser voice names, a known speed. Anything else falls back to the default. */
export function sanitizePrefs(raw: unknown): VoicePrefs {
  const out = defaultPrefs();
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as { server?: unknown; browser?: unknown; pace?: unknown };
  const server = (r.server && typeof r.server === 'object' ? r.server : {}) as Record<string, unknown>;
  const browser = (r.browser && typeof r.browser === 'object' ? r.browser : {}) as Record<string, unknown>;
  for (const l of LANGS) {
    if (findVoice(server[l])) out.server[l] = server[l] as string;
    const b = browser[l];
    if (typeof b === 'string' && b.length > 0 && b.length <= 200) out.browser[l] = b;
  }
  if (isPace(r.pace)) out.pace = r.pace;
  return out;
}

/* ------------------------------ browser voices ----------------------------- */

/** The parts of SpeechSynthesisVoice used here, so the ranking can be tested without a browser. */
export interface BrowserVoiceLike {
  name: string;
  lang: string;
  voiceURI: string;
  localService: boolean;
}

const NATURAL = /natural|neural|online|enhanced|premium|wavenet|google/i;

/** True for voices that usually sound less robotic: neural or network voices (Edge "Online (Natural)", Chrome "Google …"). */
export const isNaturalVoice = (v: BrowserVoiceLike): boolean => NATURAL.test(v.name) || !v.localService;

/**
 * Voices for one language (`gu-IN`), best first: the exact locale before others of the same language,
 * natural or online voices before local ones. Voices of other languages are left out.
 */
export function rankBrowserVoices<T extends BrowserVoiceLike>(voices: readonly T[], bcp: string): T[] {
  const want = bcp.toLowerCase().replace('_', '-');
  const prefix = want.split('-')[0];
  const score = (v: T) => {
    const l = v.lang.toLowerCase().replace('_', '-');
    return (l === want ? 4 : 0) + (NATURAL.test(v.name) ? 2 : 0) + (v.localService ? 0 : 1);
  };
  return voices
    .filter((v) => v.lang.toLowerCase().replace('_', '-').split('-')[0] === prefix)
    .map((v, i) => ({ v, i, s: score(v) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.v);
}
