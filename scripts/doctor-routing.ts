/**
 * `npm run doctor -- --routing`: which turns the app answers in code (the fast path) and which it sends to the model, and why.
 * Offline: no API call and no key. Replays a fixed set of made-up utterances (Gujarati, Hindi, English, mixed and Hinglish)
 * at every step of a form through the app's own prepareTurn (lib/turn/route.ts), and prints the path each takes, the reason code
 * and a summary by step. Loaded by scripts/check-keys.mjs; tests/routing.test.ts pins every expected path.
 *
 * The path assumes a model is set and answers usably: "llm" means "sent to the model". With no key those turns are answered
 * by the offline rules ("local, no_model" in the app's turn log).
 */
import { newSession, step } from '../lib/engine';
import { getSkill } from '../lib/skills';
import { prepareTurn, stepCode, type TurnReason, type TurnSource } from '../lib/turn';
import type { TurnVia } from '../lib/turnlog';
import type { FieldType, Interp, Lang, Session } from '../lib/types';

const BIRTH = 'birth-cert-name-correction';
const INCOME = 'income-certificate';
const PROPERTY = 'property-name-transfer';

/** Where the utterance is said: a step, or a field of the form (asked, read back, or "which part is wrong?" for a name). */
export type Where = 'welcome' | 'confirm' | 'gate' | 'blocked' | 'docs' | 'docs_which' | 'docs_alt' | 'review' | `field:${string}` | `rb:${string}` | `which:${string}`;

export interface RoutingCase {
  at: Where;
  lang: Lang;
  said: string;
  expect: TurnVia;
  skill?: string;
  source?: TurnSource;
  /** Why this case is here (a known hard case, or one that was once routed wrongly), printed beside it. */
  note?: string;
}

const c = (at: Where, lang: Lang, said: string, expect: TurnVia, more: Partial<RoutingCase> = {}): RoutingCase => ({ at, lang, said, expect, ...more });

