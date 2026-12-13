import type { KbTopic, Lang, Skill, SkillDoc } from './types';
import { t } from './i18n';
import { getSkill, paperKind } from './skills';

/**
 * The papers' knowledge base (design D7): everything a person may ask about one of a form's papers, as prepared texts in
 * i18n/, in Gujarati, Hindi and English (the Gujarati and Hindi are machine-drafted and need a native speaker's review).
 *
 * - what / why / where: the paper's own texts, doc.<topic>.<paper id>.
 * - lost, alt (what is accepted instead), copy (original or photocopy, signed or not), match (names across papers) and
 *   recent (how new it must be): kb.<paper id>.<topic>. These never state a fee, a time or a rule as fact: examples are
 *   marked as examples, and each text ends with "the counter decides".
 * - A form that needs a paper for its own reason says so in its skill file: `"kb": { "why": "<key>" }` on the paper.
 *
 * The texts are what the model may reword for an answer (kbSources, via lib/adapters/sources.ts), and what the app says
 * itself when there is no model or its answer fails the guards (kbMatch / kbAnswer: a paper and a topic heard in the words).
 * tests/kb.test.ts checks that every paper of every ready form has every topic in all three languages.
 */

/* ---------- papers: which of a form's papers a sentence names ---------- */

/*
 * Every form lists the words people use for each paper (`aliases` in skills/*.json). A Latin word matches a whole word, or
 * the start of one for words over three letters; Gujarati and Devanagari words, and phrases, match anywhere in the sentence.
 */

const norm = (text: string) => text.toLowerCase().normalize('NFC');
const isLatinWord = (a: string) => /^[a-z]+$/.test(a);

