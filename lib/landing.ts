/**
 * The landing page's data and pure helpers, shared by components/landing and the tests: the language pick (pickLang;
 * parseLang and langFromSearch are also used by /start), the top bar's section links, the scene and story-step lists,
 * the moving story's media query and scroll maths (FULL_MQ, activeStepAt, stepScrollY), the sample data the mock
 * screens show, and the services strip.
 */
import type { Lang } from './types';

/** localStorage key for the language chosen on the landing page. */
export const LANG_KEY = 'formmitra.lang';

/** The language code if it is one of the app's three, else null. */
export function parseLang(v: string | null | undefined): Lang | null {
  return v === 'gu' || v === 'hi' || v === 'en' ? v : null;
}

/** The language named by a query string's `lang` parameter, or null. */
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

/** The link that opens the app (/start) in a language. */
export function startHref(lang: Lang): string {
  return `/start?lang=${lang}`;
}

/** The top bar's section links, in order: the story (#inhand), the proof (#proof) and the services strip (#services). */
export const NAV_SECTIONS = ['how', 'proof', 'services'] as const;
export type NavSection = (typeof NAV_SECTIONS)[number];
export const NAV_TARGET: Record<NavSection, string> = { how: 'inhand', proof: 'proof', services: 'services' };
export const NAV_KEY: Record<NavSection, string> = { how: 'landing.nav_how', proof: 'landing.nav_privacy', services: 'landing.nav_services' };

/**
 * Every landing.* text, in page order. Those marked [n] are lists of n lines; the rest are single strings. The page
 * does not read this list: it exists for the tests, which check that every language has each text.
 */
export const LANDING_KEYS: readonly string[] = [
  'landing.nav_start', 'landing.nav_staff', 'landing.nav_lang', 'landing.nav_how', 'landing.nav_privacy', 'landing.nav_services', 'landing.nav_sections',
  'landing.hero_title', 'landing.hero_lead', 'landing.hero_points' /* [3] */, 'landing.hero_tablet_greet', 'landing.hero_heard', 'landing.hero_reply', 'landing.hero_card_heard', 'landing.hero_card_ready',
  'landing.problem_title', 'landing.problem_lead', 'landing.problem_her',
  'landing.fact_visitors', 'landing.fact_visitors_note', 'landing.fact_digital', 'landing.fact_digital_note', 'landing.fact_form', 'landing.fact_form_note',
  'landing.solution_title', 'landing.solution_lead', 'landing.solution_points' /* [3] */,
  'landing.inhand_title', 'landing.inhand_lead',
  'landing.how_need_title', 'landing.how_need_text', 'landing.how_need_card',
  'landing.how_check_title', 'landing.how_check_text',
  'landing.how_papers_title', 'landing.how_papers_text',
  'landing.how_question_title', 'landing.how_question_text',
  'landing.how_spell_title', 'landing.how_spell_text', 'landing.how_spell_card',
  'landing.how_token_title', 'landing.how_token_text', 'landing.how_token_card',
  'landing.tablet_back', 'landing.tablet_next', 'landing.try_it',
  'landing.counter_title', 'landing.counter_lead', 'landing.counter_points' /* [4] */,
  'landing.desk_title', 'landing.desk_waiting', 'landing.desk_have', 'landing.desk_bringing', 'landing.desk_missing', 'landing.desk_done', 'landing.desk_print', 'landing.desk_search',
  'landing.assisted_title', 'landing.assisted_lead', 'landing.assisted_video', 'landing.assisted_play', 'landing.assisted_pause', 'landing.assisted_caption',
  'landing.assisted_clip_alt', 'landing.assisted_clip_link', 'landing.assisted_insight_title', 'landing.assisted_insight' /* [2] */, 'landing.assisted_fit',
  'landing.assisted_credit', 'landing.assisted_reference',
  'landing.proof_title', 'landing.proof_citizen_title', 'landing.proof_citizen' /* [3] */, 'landing.proof_centre_title', 'landing.proof_centre' /* [4] */,
  'landing.proof_privacy_title', 'landing.proof_privacy' /* [3] */, 'landing.services_strip', 'landing.screens_label',
  'landing.footer_title', 'landing.footer_video', 'landing.footer_deck', 'landing.footer_code', 'landing.footer_dummy',
  'landing.flipbook', 'landing.flipbook_soon',
  'landing.art_alt_hero', 'landing.art_alt_queue', 'landing.art_alt_booth', 'landing.art_alt_counter', 'landing.art_alt_footer',
];

