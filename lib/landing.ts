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

/** Every landing.* text, in page order. Those marked [n] are lists of n lines; the rest are single strings. */
export const LANDING_KEYS: readonly string[] = [
  'landing.nav_start', 'landing.nav_staff', 'landing.nav_lang',
  'landing.hero_title', 'landing.hero_lead', 'landing.hero_points' /* [3] */, 'landing.hero_tablet_greet',
  'landing.problem_title', 'landing.problem_lead', 'landing.problem_her',
  'landing.fact_visitors', 'landing.fact_visitors_note', 'landing.fact_digital', 'landing.fact_digital_note', 'landing.fact_form', 'landing.fact_form_note',
  'landing.solution_title', 'landing.solution_lead', 'landing.solution_points' /* [3] */,
  'landing.inhand_title', 'landing.step_need', 'landing.step_papers', 'landing.step_spell', 'landing.step_token',
  'landing.caption_need', 'landing.caption_papers', 'landing.caption_spell', 'landing.caption_token',
  'landing.tablet_back', 'landing.tablet_next', 'landing.try_it',
  'landing.counter_title', 'landing.counter_lead', 'landing.counter_points' /* [4] */,
  'landing.desk_title', 'landing.desk_waiting', 'landing.desk_have', 'landing.desk_bringing', 'landing.desk_missing', 'landing.desk_done', 'landing.desk_print',
  'landing.proof_title', 'landing.proof_citizen_title', 'landing.proof_citizen' /* [3] */, 'landing.proof_centre_title', 'landing.proof_centre' /* [4] */,
  'landing.proof_privacy_title', 'landing.proof_privacy' /* [3] */, 'landing.services_strip',
  'landing.footer_title', 'landing.footer_video', 'landing.footer_deck', 'landing.footer_code', 'landing.footer_dummy',
  'landing.flipbook', 'landing.flipbook_soon',
  'landing.art_alt_hero', 'landing.art_alt_queue', 'landing.art_alt_booth', 'landing.art_alt_counter', 'landing.art_alt_footer',
];