/** Each word of the sentence with where it starts. */
function tokensAt(low: string): { tk: string; at: number }[] {
  const out: { tk: string; at: number }[] = [];
  for (const m of Array.from(low.matchAll(/[\p{L}\p{N}\p{M}']+/gu))) out.push({ tk: m[0], at: m.index ?? 0 });
  return out;
}

/** Where the word is last heard in the sentence, or -1. */
function aliasAt(low: string, toks: { tk: string; at: number }[], alias: string): number {
  const a = norm(alias);
  if (!isLatinWord(a)) return low.lastIndexOf(a);
  let at = -1;
  for (const { tk, at: i } of toks) if (tk === a || (a.length > 3 && tk.startsWith(a))) at = i;
  return at;
}

/** True when `short` is heard inside `long`: as a whole word for a Latin word ("aadhaar" in "my aadhaar"), anywhere otherwise. */
function within(long: string, short: string): boolean {
  if (long.length <= short.length) return false;
  return isLatinWord(short) ? long.split(/[^a-z]+/).includes(short) : long.includes(short);
}

/** Words that also mean "documents" in general: a paper named only by one of them is not asked about by name. */
const GENERIC = new Set(['दस्तावेज', 'દસ્તાવેજ', 'dastavej', 'document', 'documents', 'paper', 'papers']);

export interface PaperHeard {
  doc: SkillDoc;
  /** The longest of the paper's words heard. */
  alias: string;
  /** Where the paper is last mentioned in the sentence. */
  at: number;
  /** A word of its own was heard, not only one that means "documents" in general. */
  specific: boolean;
}

/**
 * The papers a sentence names, in the form's order. A paper heard only inside another paper's longer words is left out:
 * "my Aadhaar" (મારું આધાર, मेरा आधार) names the parent's photo ID, not the child's Aadhaar, when the form lists that phrase
 * for the parent's ID. So is a paper heard only inside the name of a paper listed in its place: "water bill" is the water
 * bill brought instead of the address proof, not the electricity bill ("bill"); "post office passbook" is not the bank
 * passbook; "voter ID" is not "your ID" (tests/papers-data.test.ts).
 */
export function papersHeard(skill: Skill, text: string): PaperHeard[] {
  return namesHeard(skill.documents, text)
    .filter(({ item, alias }) => {
      const alts = (item.alternatives ?? []).map((id) => paperKind(id)).filter((k): k is NonNullable<typeof k> => !!k);
      return !alts.length || !namesHeard(alts, text).some((k) => k.alias === alias || within(k.alias, alias));
    })
    .map(({ item, ...rest }) => ({ doc: item, ...rest }));
}

/**
 * The things a sentence names by their words (`aliases`): a form's papers, or the kinds of paper in skills/papers.json. In
 * the given order; one heard only inside another's longer words is left out ("passbook" in "post office passbook").
 */
export function namesHeard<T extends { aliases: string[] }>(items: T[], text: string): { item: T; alias: string; at: number; specific: boolean }[] {
  const low = norm(text);
  const toks = tokensAt(low);
  const heard: { item: T; alias: string; at: number; specific: boolean }[] = [];
  for (const item of items) {
    let alias = '';
    let at = -1;
    let specific = false;
    for (const a of item.aliases) {
      const i = aliasAt(low, toks, a);
      if (i < 0) continue;
      at = Math.max(at, i);
      if (norm(a).length > alias.length) alias = norm(a);
      if (!GENERIC.has(norm(a))) specific = true;
    }
    if (alias) heard.push({ item, alias, at, specific });
  }
  return heard.filter((x) => !heard.some((y) => y !== x && within(y.alias, x.alias)));
}

/** The sentence with the paper's own words taken out, so "old" in "old copy" is not read as a question about its age. */
function withoutAliases(low: string, aliases: string[]): string {
  const words = aliases.map(norm);
  const latin = words.filter(isLatinWord);
  let out = low.replace(/[\p{L}\p{N}\p{M}']+/gu, (tk) => (latin.some((a) => tk === a || (a.length > 3 && tk.startsWith(a))) ? ' ' : tk));
  for (const a of words.filter((w) => !isLatinWord(w)).sort((x, y) => y.length - x.length)) out = out.split(a).join(' ');
  return out;
}

/* ---------- topics: what is being asked about the paper ---------- */

/** Every topic, in the order the texts are listed for the model. */
export const KB_TOPICS: KbTopic[] = ['what', 'why', 'where', 'lost', 'alt', 'copy', 'match', 'recent'];
/** The topics beyond what, why and where: each text is about this one paper and ends with "the counter decides". */
export const KB_EXTRA: KbTopic[] = ['lost', 'alt', 'copy', 'match', 'recent'];
const isExtra = (topic: KbTopic) => KB_EXTRA.includes(topic);

/** The key of the text that answers a topic about a paper: the form's own text if it has one, else the paper's. */
export function kbKey(doc: SkillDoc, topic: KbTopic): string {
  const own = doc.kb?.[topic];
  if (own) return own;
  return isExtra(topic) ? `kb.${doc.id}.${topic}` : `doc.${topic}.${doc.id}`;
}

/** The citable texts for the chosen form's papers, every topic, in the session language. Empty before a form is chosen. */
export function kbSources(skillId: string | null, lang: Lang): { key: string; text: string }[] {
  const skill = getSkill(skillId);
  if (!skill) return [];
  const out: { key: string; text: string }[] = [];
  const seen = new Set<string>();
  for (const d of skill.documents) {
    for (const topic of KB_TOPICS) {
      const key = kbKey(d, topic);
      const text = t(lang, key);
      if (seen.has(key) || !text || text === key) continue;
      seen.add(key);
      out.push({ key, text });
    }
  }
  return out;
}

interface Words {
  /** Latin words match whole words; Latin phrases and Gujarati and Devanagari words match anywhere. */
  latin: string[];
  indic: string[];
  /** These words ask a question even without "?": "the name on it is different", "a photocopy of the Aadhaar". */
  sure?: boolean;
  /** "Will it do?": about something brought instead, unless it is the paper itself that is named. */
  accept?: boolean;
}

/**
 * Topic words in Gujarati, Hindi, English and Hinglish, most specific first: "can I bring a photocopy instead?" is about
 * photocopies, "an old bill, will it do?" about how recent. A bare "copy" comes after "where": "where do I get a copy" asks
 * where. Kept short and plain: a model labels the sentence when one is set, and this is the fallback.
 */
const TOPIC_WORDS: [KbTopic, Words][] = [
  ['copy', {
    sure: true,
    latin: ['photocopy', 'photocopies', 'photo copy', 'photostat', 'xerox', 'zerox', 'original', 'originals', 'asli', 'attested', 'attest', 'attestation', 'self attested', 'self-attested', 'signed', 'signature', 'printout', 'print out', 'printed', 'scan', 'scanned', 'soft copy', 'pdf', 'laminated', 'eaadhaar', 'on my phone', 'on phone', 'in my phone', 'on mobile', 'phone par', 'phone me', 'mobile me', 'mobile par'],
    indic: ['फोटोकॉपी', 'फ़ोटोकॉपी', 'फोटो कॉपी', 'फोटोस्टेट', 'ज़ेरॉक्स', 'जेरॉक्स', 'ज़ीरॉक्स', 'जीरॉक्स', 'असली', 'ओरिजिनल', 'ओरिजनल', 'सत्यापित', 'अटेस्ट', 'हस्ताक्षर', 'साइन', 'प्रिंट', 'स्कैन', 'ई-आधार', 'ई आधार', 'फोन में', 'फ़ोन में', 'मोबाइल में',
      'ઝેરોક્ષ', 'ઝેરોક્સ', 'ફોટોકોપી', 'ફોટોકૉપી', 'ફોટો કોપી', 'અસલ', 'ઓરિજિનલ', 'પ્રમાણિત', 'સહી', 'પ્રિન્ટ', 'સ્કેન', 'ઈ-આધાર', 'ઈ આધાર', 'ફોનમાં', 'મોબાઇલમાં', 'મોબાઈલમાં'],
  }],
  ['match', {
    sure: true,
    latin: ['match', 'matches', 'matching', 'mismatch', 'different', 'differs', 'difference', 'spelling', 'spellings', 'spelled', 'spelt', 'same name', 'in my name', 'in the name', "someone else's", 'someone else', 'whose name', "owner's name", "seller's name", "father's name", "mother's name", "parent's name", "husband's name", "wife's name", 'landlord', 'update', 'updated', 'alag', 'mel', 'farak', 'fark', 'judu', 'juda', 'sarkhu', 'sarkha', 'naam par', 'ke naam', 'mere naam'],
    indic: ['मेल', 'मिलान', 'मैच', 'अलग', 'स्पेलिंग', 'एक जैसा', 'एक जैसी', 'एक जैसे', 'समान', 'फर्क', 'फ़र्क', 'मेरे नाम', 'किसी और के नाम', 'किसके नाम', 'के नाम पर', 'मकान मालिक', 'अपडेट',
      'મેળ', 'મેચ', 'સરખું', 'સરખો', 'સરખી', 'સરખા', 'અલગ', 'જુદું', 'જુદો', 'જુદી', 'જુદા', 'સ્પેલિંગ', 'ફરક', 'નામે', 'મકાનમાલિક', 'અપડેટ'],
  }],
  ['alt', {
    latin: ['instead', 'alternative', 'alternatives', 'in place of', 'other than', 'what else', 'anything else', 'something else', 'any other', 'another paper', 'another document', 'other paper', 'other document', 'badle', 'bajay', 'vikalp', 'aur kya', 'koi aur', 'koi dusra', 'biju shu', 'bijo koi', 'biju koi'],
    indic: ['बदले', 'बजाय', 'विकल्प', 'और क्या', 'कोई और', 'कोई दूसरा', 'दूसरा कोई', 'दूसरे कागज', 'दूसरा कागज', 'બદલે', 'વિકલ્પ', 'બીજું શું', 'બીજો કોઈ', 'બીજું કોઈ', 'બીજો કયો', 'બીજા કયા', 'બીજો કાગળ'],
  }],
  ['lost', {
    latin: ['lost', 'lose', 'losing', 'misplaced', 'missing', 'stolen', 'torn', 'damaged', "can't find", 'cannot find', 'cant find', 'not available', "don't have", 'dont have', 'do not have', "haven't", 'no longer', 'without', 'kho', 'khoya', 'khoyi', 'khogaya', 'gum', 'nahi hai', 'nahin hai', 'nahi mila', 'nahi mil', 'bina', 'khovai', 'khovay', 'khovayu', 'nathi', 'vagar', 'fati', 'phat gaya'],
    indic: ['खो', 'गुम', 'फट', 'नहीं है', 'नहीं हैं', 'नहीं मिल', 'बिना', 'न हो', 'ना हो', 'नहीं हो', 'नहीं बना', 'ખોવાઈ', 'ખોવાય', 'ખોઈ', 'ગુમ', 'ફાટી', 'નથી', 'વગર', 'ન હોય', 'ના હોય', 'નથી બન્યું'],
  }],
  ['recent', {
    latin: ['recent', 'recently', 'latest', 'newest', 'old', 'older', 'oldest', 'how old', 'expired', 'expire', 'expires', 'expiry', 'valid', 'validity', 'invalid', 'current', 'outdated', 'out of date', 'purana', 'purani', 'purane', 'juno', 'junu', 'juni', 'juna'],
    indic: ['हाल का', 'हाल ही', 'हालिया', 'ताज़ा', 'ताजा', 'पुराना', 'पुरानी', 'पुराने', 'सबसे नया', 'सबसे नई', 'नवीनतम', 'एक्सपायर', 'वैध', 'मान्य', 'वैलिड', 'कितना पुराना',
      'મુદત', 'તાજેતર', 'તાજું', 'તાજુ', 'છેલ્લું', 'છેલ્લો', 'જૂનું', 'જૂનો', 'જૂની', 'જૂના', 'જુનું', 'માન્ય', 'એક્સપાયર', 'વેલિડ', 'કેટલું જૂનું', 'સૌથી નવું'],
  }],
  // "Will it do?": after "old" and "lost", so "an old bill, will it do?" asks how recent.
  ['alt', {
    accept: true,
    latin: ['accepted', 'acceptable', 'accept', 'allowed', 'will do', 'chalega', 'chalegi', 'chalenge', 'chalse', 'chalshe'],
    indic: ['चलेगा', 'चलेगी', 'चलेंगे', 'ચાલશે', 'શું ચાલે', 'ચાલે કે'],
  }],
  ['where', {
    latin: ['where', 'kahan', 'kahaan', 'kaha', 'kyan', 'kyathi', 'kyanthi', 'from where', 'get', 'obtain', 'download', 'apply for', 'banwa', 'banwana', 'banva', 'banavu', 'nikalwa', 'kadhav', 'milega', 'milegi', 'malshe', 'male'],
    indic: ['कहाँ', 'कहां', 'मिलेगा', 'मिलेगी', 'मिलता', 'मिलती', 'बनवा', 'बनेगा', 'बनता', 'निकलवा', 'डाउनलोड', 'ક્યાં', 'ક્યાંથી', 'મળશે', 'મળે', 'કઢાવ', 'બનાવ', 'ડાઉનલોડ'],
  }],
  ['copy', { latin: ['copy', 'copies'], indic: ['कॉपी', 'કૉપી', 'કોપી', 'નકલ'] }],
  ['why', {
    latin: ['why', 'need', 'needed', 'needs', 'required', 'require', 'necessary', 'compulsory', 'mandatory', 'must', 'zaroori', 'zaruri', 'jaruri', 'jaroori', 'kyun', 'kyu', 'kyon', 'kem', 'shu mate', 'kisliye'],
    indic: ['क्यों', 'क्यूँ', 'क्यूं', 'ज़रूरी', 'जरूरी', 'आवश्यक', 'अनिवार्य', 'किसलिए', 'કેમ', 'શા માટે', 'શું કામ', 'શાના માટે', 'જરૂરી', 'જરૂર', 'ફરજિયાત'],
  }],
  ['what', {
    latin: ['what', 'meaning', 'matlab', 'which', 'explain', 'kaun sa', 'kaunsa', 'kya hai', 'kya hota', 'shu che', 'shu hoy'],
    indic: ['क्या है', 'क्या होता', 'क्या होती', 'मतलब', 'कौन सा', 'कौनसा', 'कौन सी', 'कौन से', 'શું છે', 'શું હોય', 'એટલે શું', 'મતલબ', 'કયું', 'કયો', 'કઈ', 'કયા'],
  }],
];

/**
 * Fees, money and time taken: no paper text answers those, so such a question is never answered from the knowledge base;
 * it gets the prepared "please ask the employee".
 */
const NOT_KB: Words = {
  latin: ['fee', 'fees', 'cost', 'costs', 'price', 'charge', 'charges', 'paisa', 'paise', 'how much', 'how long', 'how many days', 'kitna paisa', 'kitne paise', 'kitne din', 'kitna time', 'kitna samay', 'ketla paisa', 'ketla divas', 'ketlo samay'],
  indic: ['फीस', 'फ़ीस', 'शुल्क', 'खर्च', 'पैसा', 'पैसे', 'कितने दिन', 'कितना समय', 'कितना टाइम', 'ફી', 'શુલ્ક', 'ખર્ચ', 'પૈસા', 'કેટલા દિવસ', 'કેટલો સમય'],
};

/** A Latin phrase as whole words: "on phone" is not in "upon phone", "e aadhaar" not in "have aadhaar". */
function phraseIn(low: string, phrase: string): boolean {
  for (let i = low.indexOf(phrase); i >= 0; i = low.indexOf(phrase, i + 1)) {
    const before = low[i - 1] ?? ' ';
    const after = low[i + phrase.length] ?? ' ';
    if (!/[a-z]/.test(before) && !/[a-z]/.test(after)) return true;
  }
  return false;
}

/** A Gujarati or Devanagari word at the start of a word, endings allowed: "આધારની" has "આધાર", "सामान्य" has no "मान्य". */
function indicIn(low: string, word: string): boolean {
  for (let i = low.indexOf(word); i >= 0; i = low.indexOf(word, i + 1)) if (!/[\p{L}\p{M}]/u.test(low[i - 1] ?? ' ')) return true;
  return false;
}

function heard(low: string, words: Words): boolean {
  // "landlord's" is "landlord".
  const toks = new Set(tokensAt(low).flatMap((x) => [x.tk, x.tk.replace(/'s?$/, '')]));
  return words.latin.some((w) => (isLatinWord(w) ? toks.has(w) : phraseIn(low, w))) || words.indic.some((w) => indicIn(low, w));
}

export interface KbMatch {
  doc: SkillDoc;
  topic: KbTopic;
  /** The topic words ask a question by themselves ("a photocopy of the Aadhaar", "the name is different"). */
  sure: boolean;
  /** Asked with "will it do?" ("લાઇટ બિલ ચાલશે?"): a question even without other question words. */
  accept?: boolean;
}

/**
 * The paper and the topic a sentence asks about, or null. The paper is the one named last ("the old Aadhaar", "જૂનું
 * આધાર": the head word comes last), else `hint` (a paper the model named, or the one the current question is about).
 * A paper named only by a word that also means "documents" counts for the specific topics, not for what, why or where:
 * "which documents do I need?" is the papers question, not one about the sale deed. With no paper of the form named, a
 * kind of paper listed in place of one stands for that paper in the specific topics ("will a ration card do?", "the
 * driving licence has expired"), but not in what, why or where ("what is a ration card?" is about the ration card).
 */
export function kbMatch(skill: Skill, text: string, hint?: string | null): KbMatch | null {
  const low = norm(text);
  if (!low.trim() || heard(low, NOT_KB)) return null;
  const named = papersHeard(skill, text).sort((a, b) => b.at - a.at)[0];
  const instead = named ? null : insteadHeard(skill, text, hint);
  // "e-Aadhaar" is about a printed copy, even once the paper's own word is taken out.
  const said = low.replace(/(^|[^\p{L}\p{M}])(?:e[- ]?aadhaa?r|ई[- ]?आधार|ઈ[- ]?આધાર)/gu, '$1 eaadhaar ');
  const rest = named ? withoutAliases(said, named.doc.aliases) : instead ? withoutAliases(said, instead.aliases) : said;
  const found = TOPIC_WORDS.find(([, words]) => heard(rest, words));
  if (!found) return null;
  const [found0, words] = found;
  const byName = named && (named.specific || isExtra(found0)) ? named.doc : instead && isExtra(found0) ? instead.doc : null;
  // "Will the light bill do?" where the light bill is the paper itself (its own kind, when the catalogue has it): what that
  // paper is. "Will a ration card do?" (a kind listed in its place) or "is a PAN card accepted?" (another kind) stays a
  // question about what is brought instead.
  const own = byName ? paperKind(byName.picture ?? byName.id) : null;
  const ownPaper = !!words.accept && !!byName && !!named?.specific && (!own || namesHeard([own], said).length > 0) && !namesHeard(kindsOf(byName), said).length;
  const topic: KbTopic = ownPaper ? 'what' : found0;
  const doc = byName ?? (hint ? skill.documents.find((d) => d.id === hint) ?? null : null);
  return doc ? { doc, topic, sure: !!words.sure, ...(words.accept ? { accept: true } : {}) } : null;
}

/** The kinds of paper listed in place of a paper (skills/papers.json), with their words. */
const kindsOf = (d: SkillDoc) => (d.alternatives ?? []).map((id) => paperKind(id)).filter((k): k is NonNullable<typeof k> => !!k);

/**
 * The form's paper a kind named in the words is listed in place of, with that kind's words: `hint` when it takes the kind,
 * else the paper whose kind is named last (the first in the form's order on a tie). Null when no such kind is named.
 */
function insteadHeard(skill: Skill, text: string, hint?: string | null): { doc: SkillDoc; aliases: string[] } | null {
  let best: { doc: SkillDoc; aliases: string[]; at: number } | null = null;
  for (const doc of skill.documents) {
    const k = namesHeard(kindsOf(doc), text).sort((a, b) => b.at - a.at)[0];
    if (!k) continue;
    if (doc.id === hint) return { doc, aliases: k.item.aliases };
    if (!best || k.at > best.at) best = { doc, aliases: k.item.aliases, at: k.at };
  }
  return best && { doc: best.doc, aliases: best.aliases };
}

/**
 * Offline: the key of the knowledge-base text that answers a question about one of the form's papers, from a paper and a
 * topic heard in the words (Gujarati, Hindi, English or Hinglish), or null when the words name no paper or no topic.
 */
export function kbAnswer(skillId: string | null, lang: Lang, text: string): string | null {
  const skill = getSkill(skillId);
  const m = skill ? kbMatch(skill, text) : null;
  if (!m) return null;
  const key = kbKey(m.doc, m.topic);
  return t(lang, key) !== key ? key : null;
}