/** The landing page's scenes, top to bottom; each is a <section id> on the page. 'assisted' (the railway clip: help from
 * someone who works the system) comes after the pinned story stage, before the proof. */
export const SCENES = ['hero', 'problem', 'solution', 'inhand', 'counter', 'assisted', 'proof', 'footer'] as const;
export type SceneId = (typeof SCENES)[number];

/** The app screens the in-hand scene steps through: README "The solution", from the request to the token. */
export const STORY_STEPS = ['need', 'check', 'papers', 'question', 'spell', 'token'] as const;
export type StoryStep = (typeof STORY_STEPS)[number];

/** The step one forward (1) or back (-1); stops at the ends. */
export function nextStep(s: StoryStep, dir: 1 | -1): StoryStep {
  const i = STORY_STEPS.indexOf(s) + dir;
  return STORY_STEPS[Math.min(STORY_STEPS.length - 1, Math.max(0, i))];
}

/** The moving story (pinned, scrubbed scenes) runs only where this matches; elsewhere the page is the still story. */
export const FULL_MQ = '(min-width: 900px) and (prefers-reduced-motion: no-preference)';

/**
 * The step at a position (0 to 1) across the in-hand scene: six equal parts; out of range is clamped. Only the tests
 * use it; the moving story uses activeStepAt.
 */
export function stepAt(progress: number): StoryStep {
  const i = Math.floor(progress * STORY_STEPS.length);
  return STORY_STEPS[Math.min(STORY_STEPS.length - 1, Math.max(0, i))];
}

/** The index of the active part (0 to count - 1) at a position (0 to 1) split into `count` equal parts; clamped, so the
 * very end (1) is the last part and nothing outside 0..1 is ever "no part". */
export function activeStepAt(progress: number, count: number): number {
  const i = Math.floor(progress * count);
  return Math.min(count - 1, Math.max(0, Number.isFinite(i) ? i : 0));
}

/**
 * The scroll position of the middle of step i on the story stage, whose pin runs from `start` to `end` (the live
 * trigger's, so a resize never leaves it stale). The first `zoom` share of the pin is the story before the steps;
 * the steps share the rest equally: start + (end - start) * (zoom + (1 - zoom) * (i + 0.5) / count).
 */
export function stepScrollY(start: number, end: number, zoom: number, i: number, count: number): number {
  return start + (end - start) * (zoom + ((1 - zoom) * (i + 0.5)) / count);
}

/** The steps that end in a result card, and its icon (the card's text is landing.how_<step>_card). */
export const STEP_CARD: Partial<Record<StoryStep, 'heard' | 'check' | 'token'>> = { need: 'heard', spell: 'check', token: 'token' };

/** Sample data for the mock screens (made up, no real person). */
export const SAMPLE_TOKEN = '4821';
export const SAMPLE_NAME = { latin: 'Rudra Mahendrabhai Patel', spelled: 'R-U-D-R-A', gu: 'રુદ્ર મહેન્દ્રભાઈ પટેલ' };

/** The services strip, as README.md states the scope: title keys of the services working end to end, then the planned ones. */
export const SERVICES_WORKING: readonly string[] = ['service.title', 'service.income'];
export const SERVICES_PLANNED: readonly string[] = [
  'service.birth_copy', 'service.add_name', 'svc.death_copy.title', 'svc.non_availability.title',
  'service.property_transfer', 'svc.tax_payment.title', 'svc.water.title', 'svc.shop.title',
  'svc.marriage.title', 'svc.welfare.title',
];
