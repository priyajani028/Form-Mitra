import type { CheckInId } from './types';

/**
 * Check-ins: things said to Mitra herself rather than about the form, at any moment. "Can you hear me?", "are you there?",
 * "samjha?", "thank you", "what is your name?", "how are you?", "I can't hear you", "ek minute". Each has a prepared
 * answer (faq.<id> in i18n/, said as written: CHECKIN_FAQ in lib/faq.ts), and then the question that was waiting is asked
 * again with nothing changed (lib/engine/). "Wait" is the one exception: Mitra stops listening until the mic is tapped.
 *
 * The offline rules recognise them here, so the answer comes at once with no model call (lib/turn/route.ts, reason "checkin").
 * A sentence is a check-in only when EVERY word in it belongs to the words below and the words say one of the check-ins.
 * Any other word ("Rudra", "Patel", "school", "fee") makes it something else, and the usual rules decide: so a check-in
 * is never kept as a name or an address, and a real answer is never taken for a check-in.
 *
 * A yes or no word said with a check-in ("haan, sun rahe ho?", "ok wait", "no, I can't hear you") is not taken as the
 * answer: it is how people open a sentence, and a yes there may confirm a value, pass a rule or send the form. The
 * check-in is answered and the same question asked again, so the yes can be said once more. Thanks and greetings are
 * courtesy, not a question: with a yes or no ("yes, thank you", "no thanks", "hello, yes") the answer wins and they are
 * ignored.
 */

/** A set of words as checkInTokens gives them: lower case, NFC. */
const wordSet = (words: string[]): Set<string> => new Set(words.map((w) => w.toLowerCase().normalize('NFC')));

