import type { FaqId, Lang, Say, Skill } from './types';
import { t } from './i18n';
import { READY_SKILLS } from './skills';

export const FAQ_IDS: FaqId[] = ['docs', 'eligibility', 'next', 'privacy', 'official', 'services', 'capability', 'unknown'];
export const isFaqId = (v: unknown): v is FaqId => typeof v === 'string' && (FAQ_IDS as string[]).includes(v);

/**
 * Questions a person may ask at any moment. The answers are prepared texts in i18n/, never written by a model:
 * a model (or the word lists below) only chooses which one fits. Anything else gets "ask the employee".
 */
const KEYWORDS: [FaqId, string[]][] = [
  // Things we cannot answer truthfully: fees, time, hours, location, status.
  ['unknown', ['fee', 'fees', 'charge', 'cost', 'price', 'how much', 'how long', 'how many days', 'timing', 'hours', 'open', 'where is', 'address of', 'office', 'status', 'track', 'ફી', 'શુલ્ક', 'ખર્ચ', 'કેટલો', 'કેટલા દિવસ', 'કેટલી વાર', 'ક્યાં', 'સમય', 'ઓફિસ', 'शुल्क', 'फीस', 'खर्च', 'कितना', 'कितने दिन', 'कब तक', 'कहाँ', 'कहां', 'समय', 'ऑफिस', 'दफ्तर', 'kitna', 'kitne din', 'kahan', 'kab', 'kyare', 'kya time']],
  ['docs', ['document', 'documents', 'papers', 'paper', 'what to bring', 'bring', 'required', 'need', 'carry', 'દસ્તાવેજ', 'કાગળ', 'સાથે લાવ', 'શું જોઈએ', 'શું લાવ', 'जरूरी कागज', 'दस्तावेज', 'कागज', 'कागज़', 'क्या लाना', 'क्या चाहिए', 'क्या लेकर', 'kaagaz', 'kagaz', 'dastavej']],
  ['eligibility', ['eligible', 'eligibility', 'who can', 'can i apply', 'qualify', 'rules', 'condition', 'પાત્ર', 'કોણ કરી શકે', 'શરત', 'નિયમ', 'पात्र', 'कौन कर सकता', 'शर्त', 'नियम', 'patra']],
  ['next', ['what happens', 'next step', 'after this', 'submit', 'submitted', 'then what', 'process', 'steps', 'આગળ શું', 'પછી શું', 'પ્રક્રિયા', 'જમા', 'आगे क्या', 'फिर क्या', 'प्रक्रिया', 'जमा', 'agla', 'aage kya']],
  ['privacy', ['privacy', 'safe', 'data', 'stored', 'store', 'save', 'saved', 'secure', 'secret', 'aadhaar number', 'ગોપનીય', 'સુરક્ષિત', 'ડેટા', 'સેવ', 'गोपनीय', 'सुरक्षित', 'डेटा', 'सेव', 'surakshit']],
  ['official', ['official', 'real form', 'genuine', 'sample', 'demo', 'fake', 'સત્તાવાર', 'અસલી', 'સેમ્પલ', 'आधिकारिक', 'असली', 'सैंपल', 'नकली']],
  ['capability', ['what can you do', 'who are you', 'what are you', 'help me with', 'what do you do', 'તમે કોણ', 'તમે શું કરી', 'તમે કોણ છો', 'आप कौन', 'आप क्या कर', 'tum kaun', 'aap kaun']],
  ['services', ['services', 'service', 'which forms', 'what forms', 'other form', 'other service', 'સેવા', 'ફોર્મ', 'સેવાઓ', 'सेवा', 'सेवाएं', 'फॉर्म', 'फार्म', 'forms']],
];

const QUESTION_MARKERS = ['?', 'how ', 'what ', 'when ', 'where ', 'which ', 'who ', 'can i', 'do i', 'is it', 'are there', 'કેવી રીતે', 'શું ', 'ક્યારે', 'ક્યાં', 'કયા', 'કોણ', 'કેટલ', 'कैसे', 'क्या ', 'कब ', 'कहाँ', 'कहां', 'कौन', 'कितन', 'kya ', 'kaise', 'kitna', 'kab ', 'shu ', 'kem '];

/** True when the sentence reads like a question rather than an answer. */
export function looksLikeQuestion(text: string): boolean {
  const low = ` ${text.toLowerCase()} `;
  return QUESTION_MARKERS.some((m) => low.includes(m.startsWith(' ') ? m : m));
}

/** Picks a prepared answer for a question, or null when the sentence is not about any. */
export function matchFaq(text: string): FaqId | null {
  const low = text.toLowerCase();
  for (const [id, words] of KEYWORDS) if (words.some((w) => low.includes(w))) return id;
  return looksLikeQuestion(text) ? 'unknown' : null;
}

export function faqSays(lang: Lang, skill: Skill | null, id: FaqId): Say[] {
  const mk = (key: string, vars?: Record<string, string>): Say => ({ key, text: t(lang, key, vars), fixed: !vars });
  const services = READY_SKILLS.map((s) => t(lang, s.titleKey)).join(', ');
  switch (id) {
    case 'docs': {
      if (!skill) return [mk('welcome.options', { list: services })];
      // The papers the form needs, then any it asks for only if the person has one ("required": false).
      const papers = (optional: boolean) => skill.documents.filter((d) => (d.required === false) === optional).map((d) => t(lang, d.labelKey)).join(', ');
      const optional = papers(true);
      return [optional ? mk('faq.docs_optional', { docs: papers(false), optional }) : mk('faq.docs', { docs: papers(false) })];
    }
    case 'eligibility':
      return skill
        ? [mk('faq.eligibility', { gates: skill.gates.map((g) => t(lang, g.askKey)).join(' ') })]
        : [mk('welcome.options', { list: services })];
    case 'services':
      return [mk('welcome.options', { list: services })];
    case 'next':
    case 'privacy':
    case 'official':
    case 'capability':
    case 'unknown':
      return [mk(`faq.${id}`)];
  }
}
