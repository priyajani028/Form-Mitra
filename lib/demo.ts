/**
 * Demo mode: ready-made stories for showing the citizen's side live. A story is what the citizen says, line by line, in
 * their language. On /start?demo=<id> a bar shows the next line; Next sends it through the same path as the typing box
 * (components/start/useTurnLoop.ts handleText), so the real engine, screens and checks run. Nothing here changes state.
 *
 * In demo mode Mitra does not open the microphone by herself, and the offline rules label every line (no model call), so
 * a story goes the same way each time. tests/app/demo.test.ts runs every story through the engine to the token.
 * All values are dummy: no Aadhaar or mobile numbers.
 */
import type { Lang } from './types';

export interface DemoStory {
  id: string;
  lang: Lang;
  /** The form the story fills (skills/<form>.json). */
  form: string;
  /** What the story shows, on the landing page's picker (i18n). */
  blurbKey: string;
  /** What the citizen says, in order. The last line is the yes at the review, which sends the form to the counter. */
  lines: readonly string[];
}

export const DEMO_STORIES: readonly DemoStory[] = [
  {
    id: 'birth',
    lang: 'gu',
    form: 'birth-cert-name-correction',
    blurbKey: 'landing.demo_birth',
    lines: [
      'મારે જન્મ દાખલામાં નામ સુધારવું છે',
      'હા', 'હા', 'હા', 'ના',
      'હા',
      'B 2019 04821', 'હા',
      'રુદ્ર મહેન્દ્રભાઈ પટેલ', 'હા',
      '15 ઓગસ્ટ 2019', 'હા',
      'હા',
    ],
  },
  {
    id: 'income',
    lang: 'hi',
    form: 'income-certificate',
    blurbKey: 'landing.demo_income',
    lines: [
      'मुझे आय प्रमाण पत्र चाहिए',
      'हाँ', 'हाँ',
      'बिजली का बिल नहीं है', 'राशन कार्ड है', 'हाँ',
      'मीना रमेशभाई शाह', 'हाँ',
      'एक लाख बीस हज़ार', 'हाँ',
      'छात्रवृत्ति के लिए', 'हाँ',
      'हाँ',
    ],
  },
  {
    id: 'tax',
    lang: 'en',
    form: 'property-tax-payment',
    blurbKey: 'landing.demo_tax',
    lines: [
      'I want to pay my property tax',
      'yes', 'yes', 'yes',
      '0614 0712 3456', 'yes',
      'why do you need this?',
      'Ramesh Shah', 'yes',
      'Navrangpura', 'yes',
      '2025-26', 'yes',
      'yes',
    ],
  },
];

/** The address that opens a story on /start: its language, and its id. */
export const demoHref = (d: DemoStory): string => `/start?lang=${d.lang}&demo=${d.id}`;

/** The story a /start address asks for (`?demo=<id>`), or null: only a known id counts. */
export function demoFromSearch(search: string): DemoStory | null {
  const id = new URLSearchParams(search).get('demo');
  return DEMO_STORIES.find((d) => d.id === id) ?? null;
}