/** Words, lower case, in NFC (so आवाज़ written with or without a precomposed nukta is the same word). */
export function checkInTokens(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFC')
    .replace(/[’‘`´]/g, "'")
    .split(/[^\p{L}\p{N}\p{M}']+/u)
    .map((tk) => tk.replace(/^'+|'+$/g, ''))
    .filter(Boolean);
}

/* ---- the words ---- */

/** Voice, sound. */
const VOICE = wordSet(['awaaz', 'awaz', 'aawaz', 'aawaaz', 'awaj', 'avaj', 'avaaj', 'aavaj', 'aavaaj', 'avaz', 'voice', 'sound', 'audio', 'आवाज़', 'आवाज', 'અવાજ', 'આવાજ']);
/** Hearing and listening. */
const HEAR = wordSet([
  'hear', 'hearing', 'heard', 'audible', 'listen', 'listening',
  'sun', 'sunn', 'suno', 'suna', 'suni', 'sune', 'sunai', 'sunayi', 'sunaai', 'sunte', 'sunti', 'sunta', 'suniye', 'sunie', 'sunijiye',
  'sambhlo', 'sambhalo', 'sambhdo', 'saambhlo', 'saambhalo', 'sambhli', 'sambhdi', 'sambhlyu', 'sambhdyu', 'sambhlay', 'sambhlai', 'sambhalay',
  'sambhday', 'sambhdai', 'sambhlatu', 'sambhaltu', 'sambhdatu', 'sambhlata', 'sambhalta', 'sambhlato', 'sambhdato',
  'सुन', 'सुनो', 'सुना', 'सुनी', 'सुने', 'सुनाई', 'सुनायी', 'सुनते', 'सुनती', 'सुनता', 'सुनिए', 'सुनिये',
  'સાંભળો', 'સાંભળ', 'સાંભળી', 'સાંભળ્યું', 'સાંભળતા', 'સાંભળો', 'સંભળાય', 'સંભળાયું', 'સંભળાતું', 'સંભળાતો', 'સંભળાતી',
]);
/** "Listen!" on its own is a call for attention ("are you there?"), not a question about hearing. */
const ATTENTION = wordSet(['sun', 'suno', 'suniye', 'sunie', 'sunijiye', 'listen', 'sambhlo', 'sambhalo', 'sambhdo', 'saambhlo', 'saambhalo', 'सुनो', 'सुनिए', 'सुनिये', 'સાંભળો']);
/** Coming through, reaching, and the verb parts that go with them ("aa rahi hai", "aave che", "de raha hai"). */
const COMING = wordSet([
  'aa', 'aati', 'aata', 'aate', 'aaya', 'aya', 'aayi', 'aave', 'ave', 'aavi', 'avi', 'aavto', 'aavti', 'aavtu', 'avto', 'avti', 'aavyu', 'aavyo',
  'coming', 'come', 'comes', 'reaching', 'through', 'getting', 'de', 'di', 'deta', 'deti', 'raha', 'rahi', 'rahe', 'rha', 'rhi', 'rhe', 'pahunch', 'pahuch', 'pahunchi', 'pahuchi', 'pahunchti', 'pahonch', 'pahonchi', 'pahonche', 'pahonchyo', 'pohchi', 'pohnchi',
  'gaye', 'gaya', 'gayi', 'gai', 'gya', 'gyi', 'gone', 'liya', 'lia', 'lo', 'lijiye',
  'आ', 'आती', 'आता', 'आया', 'आयी', 'आई', 'रही', 'रहा', 'रहे', 'दे', 'देता', 'देती', 'पहुँच', 'पहुंच', 'पहुँची', 'पहुंची', 'पहुँचती', 'पहुंचती', 'गए', 'गये', 'गया', 'गई',
  'આવે', 'આવી', 'આવતો', 'આવતી', 'આવતું', 'આવ્યો', 'આવ્યું', 'રહ્યો', 'રહી', 'રહ્યું', 'રહ્યા', 'પહોંચે', 'પહોંચી', 'પહોંચ્યો', 'પહોંચ્યું', 'ગયા', 'ગયું',
  // Being able to: "aap sun pa rahe ho?", "sun sakte ho?", "sambhli shako cho?", "are you able to hear me?".
  'able', 'pa', 'paa', 'pate', 'paate', 'pati', 'paati', 'sakte', 'sakta', 'sakti', 'sako', 'shako', 'shakta', 'shakti',
  'पा', 'पाते', 'पाती', 'पाता', 'सकते', 'सकता', 'सकती', 'શકો', 'શકે', 'શકતા', 'શકતી',
]);
/** "My": with "voice" the question is about the person's own voice ("meri awaaz nahi aa rahi kya?"). */
const MY = wordSet(['my', 'mine', 'mera', 'meri', 'mere', 'mari', 'maro', 'maru', 'mara', 'मेरा', 'मेरी', 'मेरे', 'મારો', 'મારી', 'મારું', 'મારા']);
/** "Me", heard by the other ("can you hear me?", "aap mujhe sun rahe ho?", "tame mane sambhlo cho?"). */
const ME = wordSet(['me', 'mujhe', 'mujhko', 'muje', 'mane', 'मुझे', 'मुझको', 'મને']);
/** The mic: "mic chal raha hai?", "is the mic working?", "માઇક ચાલે છે?". */
const MIC = wordSet(['mic', 'mike', 'mics', 'microphone', 'माइक', 'मइक', 'માઇક', 'માઈક']);
/** Working, with the mic ("mic kaam kar raha hai?"). Alone only the English "working?" ("is this working?"). */
const WORKING = wordSet([
  'working', 'work', 'works', 'chal', 'chalu', 'chaalu', 'chalta', 'chalti', 'chale', 'chaale', 'kaam', 'kar', 'karta', 'karti', 'kare',
  'चल', 'चालू', 'चलता', 'काम', 'कर', 'करता', 'ચાલે', 'ચાલુ', 'કામ', 'કરે', 'કરતું',
]);
/** "Is this working?" with no mic named: the words it may hold. */
const WORKING_ASKED = wordSet(['working', 'works', 'is', 'it', 'this', 'that', 'still', 'now', 'everything']);
/** "Testing, testing", "mic testing", "hello testing 1 2 3": checking that Mitra hears. */
const TESTING = wordSet(['testing', 'test', 'टेस्टिंग', 'टेस्ट', 'ટેસ્ટિંગ', 'ટેસ્ટ']);
/** "I". */
const I = wordSet(['i', "i'm", 'im', 'main', 'mai', 'hu', 'मैं', 'हूँ', 'हूं', 'હું', 'છું']);
/** "You". */
const YOU = wordSet([
  'you', 'u', 'ya', 'aap', 'ap', 'aapko', 'apko', 'aapne', 'apne', 'tum', 'tu', 'tumhe', 'tumko', 'tumne', 'tame', 'tamne', 'tme',
  'आप', 'आपको', 'आपने', 'तुम', 'तू', 'तुम्हें', 'तुमको', 'तुमने', 'તમે', 'તમને', 'તું', 'આપ',
]);
/** "Your". */
const YOUR = wordSet([
  'your', 'yours', 'aapki', 'aapka', 'aapke', 'apki', 'apka', 'tumhari', 'tumhara', 'tumhare', 'teri', 'tera', 'tamaro', 'tamari', 'tamaru', 'tamara', 'taro', 'tari', 'taru',
  'आपकी', 'आपका', 'आपके', 'तुम्हारी', 'तुम्हारा', 'तुम्हारे', 'तेरी', 'तेरा', 'તમારો', 'તમારી', 'તમારું', 'તમારા', 'તારું', 'તારો', 'તારી', 'આપનું', 'આપનો',
]);
/** Not. Sibling lists: NEGATION_TOKENS and NO_TOKENS in lib/intents/yesno.ts. */
const NEG = wordSet([
  'not', 'no', "can't", 'cant', 'cannot', "couldn't", 'couldnt', "don't", 'dont', "didn't", 'didnt', "isn't", 'isnt', "aren't", 'nahi', 'nahin', 'nai', 'nhi', 'na', 'nathi', 'nahi',
  'नहीं', 'नही', 'ना', 'न', 'નથી', 'નહીં', 'નહિ', 'ના',
]);
/** Low, faint. */
const LOW = wordSet(['low', 'soft', 'quiet', 'faint', 'kam', 'dhimi', 'dheemi', 'dhima', 'dheema', 'dhimo', 'dhimu', 'ochho', 'ocho', 'ochhi', 'ochi', 'ochhu', 'ochu', 'कम', 'धीमी', 'धीमा', 'ઓછો', 'ઓછી', 'ઓછું', 'ધીમો', 'ધીમી', 'ધીમું']);
/** Louder. */
const LOUD = wordSet(['louder', 'loud', 'loudly', 'up', 'volume', 'zor', 'jor', 'zorse', 'jorse', 'jorthi', 'zorthi', 'motethi', 'oonchi', 'unchi', 'badhao', 'badhaiye', 'vadharo', 'ज़ोर', 'जोर', 'ऊँची', 'ऊंची', 'बढ़ाओ', 'બઢાવો', 'જોરથી', 'જોર', 'મોટેથી', 'ઊંચા', 'વધારો']);
/** Speak, say: they go with "louder" ("zor se bolo") and with a repeat. */
const SPEAK = wordSet([
  'speak', 'say', 'talk', 'tell', 'bolo', 'boliye', 'bolie', 'bol', 'bolna', 'bolte', 'bolti', 'kaho', 'kahiye', 'repeat', 'again', 'phir', 'fir', 'dobara', 'fari', 'farithi',
  'बोलो', 'बोलिए', 'बोलिये', 'बोल', 'बोलें', 'कहो', 'कहिए', 'दोबारा', 'फिर', 'બોલો', 'બોલ', 'બોલજો', 'બોલશો', 'કહો', 'ફરી', 'ફરીથી',
]);
/** Words that make "samjha" a question ("kya samjha?", "did you get that?"), not "I understood". */
const UNDERSTOOD_ASKED = wordSet(['kya', 'did', 'do', 'does', 'have', 'shu', 'su', 'क्या', 'શું']);
/** Understanding. */
const UNDERSTAND = wordSet([
  'understand', 'understood', 'understanding', 'follow', 'following', 'get', 'got', 'samjha', 'samjhe', 'samjhi', 'samjh', 'samajh', 'samaj', 'samjhaa', 'samjho',
  'samjya', 'samjyu', 'samjay', 'samjaay', 'samjayu', 'samjanu', 'samjaayu', 'samjhayu', 'samjhyu',
  'समझा', 'समझे', 'समझी', 'समझ', 'समझें', 'સમજ્યા', 'સમજાયું', 'સમજાય', 'સમજ્યું', 'સમજ્યો', 'સમજ્યાં', 'સમજ', 'સમજી',
]);
/**
 * Thanks. Sibling thank-you lists: YES_NO_FILLER_TOKENS in lib/intents/yesno.ts, DONE_TAIL_PATTERN in
 * lib/intents/papers-said.ts, NAME_FILLERS and THANKS_TAIL in lib/parsers.ts.
 */
const THANKS = wordSet([
  'thank', 'thanks', 'thankyou', 'thanku', 'thnx', 'thx', 'dhanyavad', 'dhanyavaad', 'dhanyawad', 'dhanyawaad', 'dhanyvad', 'shukriya', 'sukriya', 'shukria',
  'aabhar', 'abhar', 'aabhaar', 'meharbani', 'mehrbani',
  'धन्यवाद', 'शुक्रिया', 'आभार', 'मेहरबानी', 'थैंक', 'थैंक्स', 'थैंक्यू', 'આભાર', 'ધન્યવાદ', 'થેંક', 'થેંક્સ', 'થેન્ક્યુ', 'થેંક્યુ', 'થેન્ક', 'થેન્કયુ',
]);
/** Greetings that are also "is anyone there?". "Hi" counts only first: "do hi hain" is "only two". */
const HELLO_THERE = wordSet(['hello', 'hi', 'hey', 'hii', 'helo', 'hallo', 'hellow', 'हेलो', 'हैलो', 'हलो', 'हेल्लो', 'હેલો', 'હલો', 'હેલ્લો']);
/** Greetings. */
const GREET = wordSet(['namaste', 'namastey', 'namaskar', 'namaskaar', 'pranam', 'morning', 'evening', 'afternoon', 'नमस्ते', 'नमस्कार', 'प्रणाम', 'નમસ્તે', 'નમસ્કાર', 'પ્રણામ']);
/** There, here, gone: "are you there?", "kya aap wahan ho?", "tame tya cho?", "kahan gaye?". */
const THERE = wordSet([
  'there', 'wahan', 'vahan', 'waha', 'vaha', 'wahaan', 'vahaan', 'tya', 'tyaa', 'tyan',
  'वहाँ', 'वहां', 'ત્યાં', 'ત્યા',
]);
/** Where, and gone: "kahan gaye?", "where did you go?", "ક્યાં ગયા?". Not "where do I go?" (the office). */
const WHERE = wordSet(['where', 'kahan', 'kahaan', 'kaha', 'kidhar', 'kyan', 'kya', 'कहाँ', 'कहां', 'किधर', 'ક્યાં']);
const WENT = wordSet(['go', 'went']);
const GONE = wordSet(['gone', 'gaye', 'gaya', 'gayi', 'gai', 'gya', 'gyi', 'गए', 'गये', 'गया', 'गई', 'ગયા', 'ગયું', 'ગયાં']);
/** Mitra called by name: "Mitra?", "Form Mitra". */
const MITRA = wordSet(['mitra', 'mitraji', 'मित्र', 'મિત્ર']);
/** "Is anyone there?" in Hindi and Gujarati: "koi hai?", "koi che?". */
const SOMEONE = wordSet(['koi', 'कोई', 'કોઈ']);
/** Name. */
const NAME = wordSet(['name', 'naam', 'nam', 'naav', 'नाम', 'નામ']);
/** How. "Kem" is also "why", so it asks after the person only with "you" or "cho" ("kem cho"). */
const HOW = wordSet(['how', 'kaise', 'kaisi', 'kaisa', 'kem', 'kevu', 'kevi', 'कैसे', 'कैसी', 'कैसा', 'કેમ', 'કેવું', 'કેવી']);
/** "Kya haal hai", "majama?": how are you. */
const WELL = wordSet(['haal', 'hal', 'haalchaal', 'majama', 'majamaa', 'maja', 'majame', 'हाल', 'हालचाल', 'મજામાં', 'મજા']);
/** "Is": "koi hai?" asks whether anyone is there; "kaise hai" is not "how are you". */
const IS = wordSet(['hai', 'che', 'chhe', 'है', 'છે']);
/** The verb "to be" for "you": "kaise ho", "kem cho", "how are you". */
const BE_YOU = wordSet(['are', 'r', 'ho', 'hain', 'hai', 'cho', 'chho', 'chhe', 'che', 'हो', 'हैं', 'छो', 'છો', 'છે']);
/** Wait words. */
const WAIT = wordSet([
  'wait', 'waiting', 'hold', 'hang', 'ruko', 'rukiye', 'rukie', 'ruk', 'rukna', 'rukjao', 'rukho', 'thehro', 'thehriye', 'thobho', 'thobo', 'thobhjo', 'thobhjo', 'thobhi',
  'ubha', 'ubho', 'raah', 'rah', 'intezaar', 'intezar', 'intjar',
  'रुको', 'रुकिए', 'रुकिये', 'रुक', 'ठहरो', 'ठहरिए', 'इंतज़ार', 'इंतजार', 'થોભો', 'થોભજો', 'થોભી', 'રોકો', 'રોકાઓ', 'ઊભા', 'ઉભા', 'રાહ',
]);
/** A stretch of time: a wait only with a count before it ("one second", "ek minute"), never "second" alone (the second word). */
const SPAN = wordSet(['minute', 'minutes', 'min', 'mins', 'minit', 'second', 'seconds', 'sec', 'secs', 'moment', 'pal', 'मिनट', 'सेकंड', 'सेकेंड', 'पल', 'મિનિટ', 'સેકન્ડ', 'પળ']);
/** "A while": a wait only after "a little" ("thodi der", "thodi vaar"). "Ek vaar" is "once" ("ek vaar fari bolo"). */
const WHILE = wordSet(['der', 'vaar', 'var', 'देर', 'વાર']);
const LITTLE = wordSet(['thoda', 'thodi', 'thodu', 'thodo', 'zara', 'jara', 'थोड़ा', 'थोड़ी', 'ज़रा', 'जरा', 'થોડી', 'થોડું', 'થોડો', 'થોડા', 'જરા']);
/** A count before a span of time: "one second", "ek minute", "two minutes", "just a moment". */
const SPAN_COUNT = wordSet([
  'one', 'a', 'an', 'just', 'two', 'three', 'few', 'ek', 'do', 'teen', 'be', 'thoda', 'thodi', 'thodu', 'thodo', 'zara', 'jara', '1', '2', '3', 'एक', 'दो', 'थोड़ा', 'थोड़ी', 'ज़रा', 'जरा', 'એક', 'બે', 'થોડી', 'થોડું', 'થોડો', 'થોડા', 'જરા',
]);
/** Words that tie a span of time or a wait to what follows ("one minute walk", "ek minute ka kaam", "be minute nu", "wait list"). */
const TIED = wordSet([
  'walk', 'walking', 'drive', 'driving', 'ride', 'away', 'from', 'to', 'of', 'for', 'ago', 'late', 'early', 'before', 'after', 'later', 'distance', 'far', 'list',
  'ka', 'ki', 'ke', 'ni', 'nu', 'no', 'ma', 'maa', 'mein', 'me', 'se', 'thi', 'par', 'pe', 'pehle', 'baad', 'door', 'dur', 'pachhi', 'pahela',
  'का', 'की', 'के', 'में', 'से', 'पर', 'पहले', 'बाद', 'दूर', 'નું', 'ની', 'નો', 'માં', 'થી', 'પર', 'પહેલાં', 'પછી', 'દૂર',
]);
/** A yes or a no, as people open a sentence. */
const YES_NO = wordSet([
  'yes', 'yeah', 'yep', 'yup', 'ok', 'okay', 'haan', 'han', 'ha', 'haa', 'hanji', 'haanji', 'achha', 'accha', 'acha', 'theek', 'thik', 'no', 'nope', 'nahi', 'nahin', 'na',
  'हाँ', 'हां', 'हा', 'ठीक', 'अच्छा', 'ओके', 'नहीं', 'नही', 'ना', 'હા', 'હાં', 'હાજી', 'ઠીક', 'ઓકે', 'ના', 'નહીં', 'અચ્છા',
]);
/** Words that say nothing by themselves: question words, "is", "it", "clearly", "please", "sir", "ji", "arre". */
const FILLER = wordSet([
  'is', 'am', 'was', 'can', 'could', 'do', 'does', 'did', 'will', 'would', 'have', 'has', 'it', "it's", 'its', 'that', 'this', 'the', 'what', "what's", 'whats', 'to', 'of',
  'properly', 'clearly', 'clear', 'well', 'fine', 'good', 'doing', 'everything', 'anything', 'nothing', 'anyone', 'anybody', 'right', 'now', 'on', 'still', 'very', 'much', 'lot', 'so', 'and', 'also', 'from', 'side', 'for', 'with', 'out',
  'please', 'pls', 'plz', 'sir', 'madam', 'maam', "ma'am", 'ji', 'jee', 'yaar', 'yar', 'bhai', 'bhaiya', 'ben', 'behen', 'bahen', 'didi', 'saheb', 'sahab', 'arre', 'arey', 'oh', 'o', 'umm', 'um', 'uh', 'hmm', 'hm', 'sorry', 'form', 'mam', 'me',
  'kya', 'ke', 'ki', 'ka', 'ko', 'ne', 'se', 'shu', 'su', 'kai', 'kashu', 'kuch', 'kuchh', 'mein', 'ma', 'maa', 'hai', 'he', 'hain', 'ho', 'tha', 'thi', 'che', 'chhe', 'cho', 'chho', 'hatu',
  'barabar', 'barobar', 'saaf', 'sahi', 'achhe', 'achhi', 'achchhe', 'saru', 'sarkhu', 'baat', 'vaat', 'bahut', 'khub', 'khoob', 'bilkul', 'aur', 'ane', 'pan', 'bhi', 'to', 'toh', 'ab', 'have', 'hamna', 'abhi',
  'kahan', 'kahaan', 'kaha', 'kidhar', 'where', 'kyan', 'kya', 'idhar', 'udhar', 'karo', 'kijiye', 'karjo', 'karo', 'jao', 'jaiye', 'jaao', 'raho', 'rahiye', 'rahejo', 'raho', 'jovo', 'juo', 'jojo', 'give', 'let',
  'क्या', 'के', 'की', 'का', 'को', 'ने', 'से', 'में', 'है', 'हैं', 'हो', 'था', 'थी', 'ठीक', 'साफ़', 'साफ', 'सही', 'अच्छे', 'अच्छी', 'बात', 'बहुत', 'बिल्कुल', 'और', 'भी', 'तो', 'अब', 'अभी',
  'कहाँ', 'कहां', 'किधर', 'करो', 'कीजिए', 'जाओ', 'जाइए', 'रहो', 'रहिए', 'जी', 'सर', 'मैडम', 'प्लीज़', 'प्लीज', 'भाई', 'बहन', 'दीदी', 'अरे', 'ओ', 'कुछ', 'फॉर्म', 'फ़ॉर्म',
  'શું', 'કે', 'ને', 'નું', 'નો', 'ની', 'માં', 'છે', 'છો', 'હતું', 'બરાબર', 'સારું', 'સાફ', 'વાત', 'ખૂબ', 'બહુ', 'અને', 'પણ', 'હવે', 'હમણાં', 'ક્યાં', 'કરો', 'કરજો', 'જાઓ', 'રહો', 'જુઓ', 'જોજો',
  'જી', 'સર', 'મેડમ', 'પ્લીઝ', 'ભાઈ', 'બેન', 'અરે', 'ઓ', 'કંઈ', 'કશું', 'કાંઈ', 'સાહેબ', 'ફોર્મ',
]);

/**
 * A tag at the end that asks "right?" rather than saying "not": "awaaz aa rahi hai na?", "aap ho na?", "avaj aave che ne?",
 * "aa rahi hai ki nahi?", "aave che ke nahi?". Dropped before the words are read, so it is neither a no nor "can't hear".
 */
const TAG = wordSet(['na', 'naa', 'ne', 'ना', 'ને', 'ના']);
/** The "na" that softens a wait ("ruko na", "ek minute na bhai"): it belongs to the opener, not to what follows. */
const SOFT_TAG = wordSet(['na', 'naa', 'ना', 'ના']);
/** "Bilkul na", "एकदम ना": not at all. The "na" after these is the no itself. */
const NOT_AT_ALL = wordSet(['bilkul', 'ekdam', 'ekdum', 'kabhi', 'बिल्कुल', 'बिलकुल', 'एकदम', 'कभी', 'બિલકુલ', 'એકદમ', 'ક્યારેય']);
const OR = wordSet(['ke', 'ki', 'ya', 'or', 'कि', 'की', 'के', 'या', 'કે']);
const OR_NOT = wordSet(['nahi', 'nahin', 'nai', 'nhi', 'not', 'nathi', 'na', 'नहीं', 'नही', 'ना', 'નથી', 'નહીં', 'નહિ', 'ના']);
/** Words of address that may follow the tag: "aap ho na ji?", "awaaz aa rahi hai na bhai?". */
const ADDRESS = wordSet(['ji', 'jee', 'yaar', 'yar', 'bhai', 'bhaiya', 'ben', 'behen', 'bahen', 'didi', 'sir', 'madam', 'maam', 'saheb', 'sahab', 'जी', 'भाई', 'बहन', 'दीदी', 'सर', 'मैडम', 'જી', 'ભાઈ', 'બેન', 'સર', 'મેડમ', 'સાહેબ']);
/**
 * "એક મિનિટ, ના", "ruko, na": a "na" after a pause (a comma or a stop), with no "?" after it, is the no itself, not the
 * "right?" tag ("ना" and "ના" both).
 */
const PAUSED_NA = /[,;:.।\-–—]\s*(?:na|naa|ना|ના)(?:\s+(?:ji|jee|bhai|sir|जी|भाई|सर|જી|ભાઈ|સર))*\s*[.!।]*\s*$/iu;
const pausedNa = (text?: string): boolean => !!text && PAUSED_NA.test(text.normalize('NFC'));
/** The words without the tag at the end; `text`, the sentence they came from, tells a tag from a "na" said after a pause. */
export function untagged(toks: string[], text?: string): string[] {
  let end = toks.length;
  while (end > 1 && ADDRESS.has(toks[end - 1])) end--;
  const rest = toks.slice(end);
  if (end > 2 && OR.has(toks[end - 2]) && OR_NOT.has(toks[end - 1])) return [...toks.slice(0, end - 2), ...rest];
  if (end > 1 && TAG.has(toks[end - 1]) && !NOT_AT_ALL.has(toks[end - 2]) && !pausedNa(text)) return [...toks.slice(0, end - 1), ...rest];
  return toks;
}

const CLASSES = [VOICE, HEAR, COMING, MY, ME, MIC, WORKING, TESTING, I, YOU, YOUR, NEG, LOW, LOUD, SPEAK, UNDERSTAND, THANKS, HELLO_THERE, GREET, THERE, WHERE, GONE, WENT, MITRA, SOMEONE, NAME, HOW, WELL, BE_YOU, WAIT, SPAN, WHILE, LITTLE, SPAN_COUNT, YES_NO, FILLER];
const known = (tk: string): boolean => CLASSES.some((c) => c.has(tk));

/** What a check-in sentence held. */
export interface CheckIn {
  id: CheckInId;
  /** A yes or no word was said with it ("haan, sun rahe ho?"). */
  polar: boolean;
  /** Only thanks or a greeting: courtesy, which gives way to an answer said with it. */
  courtesy: boolean;
}

/**
 * The check-in a sentence is, by its words, or null. Every word must be one of the words above; the first rule that fits
 * decides, most specific first (wait, can't hear, can you hear me, did you understand, your name, how are you, are you
 * there, a greeting, thanks). `nameField`: a name is asked for or read back, where "Mitra" alone may be the name itself.
 */
export function checkInOf(text: string, opts: { nameField?: boolean } = {}): CheckIn | null {
  const all = checkInTokens(text);
  // "Too" only before a low, soft or loud word ("listen, too soft", "too loud") or after "you" ("thank you, you too"):
  // "too much wait" is a complaint, not a wait.
  const too = (i: number) => all[i] === 'too' && (LOW.has(all[i + 1] ?? '') || LOUD.has(all[i + 1] ?? '') || YOU.has(all[i - 1] ?? ''));
  if (!all.length || all.length > 12 || !all.every((tk, i) => known(tk) || too(i))) return null;
  const toks = untagged(all, text);
  const has = (set: Set<string>) => toks.some((tk) => set.has(tk));
  const asked = /[?？]/.test(text);
  const polar = has(YES_NO);
  const hit = (id: CheckInId, courtesy = false): CheckIn => ({ id, polar, courtesy });

  // "Wait", "hold on", "ruko", "ek minute", "થોભો", "one second" (never "second" alone: the second word of a name).
  // Not a span tied to what follows: "ek minute ka kaam hai" (a minute's work), "one minute walk", "be minute no kaam". A no
  // with nothing after it but address words or more noes is said with the wait, not tied ("ek minute, no", "one second no
  // ji", "ek minute no no"): it is no Gujarati "no".
  const tied = (j: number) => TIED.has(toks[j] ?? '') && !((YES_NO.has(toks[j]) || NEG.has(toks[j])) && toks.slice(j + 1).every((tk) => ADDRESS.has(tk) || FILLER.has(tk) || YES_NO.has(tk) || NEG.has(tk)));
  const span = toks.some((tk, i) => i > 0 && !tied(i + 1) && ((SPAN.has(tk) && (SPAN_COUNT.has(toks[i - 1]) || WAIT.has(toks[i - 1]))) || (WHILE.has(tk) && LITTLE.has(toks[i - 1]))));
  if (has(WAIT) || span) return hit('wait');
  // "Too loud": turn it down, for which there is no line. Left to the usual rules and the model, as "too" alone may be.
  if (toks.some((tk, i) => tk === 'too' && LOUD.has(toks[i + 1] ?? ''))) return null;

  // "Testing, testing", "mic testing 1 2 3"; "mic chal raha hai?", "is the mic working?", "is this working?" (said, so heard).
  // "Mic nahi chal raha" is a trouble to look into, not a check-in: left to the usual rules and the model.
  if (has(TESTING)) return hit('hear_me');
  if (has(MIC)) {
    // "Mike" alone where a name is asked may be the name, as "Mitra" may: there it is left to the read-back.
    if (opts.nameField && toks.every((tk) => MIC.has(tk) || FILLER.has(tk))) return null;
    return has(NEG) ? null : hit('hear_me');
  }
  if (asked && toks.every((tk) => WORKING_ASKED.has(tk)) && has(WORKING)) return hit('hear_me');

  const voice = has(VOICE);
  const hearing = toks.some((tk) => HEAR.has(tk));
  // "Speak louder", "zor se bolo", "volume", "awaaz kam hai", "I can't hear you", "awaaz nahi aa rahi", "kai sambhlatu nathi".
  if (has(LOUD) && (voice || hearing || has(SPEAK) || toks.every((tk) => LOUD.has(tk) || FILLER.has(tk) || YES_NO.has(tk)))) return hit('cant_hear');
  if (voice || hearing) {
    // About the person's own voice ("meri awaaz (nahi) aa rahi kya?"), or "you" hearing "me" ("can't you hear me?").
    if ((has(MY) && voice) || (has(YOU) && hearing && has(ME))) return hit('hear_me');
    // "Suno", "listen", "સાંભળો" alone call for attention; "sun rahe ho?", "સાંભળો છો?" ask whether Mitra hears.
    const attention = toks.filter((tk) => HEAR.has(tk)).every((tk) => ATTENTION.has(tk));
    // "Listen, no", "suno nahi", "sunie, nahi hai": a call for attention, then a no that answers. Not "I can't hear you".
    // "Listen, too soft", "suno, dheemi hai" are: turn up the volume.
    if (attention && !voice && !has(ME) && !has(COMING) && has(NEG) && !has(LOW)) return null;
    if (has(NEG) || has(LOW)) return hit('cant_hear');
    if (attention && !voice && !has(YOU) && !has(BE_YOU) && !has(ME)) return hit('are_you_there');
    return hit('hear_me');
  }

  // "Samjha?", "samajh aaya?", "did you get that?", "aap samjhe?": a question, so not "samajh gaya" (I understood) or "got it".
  const questionCue = asked || has(UNDERSTOOD_ASKED) || has(YOU);
  // "Aapko samajh nahi aaya?" (didn't you understand?) asks Mitra too; "samajh nahi aaya" alone is the person's (notUnderstood).
  if (has(UNDERSTAND) && questionCue && (!has(NEG) || has(YOU))) return hit('understood');
  // "What is your name?", "aapka naam kya hai?", "tamaru naam shu che?".
  if (has(NAME) && has(YOUR)) return hit('your_name');
  // "How are you?", "aap kaise ho?", "kem cho?", "kya haal hai?", "majama?".
  if ((has(HOW) && (has(YOU) || toks.some((tk) => BE_YOU.has(tk) && !IS.has(tk)))) || has(WELL)) return hit('how_are_you');
  // "Are you there?", "kya aap wahan ho?", "koi hai?", "Mitra?", "hello?", "aap ho?", "tame cho?".
  if (has(THERE) || (has(WHERE) && (has(GONE) || (has(WENT) && has(YOU)))) || (has(SOMEONE) && !has(NEG) && has(IS))) return hit('are_you_there');
  if (has(MITRA)) {
    // At a name, "Mitra" alone may be the name: it is a check-in there only with words that ask ("Mitra, are you there?").
    const others = toks.filter((tk) => !MITRA.has(tk) && !FILLER.has(tk));
    if (opts.nameField && !others.length) return null;
    return hit('are_you_there');
  }
  if (HELLO_THERE.has(toks[0]) || toks.slice(1).some((tk) => HELLO_THERE.has(tk) && tk !== 'hi')) return hit('are_you_there', true);
  if (has(YOU) && toks.every((tk) => YOU.has(tk) || BE_YOU.has(tk) || FILLER.has(tk)) && toks.some((tk) => BE_YOU.has(tk))) return hit('are_you_there');
  if (has(GREET)) return hit('hello', true);
  if (has(THANKS)) return hit('thanks', true);
  return null;
}

/**
 * The check-in to answer, or null. A yes or no said with thanks or a greeting is an answer ("yes, thank you"): null, so the
 * usual rules take the yes. With any other check-in the check-in is answered and the yes or no is not taken.
 */
export function checkIn(text: string, opts: { nameField?: boolean } = {}): CheckInId | null {
  const c = checkInOf(text, opts);
  return !c || (c.polar && c.courtesy) ? null : c.id;
}

/**
 * "I didn't understand", "samajh nahi aaya", "સમજાયું નહીં", "समझ नहीं आया", "didn't get that": the person did not follow
 * Mitra, so she says the question again (the repeat command). Never a "no": at a rule question that would fail the rule.
 * Asked of Mitra ("aapko samajh nahi aaya?") it is a check-in, not this.
 */
export function notUnderstood(text: string): boolean {
  const toks = checkInTokens(text);
  if (!toks.length || toks.length > 8 || !toks.every(known)) return false;
  const has = (set: Set<string>) => toks.some((tk) => set.has(tk));
  return has(UNDERSTAND) && has(NEG) && !has(YOU) && !has(VOICE) && !toks.some((tk) => HEAR.has(tk));
}

/** Words of hearing, the voice or the mic that also say other things: "sun" (a word and a name), "Mike", "a court hearing". */
const NOT_ONLY_HEARING = wordSet(['sun', 'sunn', 'suna', 'suni', 'sune', 'mike', 'voice', 'hearing', 'heard', 'sound', 'audio']);
/**
 * Words that only ever speak of hearing, the voice or the mic: "awaaz", "avaj", "hear", "sunai", "sambhlay", "mic". Not
 * "sun", "suna" (a word and a name), "Mike" (a name), "voice" ("voice training course"), "hearing" ("a court hearing"),
 * "sound", or the "suno"/"listen" that opens a sentence ("sunie, sab hai").
 */
const HEARING_ONLY = new Set([...VOICE, ...HEAR, ...MIC].filter((w) => !ATTENTION.has(w) && !NOT_ONLY_HEARING.has(w)));

/**
 * The sentence speaks of hearing, the voice or the mic. Such a sentence that is not a whole check-in ("aap sun pa rahe
 * ho bhai?", "mic mein kuch problem hai?") is no answer either: its "hai" or "che" is not "I have them" or "yes", and it
 * is not a name. lib/intents/ leaves it to the model, or offline to "I didn't catch that", with nothing changed.
 */
export function aboutHearing(text: string): boolean {
  return checkInTokens(text).some((tk) => HEARING_ONLY.has(tk));
}

/** No words that may be said with a check-in ("no wait", "nahi ruko"). */
const NO_WORDS = wordSet(['no', 'nope', 'nahi', 'nahin', 'nai', 'nhi', 'na', 'nathi', 'नहीं', 'नही', 'ना', 'ના', 'નહીં', 'નહિ', 'નથી']);
/** The no word said with a check-in, or null: "no wait", "nahi ruko" at a read-back or the review is that no (lib/intents/). */
export function noWord(text: string): string | null {
  // "Ruko na", "ek minute na bhai, ek second", "થોભો ના": a "na" at the end, or straight after a wait word, softens the wait
  // ("please"); it is no no.
  const toks = untagged(checkInTokens(text), text);
  // After a pause ("ek minute, na") the "na" at the end is the no.
  const last = (i: number) => toks.slice(i + 1).every((tk) => ADDRESS.has(tk));
  const soft = (i: number) => SOFT_TAG.has(toks[i]) && i > 0 && (WAIT.has(toks[i - 1]) || SPAN.has(toks[i - 1]) || WHILE.has(toks[i - 1])) && !(last(i) && pausedNa(text));
  return toks.find((tk, i) => NO_WORDS.has(tk) && !soft(i)) ?? null;
}

/** Wait words that also say other things: "waiting for admission", "I hold a ration card", "main rah raha hoon". */
const WAITS_WITH_MORE = wordSet(['waiting', 'hold', 'hang', 'rah', 'raah']);
/**
 * Where a wait or a call to Mitra that opens a sentence ends: on its own word ("wait", "hold on", "ek minute", "Mitra ji").
 * Not on words that also say other things: "waiting for admission", "I hold a ration card", "hold my aadhaar", "main rah
 * raha hoon" ("hold on" and "hang on" end on "on").
 */
const OPENER_END = new Set([...WAIT, ...SPAN, ...WHILE, ...MITRA, ...ATTENTION, ...ADDRESS, 'on'].filter((w) => !WAITS_WITH_MORE.has(w)));

/**
 * What follows a "wait" or a call to Mitra that opens a longer sentence: "wait, change the name" gives "change the name",
 * "ek minute naam galat hai" gives "naam galat hai", "hold on, the spelling is wrong", "one second, it is Rudra", "Mitra,
 * naam Rudra Patel hai", "sunie, aadhaar nahi hai" (a call to Mitra only with a comma or a stop after it). Null when nothing
 * opens it so, or nothing follows. Such an opener is how
 * people begin, not a request: no "take your time", no pause, no "I'm here"; the rest is read as it is. A wait at the end,
 * after an answer ("Rudra Patel, ek minute"), or said alone, is a wait. A yes or no said with the wait goes with it ("ok
 * wait, change the name", "no wait, it's Rudra": the rest says what is meant). At a name, "Mitra" first may be the name
 * itself (`nameField`).
 */
export function waitOpener(text: string, opts: { nameField?: boolean } = {}): string | null {
  if (checkInOf(text, opts)) return null;
  const words = [...text.matchAll(/[\p{L}\p{N}\p{M}'’]+/gu)];
  for (let k = Math.min(4, words.length - 1); k >= 1; k--) {
    const last = words[k - 1];
    if (!OPENER_END.has(checkInTokens(last[0])[0] ?? '')) continue;
    const head = text.slice(0, (last.index ?? 0) + last[0].length);
    const c = checkInOf(head, opts);
    if (!c || c.courtesy || (c.id !== 'wait' && (c.id !== 'are_you_there' || c.polar))) continue;
    // "Ruko na, naam galat hai", "ek minute na bhai, ...": the softening "na" (and "ji", "bhai") said straight after the
    // wait is part of it. After a pause ("ruko, na, ...") a "na" is the no of what follows.
    let end = head.length;
    if (c.id === 'wait') {
      let j = k;
      if (j < words.length && SOFT_TAG.has(checkInTokens(words[j][0])[0] ?? '') && /^\s+$/u.test(text.slice(end, words[j].index))) {
        end = (words[j].index ?? 0) + words[j][0].length;
        for (j++; j < words.length && ADDRESS.has(checkInTokens(words[j][0])[0] ?? '') && /^\s+$/u.test(text.slice(end, words[j].index)); j++) end = (words[j].index ?? 0) + words[j][0].length;
      }
    }
    const gap = /^[\s,.;:!?।\-–—]+/u.exec(text.slice(end))?.[0] ?? '';
    const paused = /[,.;:!?।\-–—]/u.test(gap);
    // A call to Mitra opens a sentence only with a pause after it ("Mitra, ..."): "Mitra Nagar" is a place, "Mitra Patel" a name.
    if (c.id === 'are_you_there' && !paused) continue;
    const rest = text.slice(end + gap.length).trim();
    // "One minute walk from the station", "ek minute ka kaam", "wait list": with no pause, a word that ties the wait words to
    // what follows makes them part of what is said, not an opener.
    if (c.id === 'wait' && !paused && TIED.has(checkInTokens(rest)[0] ?? '')) continue;
    return rest && checkInTokens(rest).length ? rest : null;
  }
  return null;
}