/** Made-up utterances: no real names or numbers. */
export const CORPUS: RoutingCase[] = [
  // Welcome: what the person needs
  c('welcome', 'gu', 'મારે જન્મના દાખલામાં નામ સુધારવું છે', 'llm'),
  c('welcome', 'hi', 'मुझे आय का प्रमाणपत्र चाहिए', 'llm'),
  c('welcome', 'en', 'birth certificate', 'llm', { note: 'three forms fit' }),
  c('welcome', 'hi', 'mujhe income certificate chahiye', 'llm', { note: 'Hinglish' }),
  c('welcome', 'en', 'what can you do?', 'llm'),
  c('welcome', 'en', 'Hindi', 'fast'),
  c('welcome', 'gu', 'ગુજરાતીમાં બોલો', 'fast'),
  c('welcome', 'en', 'call the helper', 'fast'),
  c('welcome', 'hi', 'फिर से बोलिए', 'fast', { note: 'was sent to the model' }),
  // "Is this the form you want?"
  c('confirm', 'gu', 'હા', 'fast'),
  c('confirm', 'hi', 'हाँ, ठीक है', 'fast'),
  c('confirm', 'en', 'yes please', 'fast'),
  c('confirm', 'en', 'no', 'fast'),
  c('confirm', 'en', 'no, I need a copy', 'llm'),
  // Rule questions
  c('gate', 'en', 'yes', 'fast'),
  c('gate', 'gu', 'ના', 'fast'),
  c('gate', 'hi', 'haan ji bilkul', 'fast', { note: 'Hinglish' }),
  c('gate', 'en', 'yes, at the city hospital here', 'llm'),
  c('gate', 'en', 'I think so', 'llm'),
  c('gate', 'gu', 'મને ખબર નથી', 'llm'),
  c('gate', 'hi', 'nahi, Surat mein hua tha', 'llm'),
  c('gate', 'en', 'repeat the question', 'fast'),
  c('gate', 'gu', 'ધીરે બોલો', 'fast'),
  c('gate', 'hi', 'इसकी फीस कितनी है?', 'llm'),
  c('blocked', 'en', 'yes', 'fast', { note: 'takes the helper offer' }),
  c('blocked', 'hi', 'हाँ, गलती से बोल दिया', 'llm'),
  // Papers
  c('docs', 'gu', 'હા બધા છે', 'fast'),
  c('docs', 'hi', 'सब है', 'fast'),
  c('docs', 'hi', 'नहीं', 'fast'),
  c('docs', 'en', 'yes I have all', 'llm', { note: 'plainYesNo does not take "I"' }),
  c('docs', 'gu', 'આધાર છે પણ જૂનો દાખલો ખોવાઈ ગયો છે', 'llm'),
  c('docs', 'en', "I don't have the old certificate", 'llm'),
  c('docs', 'en', 'only two of the three', 'llm'),
  c('docs', 'en', 'is my data safe?', 'llm'),
  c('docs_which', 'gu', 'આધાર', 'llm', { note: 'audit #6' }),
  c('docs_which', 'en', 'the old certificate', 'llm'),
  // Papers help: what can be brought instead (the child's Aadhaar is missing, its alternatives are offered)
  c('docs', 'en', 'is there any other option?', 'llm'),
  c('docs', 'gu', 'રેશન કાર્ડ ચાલશે?', 'llm', { skill: INCOME }),
  c('docs_alt', 'gu', 'હા', 'fast'),
  c('docs_alt', 'en', 'no', 'fast'),
  c('docs_alt', 'hi', 'हाँ, पासपोर्ट है', 'llm'),
  c('docs_alt', 'gu', 'school leaving certificate che', 'llm'),
  c('docs_alt', 'en', 'will a passport do?', 'llm'),
  // Registration number
  c('field:reg_no', 'en', 'B 2019 04821', 'fast'),
  c('field:reg_no', 'gu', 'બી ૨૦૧૯ ૦૪૮૨૧', 'fast'),
  c('field:reg_no', 'hi', 'बी दो शून्य एक नौ शून्य चार आठ दो एक', 'fast'),
  c('field:reg_no', 'en', 'my number is B 2019 04821', 'fast', { note: 'was sent to the model' }),
  c('field:reg_no', 'en', 'B201904821', 'fast', { source: 'keypad' }),
  c('field:reg_no', 'en', 'B 2019 04821 and the name is Aarav', 'llm'),
  c('field:reg_no', 'en', "I don't remember the number", 'llm'),
  c('field:reg_no', 'en', 'where is this number on the paper?', 'llm'),
  c('rb:reg_no', 'en', "no, that's wrong", 'fast'),
  c('rb:reg_no', 'hi', 'गलत है', 'fast'),
  c('rb:reg_no', 'en', 'B 2019 04812', 'fast'),
  c('rb:reg_no', 'gu', 'ના, છેલ્લા આંકડા 4812 છે', 'llm'),
  // A name
  c('field:correct_name', 'en', 'Aarav Patel', 'llm'),
  c('field:correct_name', 'gu', 'મારા દીકરાનું નામ આરવ પટેલ છે', 'llm'),
  c('field:correct_name', 'hi', 'mera beta Dhiren Shah', 'llm'),
  c('field:correct_name', 'gu', 'ધીરેન પટેલ', 'llm', { note: 'audit #4: was "slowly"' }),
  c('field:correct_name', 'hi', 'धीरेंद्र कुमार', 'llm', { note: 'audit #4: was "slowly"' }),
  c('field:correct_name', 'gu', 'ફરીદા શેખ', 'llm', { note: 'audit #4: was "repeat"' }),
  c('field:correct_name', 'en', 'Tom Backer', 'llm', { note: 'audit #4: was "back"' }),
  c('field:correct_name', 'gu', 'ધીરે પટેલ', 'llm', { note: 'a command word beside a name' }),
  c('field:correct_name', 'en', 'repeat', 'fast'),
  c('field:correct_name', 'hi', 'थोड़ा धीरे बोलिए', 'fast'),
  c('field:correct_name', 'gu', 'ફરીથી બોલો', 'fast'),
  c('field:correct_name', 'en', 'go back', 'fast'),
  c('field:correct_name', 'en', 'ok', 'llm', { note: 'a yes where a name is asked' }),
  c('field:correct_name', 'en', 'why do you need the name?', 'llm'),
  c('field:correct_name', 'hi', 'मुझे नहीं पता', 'llm'),
  c('field:correct_name', 'en', 'my aadhaar is 2345 6789 0124', 'local', { note: 'hidden number: never sent' }),
  c('field:correct_name', 'en', 'என் பெயர் ஆரவ்', 'fast', { note: 'a language Mitra does not speak' }),
  c('rb:correct_name', 'en', 'yes', 'fast'),
  c('rb:correct_name', 'gu', 'હા, બરાબર છે', 'fast'),
  c('rb:correct_name', 'hi', 'theek hai', 'fast'),
  c('rb:correct_name', 'gu', 'ના, ખોટું છે', 'fast'),
  c('rb:correct_name', 'hi', 'सही नहीं है', 'fast'),
  c('rb:correct_name', 'en', 'no, the surname is Shah', 'llm'),
  c('rb:correct_name', 'en', 'spelling is wrong', 'llm'),
  c('rb:correct_name', 'gu', 'ફરીદા', 'llm', { note: 'audit #4: a new name, not "repeat"' }),
  c('which:correct_name', 'en', 'the surname', 'llm'),
  c('which:correct_name', 'gu', 'પહેલું નામ', 'llm'),
  c('which:correct_name', 'hi', 'पूरा नाम', 'llm'),
  // A date
  c('field:dob', 'en', '15 August 2019', 'fast'),
  c('field:dob', 'gu', '૧૫/૦૮/૨૦૧૯', 'fast'),
  c('field:dob', 'hi', 'पंद्रह अगस्त दो हजार उन्नीस', 'fast'),
  c('field:dob', 'en', 'she was born on 15 August 2019', 'fast', { note: 'was sent to the model' }),
  c('field:dob', 'en', '2019-08-15', 'fast', { source: 'tap' }),
  c('field:dob', 'en', '15 August', 'llm', { note: 'no year' }),
  c('field:dob', 'en', 'last year in August', 'llm'),
  c('field:dob', 'en', '15 August 2019, his name is Aarav', 'llm'),
  c('rb:dob', 'en', '16 August 2019', 'fast'),
  c('rb:dob', 'en', 'no, sixteenth', 'llm'),
  // An amount and a purpose
  c('field:annual_income', 'en', '1,20,000', 'fast', { skill: INCOME, note: 'was sent to the model' }),
  c('field:annual_income', 'hi', '1 लाख 20 हजार', 'fast', { skill: INCOME }),
  c('field:annual_income', 'en', 'my yearly income is 120000 rupees', 'fast', { skill: INCOME }),
  c('field:annual_income', 'hi', 'एक लाख बीस हजार', 'llm', { skill: INCOME, note: 'audit #16: amounts in words' }),
  c('field:annual_income', 'gu', 'સાડા ત્રણ લાખ', 'llm', { skill: INCOME, note: 'audit #16' }),
  c('field:annual_income', 'en', 'two lakh, I have 3 kids', 'llm', { skill: INCOME, note: 'audit #16' }),
  c('field:purpose', 'hi', 'scholarship ke liye', 'llm', { skill: INCOME }),
  c('field:purpose', 'en', 'English medium school admission', 'llm', { skill: INCOME, note: 'was a language switch' }),
  // A number read digit by digit
  c('field:tenement_no', 'gu', '૦૬૧૪ ૦૭૧૨ ૩૪૫૬', 'fast', { skill: PROPERTY }),
  c('field:tenement_no', 'en', 'tenement number 0614 0712 3456', 'fast', { skill: PROPERTY }),
  // The review
  c('review', 'en', 'print', 'fast'),
  c('review', 'gu', 'છાપો', 'fast'),
  c('review', 'en', 'everything is fine, print it', 'fast'),
  c('review', 'en', 'yes', 'fast'),
  c('review', 'en', "don't print yet, change the date", 'llm', { note: 'was "print"' }),
  c('review', 'hi', 'नाम बदलना है', 'llm'),
  c('review', 'en', 'send it to the counter', 'fast'),
  c('review', 'hi', 'जमा कर दो', 'fast'),
  c('review', 'gu', 'મોકલી દો', 'fast'),
  c('review', 'en', "don't send it yet", 'llm'),
  c('review', 'en', 'no changes, send it', 'fast'),
  c('review', 'gu', 'કંઈ બદલવું નથી, મોકલી દો', 'fast'),
  c('review', 'en', 'done?', 'llm', { note: 'was a fast send' }),
  c('review', 'en', 'read it again before you send it', 'llm', { note: 'was a send' }),
  c('review', 'hi', 'मुझे एक कॉपी भेज दो', 'llm', { note: 'was a send' }),
  // Check-ins at any step (lib/checkin.ts): answered at once, never a value or an answer
  c('welcome', 'hi', 'meri awaaz aa rahi hai kya?', 'fast', { note: 'check-in' }),
  c('gate', 'hi', 'haan, sun rahe ho?', 'fast', { note: 'check-in; the yes is not taken' }),
  c('gate', 'hi', 'समझ नहीं आया', 'fast', { note: 'was a "no" that failed the rule' }),
  c('docs', 'gu', 'મારો અવાજ આવે છે?', 'fast', { note: 'was a yes to the papers' }),
  c('docs_alt', 'en', 'one second', 'fast', { note: 'check-in: wait' }),
  c('field:correct_name', 'hi', 'मेरी आवाज़ आ रही है क्या?', 'fast', { note: 'was kept as a name' }),
  c('field:correct_name', 'gu', 'tame mane sambhlo cho?', 'fast', { note: 'was kept as a name' }),
  c('field:purpose', 'en', 'hello?', 'fast', { skill: INCOME, note: 'was kept as the purpose' }),
  c('rb:correct_name', 'en', 'thank you', 'fast', { note: 'check-in' }),
  c('review', 'en', 'wait', 'fast', { note: 'check-in: never a send' }),
  c('blocked', 'gu', 'આભાર', 'fast', { note: 'check-in' }),
  c('docs', 'hi', 'meri awaaz aa rahi hai?', 'fast', { note: 'check-in; was "I have them all"' }),
  c('docs', 'hi', 'mic chal raha hai?', 'fast', { note: 'check-in; was "I have them all"' }),
  c('gate', 'hi', 'aap ho na?', 'fast', { note: 'check-in; was a no' }),
  c('docs', 'hi', 'mic mein kuch problem hai?', 'llm', { note: 'about the mic: was "I have them all"' }),
  c('gate', 'hi', 'theek hai na?', 'llm', { note: '"right?", was a no' }),
  // A wait or "Mitra" that opens a longer sentence: the rest is read, never "take your time" and a pause
  c('field:purpose', 'en', 'wait, change the name', 'llm', { skill: INCOME, note: 'was a wait that dropped the change' }),
  c('field:correct_name', 'hi', 'ek minute, naam galat hai', 'llm', { note: 'was a wait that dropped the change' }),
  c('field:reg_no', 'en', 'hold on, the spelling is wrong', 'llm', { note: 'was a wait' }),
  c('field:dob', 'en', 'hold on, the spelling is wrong', 'llm', { note: 'was a wait' }),
  c('rb:correct_name', 'en', 'one second, it is Rudra', 'llm', { note: 'was a wait' }),
  c('docs', 'hi', 'ek minute, aadhaar nahi hai', 'llm', { note: 'was the offer, then a wait that did not listen' }),
  c('docs', 'en', "wait, I don't have the aadhaar", 'llm', { note: 'was the offer, then a wait that did not listen' }),
  c('review', 'en', 'wait, change the name', 'llm', { note: 'was the change, then a wait' }),
  c('field:correct_name', 'hi', 'Rudra Patel, ek minute', 'llm', { note: 'a wait after an answer: the read-back, then a wait' }),
  c('field:correct_name', 'hi', 'ek minute', 'fast', { note: 'check-in: a wait' }),
  // "No wait" at a read-back or the review is the no
  c('rb:correct_name', 'en', 'no wait', 'llm', { note: 'the no, with no pause' }),
  c('review', 'hi', 'nahi ruko', 'llm', { note: 'the no, with no pause' }),
  c('gate', 'en', 'no wait', 'fast', { note: 'check-in: a wait, never a failed rule' }),
  // A "na" that softens a wait is no no; words that only sometimes open a sentence; "listen, no" is a no
  c('rb:correct_name', 'hi', 'ruko na', 'fast', { note: 'check-in: a wait, was a no' }),
  c('review', 'hi', 'ek minute na', 'fast', { note: 'check-in: a wait, was a no' }),
  c('field:purpose', 'en', 'waiting for admission', 'llm', { skill: INCOME, note: 'was cut to "admission"' }),
  c('field:purpose', 'en', 'one minute walk from station', 'llm', { skill: INCOME, note: 'was cut to "walk from station"' }),
  c('gate', 'en', 'listen, no', 'llm', { note: 'was "turn up the volume"' }),
  // Names and texts that sound like the mic or the voice
  c('field:correct_name', 'en', 'Mike Patel', 'llm', { note: 'was "yes, I can hear you"' }),
  c('field:purpose', 'en', 'voice training course', 'llm', { skill: INCOME, note: 'was "yes, I can hear you"' }),
];

