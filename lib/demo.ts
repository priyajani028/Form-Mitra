/**
 * Demo mode: ready-made stories for showing the citizen's side live. A story is what the citizen says, line by line, in
 * each of the three languages. On /start?lang=<l>&demo=<id> a bar shows the next line; Next sends it through the same
 * path as the typing box (components/start/useTurnLoop.ts handleText), so the real engine, screens and checks run.
 * Nothing here changes state.
 *
 * In demo mode Mitra does not open the microphone by herself, and the offline rules label every line (no model call), so
 * a story goes the same way each time. tests/app/demo.test.ts runs every story, in every language, to the token.
 * All values are dummy: no Aadhaar or mobile numbers.
 */
import type { Lang } from './types';
import { langFromSearch } from './i18n';

export interface DemoStory {
  id: string;
  /** The form the story fills (skills/<form>.json). */
  form: string;
  /** What the story shows, on the landing page's picker (i18n); its title is `<blurbKey>_title`. */
  blurbKey: string;
  /** What the citizen says, in order, per language. The last line is the yes at the review, which sends the form. */
  lines: Record<Lang, readonly string[]>;
}

export const DEMO_STORIES: readonly DemoStory[] = [
  {
    id: 'birth',
    form: 'birth-cert-name-correction',
    blurbKey: 'landing.demo_birth',
    lines: {
      gu: [
        'મારે જન્મ દાખલામાં નામ સુધારવું છે',
        'હા', 'હા', 'હા', 'ના',
        'હા',
        'B 2019 04821', 'હા',
        'રુદ્ર મહેન્દ્રભાઈ પટેલ', 'હા',
        '15 ઓગસ્ટ 2019', 'હા',
        'હા',
      ],
      hi: [
        'मुझे जन्म प्रमाण पत्र में नाम सुधारना है',
        'हाँ', 'हाँ', 'हाँ', 'नहीं',
        'हाँ',
        'B 2019 04821', 'हाँ',
        'रुद्र महेंद्रभाई पटेल', 'हाँ',
        '15 अगस्त 2019', 'हाँ',
        'हाँ',
      ],
      en: [
        'I want to correct the name on my birth certificate',
        'yes', 'yes', 'yes', 'no',
        'yes',
        'B 2019 04821', 'yes',
        'Rudra Mahendrabhai Patel', 'yes',
        '15 August 2019', 'yes',
        'yes',
      ],
    },
  },
  {
    id: 'income',
    form: 'income-certificate',
    blurbKey: 'landing.demo_income',
    lines: {
      gu: [
        'મારે આવકનો દાખલો જોઈએ છે',
        'હા', 'હા',
        'લાઇટ બિલ નથી', 'રેશન કાર્ડ છે', 'હા',
        'મીના રમેશભાઈ શાહ', 'હા',
        'એક લાખ વીસ હજાર', 'હા',
        'શિષ્યવૃત્તિ માટે', 'હા',
        'હા',
      ],
      hi: [
        'मुझे आय प्रमाण पत्र चाहिए',
        'हाँ', 'हाँ',
        'बिजली का बिल नहीं है', 'राशन कार्ड है', 'हाँ',
        'मीना रमेशभाई शाह', 'हाँ',
        'एक लाख बीस हज़ार', 'हाँ',
        'छात्रवृत्ति के लिए', 'हाँ',
        'हाँ',
      ],
      en: [
        'I need an income certificate',
        'yes', 'yes',
        "I don't have the light bill", 'I have a ration card', 'yes',
        'Meena Rameshbhai Shah', 'yes',
        'one lakh twenty thousand', 'yes',
        'for a scholarship', 'yes',
        'yes',
      ],
    },
  },
  {
    id: 'tax',
    form: 'property-tax-payment',
    blurbKey: 'landing.demo_tax',
    lines: {
      gu: [
        'મારે મિલકત વેરો ભરવો છે',
        'હા', 'હા', 'હા',
        '0614 0712 3456', 'હા',
        'આ શા માટે જોઈએ?',
        'રમેશ શાહ', 'હા',
        'નવરંગપુરા', 'હા',
        '2025-26', 'હા',
        'હા',
      ],
      hi: [
        'मुझे प्रॉपर्टी टैक्स भरना है',
        'हाँ', 'हाँ', 'हाँ',
        '0614 0712 3456', 'हाँ',
        'यह क्यों चाहिए?',
        'रमेश शाह', 'हाँ',
        'नवरंगपुरा', 'हाँ',
        '2025-26', 'हाँ',
        'हाँ',
      ],
      en: [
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
  },
];

/** One story in one language: what /start plays. */
export interface DemoRun {
  story: DemoStory;
  lang: Lang;
  lines: readonly string[];
}

/** The address that opens a story on /start, in one language. */
export const demoHref = (d: DemoStory, lang: Lang): string => `/start?lang=${lang}&demo=${d.id}`;

/** The story a /start address asks for (`?demo=<id>`, in `?lang=`, Gujarati if none), or null: only a known id counts. */
export function demoFromSearch(search: string): DemoRun | null {
  const story = DEMO_STORIES.find((d) => d.id === new URLSearchParams(search).get('demo'));
  if (!story) return null;
  const lang = langFromSearch(search) ?? 'gu';
  return { story, lang, lines: story.lines[lang] };
}
