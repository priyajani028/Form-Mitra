/**
 * Off the forms: a sentence about something other than this civic centre's forms ("what is the weather today?", "tell me a
 * joke", "I like mangoes"). Mitra answers it with one fixed line, the OFF_TOPIC prepared answer (lib/faq.ts), then asks the
 * question that was waiting again.
 *
 * offTopicHits lists the off-topic words a sentence holds (LIKING_SAID for a liking said); asksFor says whether it asks for
 * something to be done or told. offTopic (lib/intents/forms.ts) weighs the two against what the sentence says about the
 * form.
 */
import { hears, LATIN, LEAD, sentenceParts, tokensOf } from './asking';

/**
 * Words about something other than the forms here: the weather, cricket, politics, a joke, a song or a film, a train or a
 * ticket, mangoes, the news. Latin words match whole words (phrases: whole words in a row). Gujarati and Devanagari match a
 * whole word, or one with a case ending ("ક્રિકેટનો", "હવામાનમાં"), so "ટ્રેનિંગ" is not a train. Words that are also used
 * about the forms are left out: "match" ("the name doesn't match"), "election" (the election card), "khabar" ("khabar nathi"),
 * "aam" ("aam taur par", Gujarati "aam" = "like this"), "bus" (heard for "bas"), "varsha" and "megha" (names).
 */
const OFF_TOPIC_WORDS = [
  'weather', 'forecast', 'temperature', 'rain', 'raining', 'rainy', 'mausam', 'barish', 'baarish', 'varsad', 'havaman', 'hawaman', 'hot', 'garmi', 'thand', 'thandi',
  'cricket', 'ipl', 'score', 'scores', 'football', 'kabaddi', 'world cup',
  'prime minister', 'chief minister', 'pradhan mantri', 'pradhanmantri', 'mukhya mantri', 'mukhyamantri', 'vadapradhan', 'vada pradhan', 'rashtrapati', 'politics',
  'joke', 'jokes', 'chutkula', 'chutkule', 'tuchko', 'tuchka', 'song', 'songs', 'music', 'movie', 'movies', 'film', 'films', 'gaana', 'geet',
  'train', 'trains', 'ticket', 'tickets', 'flight', 'flights', 'hotel', 'taxi',
  'mango', 'mangoes', 'keri', 'pizza', 'recipe', 'biryani',
  'news', 'samachar',
  'मौसम', 'बारिश', 'तापमान', 'गर्मी', 'ठंड', 'ठंडी', 'क्रिकेट', 'स्कोर', 'प्रधानमंत्री', 'मुख्यमंत्री', 'राष्ट्रपति', 'चुटकुला', 'चुटकुले', 'जोक', 'गाना', 'गाने', 'फिल्म', 'फ़िल्म',
  'मूवी', 'गीत', 'ट्रेन', 'टिकट', 'होटल', 'समाचार', 'न्यूज़', 'न्यूज',
  'હવામાન', 'વરસાદ', 'તાપમાન', 'ગરમી', 'ઠંડી', 'મૌસમ', 'મોસમ', 'ક્રિકેટ', 'સ્કોર', 'વડાપ્રધાન', 'મુખ્યમંત્રી', 'રાષ્ટ્રપતિ', 'જોક', 'ટુચકો', 'ટુચકા', 'ફિલ્મ', 'મૂવી', 'ગીત',
  'ટ્રેન', 'ટિકિટ', 'હોટલ', 'કેરી', 'સમાચાર', 'ન્યૂઝ',
];
/** Case endings a Gujarati off-topic word may carry: "ક્રિકેટનો સ્કોર", "હવામાનમાં". */
const OFF_TOPIC_ENDINGS = ['', 'નો', 'ની', 'નું', 'ના', 'નાં', 'માં', 'થી', 'ને', 'મા'];
/** Off-topic words that are also names ("Mausam Patel", "Geet Shah"): they count only in a sentence that asks or asks for something. */
export const OFF_TOPIC_NAMES = new Set(['mausam', 'keri', 'geet', 'मौसम', 'गीत', 'મૌસમ', 'મોસમ', 'ગીત']);
/**
 * "I like mangoes", "मुझे आम पसंद है", "મને કેરી ગમે છે": small talk. Not "I'd like" or "I would like" (a request), and not
 * "ગમે તે" or "ગમે ત્યારે" ("any", "any time").
 */
const LIKING = [
  /(?:^|\s)(?:i|we)(?: really| just| also| too)? (?:like|love)(?=\s|$)/u,
  /(?:^|\s)(?:मुझे|हमें|mujhe|hame|hamein)\s(?:.*\s)?(?:पसंद|pasand)(?=\s|$)/u,
  /(?:^|\s)(?:મને|અમને|mane|amne)\s(?:.*\s)?(?:ગમે|ગમ્યું|ગમ્યો|ગમી|game)(?!\s+(?:તે|ત્યાં|ત્યારે|te|tyare))(?=\s|$)/u,
];
/** What offTopicHits reports for a liking said ("I like mangoes"). */
export const LIKING_SAID = 'liking';

/**
 * Words that ask for something to be done or told: "tell me a joke", "book a train ticket", "एक चुटकुला सुनाओ", "ગીત ગાઓ".
 * The Hindi and Gujarati ones are imperatives wherever they stand; the English verbs only where a part of the sentence starts
 * ("please book a ticket", "can you play a song"), so "we book train tickets" (what a shop does) asks nothing.
 */
const ASKS_FOR_EN = new Set(['tell', 'sing', 'play', 'book', 'order', 'show', 'give']);
const ASKS_FOR = new Set([
  'sunao', 'sunaao', 'sunaiye', 'gao', 'gaao', 'bajao', 'sambhlavo', 'sambhalavo',
  'kaho', 'सुनाओ', 'सुनाइए', 'सुनाइये', 'सुनाएं', 'गाओ', 'बजाओ', 'कहो', 'સંભળાવો', 'ગાઓ', 'વગાડો', 'કહો', 'કહોને',
]);
/** Words that may come before an English request: "please", "Mitra, can you", "ok now". */
const ASK_LEAD = new Set([...Array.from(LEAD).filter((w) => !ASKS_FOR_EN.has(w)), 'can', 'could', 'will', 'would', 'you', 'mitra', 'now', 'just', 'pls', 'plz', 'kindly', 'hey', 'hi', 'hello']);
/** The sentence asks for something to be done or told (see ASKS_FOR). */
export function asksFor(text: string): boolean {
  return sentenceParts(text).some((part) => {
    const toks = tokensOf(part.toLowerCase().normalize('NFC'));
    if (toks.some((tk) => ASKS_FOR.has(tk))) return true;
    const head = toks.find((tk) => !ASK_LEAD.has(tk));
    return !!head && ASKS_FOR_EN.has(head);
  });
}

/** The off-topic words in a sentence (LIKING_SAID for a liking said), or none. */
export function offTopicHits(text: string): string[] {
  const low = ` ${text.toLowerCase().normalize('NFC').replace(/[?.!,।;:"“”]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
  const toks = tokensOf(low);
  const hits = OFF_TOPIC_WORDS.filter((w) => (LATIN.test(w) ? hears(low, toks, w) : toks.some((tk) => OFF_TOPIC_ENDINGS.some((e) => tk === w + e))));
  return LIKING.some((re) => re.test(low)) ? [...hits, LIKING_SAID] : hits;
}