const SAMPLE: Record<FieldType, Record<Lang, string>> = {
  regno: { gu: 'B 2019 04821', hi: 'B 2019 04821', en: 'B 2019 04821' },
  digits: { gu: '0614 0712 3456', hi: '0614 0712 3456', en: '0614 0712 3456' },
  date: { gu: '15 August 2019', hi: '15 August 2019', en: '15 August 2019' },
  person_name: { gu: 'આરવ પટેલ', hi: 'आरव पटेल', en: 'Aarav Patel' },
  amount: { gu: '120000', hi: '120000', en: '120000' },
  text: { gu: 'scholarship', hi: 'scholarship', en: 'scholarship' },
};

/** The session at a step, reached through the engine itself with plain labels (as taps would give). */
export function sessionAt(at: Where, lang: Lang, skillId = BIRTH): Session {
  const go = (s: Session, i: Partial<Interp>): Session => step(s, { intent: 'unknown', text: '', ...i }).session;
  let s = newSession(lang);
  if (at === 'welcome') return s;
  s = go(s, { intent: 'service', value: skillId });
  if (at === 'confirm') return s;
  s = go(s, { intent: 'yes' });
  const sk = getSkill(skillId);
  if (!sk) throw new Error(`no form ${skillId}`);
  if (at === 'gate') return s;
  if (at === 'blocked') return go(s, { intent: sk.gates[0].pass ? 'no' : 'yes' });
  for (const g of sk.gates) s = go(s, { intent: g.pass ? 'yes' : 'no' });
  if (at === 'docs') return s;
  if (at === 'docs_which') return go(s, { intent: 'no' });
  if (at === 'docs_alt') {
    const missing = sk.documents.find((d) => d.alternatives?.length);
    if (!missing) throw new Error(`no paper with alternatives in ${skillId}`);
    return go(s, { intent: 'doc', docs: { [missing.id]: false } });
  }
  s = go(s, { intent: 'yes' });
  for (const f of sk.fields) {
    if (at === `field:${f.id}`) return s;
    s = go(s, { intent: 'value', text: SAMPLE[f.type][lang] });
    if (at === `rb:${f.id}`) return s;
    if (at === `which:${f.id}`) return go(s, { intent: 'no' });
    s = go(s, { intent: 'yes' });
  }
  if (at === 'review') return s;
  throw new Error(`cannot reach ${at} in ${skillId}`);
}

export interface RoutingRow {
  case: RoutingCase;
  /** lib/turn stepCode of the session the utterance was said at. */
  step: string;
  local: string;
  via: TurnVia;
  reason: TurnReason;
}

/** The path one utterance takes, with a model set: fast (code), llm (sent to the model) or local (hidden number: never sent). */
export function routeCase(rc: RoutingCase): RoutingRow {
  const s = sessionAt(rc.at, rc.lang, rc.skill);
  const p = prepareTurn(s, rc.said, { source: rc.source ?? 'voice' });
  const via: TurnVia = p.masked ? 'local' : p.fast ? 'fast' : 'llm';
  return { case: rc, step: stepCode(s), local: p.local.intent, via, reason: p.masked ? 'masked' : p.reason };
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '–');
const pad = (v: string, n: number) => (v.length >= n ? v : v + ' '.repeat(n - v.length));

/** Prints the table and the summary by step. Returns the number of utterances whose path differs from the expected one. */
export function runRouting(opts: { log?: (line: string) => void } = {}): number {
  const log = opts.log ?? ((line: string) => console.log(line));
  const rows = CORPUS.map(routeCase);
  log(`Routing of ${rows.length} made-up utterances (offline: no model is called). fast = code answers at once; llm = sent to the model; local = never sent.\n`);
  log(`  ${pad('step', 11)} ${pad('lang', 4)} ${pad('path', 5)} ${pad('reason', 13)} ${pad('offline label', 13)} said`);
  let off = 0;
  for (const r of rows) {
    const miss = r.via !== r.case.expect;
    if (miss) off++;
    const src = r.case.source && r.case.source !== 'voice' ? ` [${r.case.source}]` : '';
    const note = r.case.note ? `  (${r.case.note})` : '';
    log(`${miss ? '! ' : '  '}${pad(r.step, 11)} ${pad(r.case.lang, 4)} ${pad(r.via, 5)} ${pad(r.reason, 13)} ${pad(r.local, 13)} ${JSON.stringify(r.case.said)}${src}${note}${miss ? `  EXPECTED ${r.case.expect}` : ''}`);
  }
  const steps = new Map<string, RoutingRow[]>();
  for (const r of rows) steps.set(r.step, [...(steps.get(r.step) ?? []), r]);
  log(`\n  ${pad('step', 11)} ${pad('n', 3)} ${pad('fast', 5)} ${pad('llm', 5)} local`);
  for (const [st, list] of steps) {
    const n = list.length;
    const count = (v: TurnVia) => list.filter((r) => r.via === v).length;
    log(`  ${pad(st, 11)} ${pad(String(n), 3)} ${pad(pct(count('fast'), n), 5)} ${pad(pct(count('llm'), n), 5)} ${pct(count('local'), n)}`);
  }
  const fast = rows.filter((r) => r.via === 'fast').length;
  const llm = rows.filter((r) => r.via === 'llm').length;
  log(`\n  all         ${rows.length}  fast ${fast} (${pct(fast, rows.length)}), llm ${llm} (${pct(llm, rows.length)}), local ${rows.length - fast - llm}`);
  log(off ? `\n${off} utterance(s) took a path other than the expected one (marked !).` : '\nEvery utterance took the expected path.');
  return off;
}
