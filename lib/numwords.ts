/**
 * Numbers said in words, for two parsers in lib/parsers.ts, each with its own map and its own rule for ambiguous words:
 * - Dates (parseDate, and correctDate in lib/corrections.ts, through wordsToDigits): "Pandar August, two thousand
 *   nineteen", "પંદર ઓગસ્ટ બે હજાર ઓગણીસ", "पंद्रह अगस्त दो हज़ार उन्नीस", "nineteen ninety five". The map NUMBERS holds
 *   the cardinals 1 to 99 in English, Hindi and Gujarati script (the full irregular tables HI, GU, EN_*), the common Latin
 *   spellings in LATIN, a few day forms ("fifteenth", "पहली"); MULTIPLIER holds hundred and thousand. A word in
 *   AMBIGUOUS is a number only next to another number or a month name.
 * - Amounts (parseAmount, through amountNumber and isAmbiguousNumber): the map AMOUNT_NUMBERS holds the same script
 *   tables, every number 1 to 99 in Latin letters in Hindi (HI_LATIN) and Gujarati (GU_LATIN), and LATIN. A word in
 *   AMBIGUOUS, or any Latin word of three letters or fewer, is a number only beside another part of the amount.
 *   The multipliers of an amount, up to crore, are MULTIPLIERS in lib/parsers.ts.
 * Plain code, no model.
 */

const HI = [
  '', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस',
  'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस', 'बीस',
  'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस', 'अट्ठाईस', 'उनतीस', 'तीस',
  'इकतीस', 'बत्तीस', 'तैंतीस', 'चौंतीस', 'पैंतीस', 'छत्तीस', 'सैंतीस', 'अड़तीस', 'उनतालीस', 'चालीस',
  'इकतालीस', 'बयालीस', 'तैंतालीस', 'चवालीस', 'पैंतालीस', 'छियालीस', 'सैंतालीस', 'अड़तालीस', 'उनचास', 'पचास',
  'इक्यावन', 'बावन', 'तिरपन', 'चौवन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन', 'उनसठ', 'साठ',
  'इकसठ', 'बासठ', 'तिरसठ', 'चौंसठ', 'पैंसठ', 'छियासठ', 'सड़सठ', 'अड़सठ', 'उनहत्तर', 'सत्तर',
  'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उन्यासी', 'अस्सी',
  'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी', 'नब्बे',
  'इक्यानवे', 'बानवे', 'तिरानवे', 'चौरानवे', 'पचानवे', 'छियानवे', 'सत्तानवे', 'अट्ठानवे', 'निन्यानवे',
];

const GU = [
  '', 'એક', 'બે', 'ત્રણ', 'ચાર', 'પાંચ', 'છ', 'સાત', 'આઠ', 'નવ', 'દસ',
  'અગિયાર', 'બાર', 'તેર', 'ચૌદ', 'પંદર', 'સોળ', 'સત્તર', 'અઢાર', 'ઓગણીસ', 'વીસ',
  'એકવીસ', 'બાવીસ', 'તેવીસ', 'ચોવીસ', 'પચ્ચીસ', 'છવ્વીસ', 'સત્તાવીસ', 'અઠ્ઠાવીસ', 'ઓગણત્રીસ', 'ત્રીસ',
  'એકત્રીસ', 'બત્રીસ', 'તેત્રીસ', 'ચોત્રીસ', 'પાંત્રીસ', 'છત્રીસ', 'સાડત્રીસ', 'આડત્રીસ', 'ઓગણચાલીસ', 'ચાલીસ',
  'એકતાલીસ', 'બેતાલીસ', 'તેતાલીસ', 'ચુંમાલીસ', 'પિસ્તાલીસ', 'છેતાલીસ', 'સુડતાલીસ', 'અડતાલીસ', 'ઓગણપચાસ', 'પચાસ',
  'એકાવન', 'બાવન', 'ત્રેપન', 'ચોપન', 'પંચાવન', 'છપ્પન', 'સત્તાવન', 'અઠ્ઠાવન', 'ઓગણસાઠ', 'સાઠ',
  'એકસઠ', 'બાસઠ', 'ત્રેસઠ', 'ચોસઠ', 'પાંસઠ', 'છાસઠ', 'સડસઠ', 'અડસઠ', 'ઓગણસિત્તેર', 'સિત્તેર',
  'એકોતેર', 'બોતેર', 'તોતેર', 'ચુમોતેર', 'પંચોતેર', 'છોતેર', 'સિત્યોતેર', 'ઇઠ્ઠોતેર', 'ઓગણએંસી', 'એંસી',
  'એક્યાસી', 'બ્યાસી', 'ત્યાસી', 'ચોર્યાસી', 'પંચાસી', 'છ્યાસી', 'સિત્યાસી', 'ઈઠ્યાસી', 'નેવ્યાસી', 'નેવું',
  'એકાણું', 'બાણું', 'ત્રાણું', 'ચોરાણું', 'પંચાણું', 'છન્નું', 'સત્તાણું', 'અઠ્ઠાણું', 'નવ્વાણું',
];

const EN_ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const EN_ORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth'];

/**
 * Hindi and Gujarati numbers as people type or speech recognition writes them in Latin letters: days, tens and year
 * endings. For dates (NUMBERS); amounts take them too (AMOUNT_NUMBERS), all but the day forms "pehli", "pahli", "paheli".
 */
const LATIN: Record<string, number> = {
  ek: 1, do: 2, teen: 3, tin: 3, char: 4, chaar: 4, panch: 5, paanch: 5, chhe: 6, chhah: 6, chha: 6, saat: 7, sat: 7, aath: 8, ath: 8, nau: 9, nav: 9, das: 10, dus: 10,
  gyarah: 11, gyaarah: 11, giyarah: 11, agiyar: 11, barah: 12, baarah: 12, bar: 12, terah: 13, ter: 13, chaudah: 14, chaudha: 14, chaud: 14,
  pandrah: 15, pandra: 15, pandar: 15, pandhra: 15, solah: 16, sola: 16, sol: 16, satrah: 17, satra: 17, atharah: 18, athara: 18, attharah: 18, adhar: 18, adhaar: 18,
  unnis: 19, unnees: 19, unees: 19, unis: 19, ognis: 19, oganis: 19, oganees: 19, bees: 20, bis: 20, vis: 20, vees: 20,
  ikkis: 21, ikkees: 21, ekvis: 21, bais: 22, baees: 22, bavis: 22, teis: 23, tevis: 23, chaubis: 24, chobis: 24, chovis: 24, pachchis: 25, pachis: 25, pacchis: 25,
  chhabbis: 26, chabbis: 26, chhavvis: 26, sattais: 27, sattavis: 27, atthais: 28, athais: 28, aththavis: 28, athavis: 28, untis: 29, ogantris: 29,
  tees: 30, tis: 30, tris: 30, ikattis: 31, iktis: 31, ekatris: 31,
  chalis: 40, chaalis: 40, pachas: 50, pachaas: 50, saath: 60, sath: 60, assi: 80, ainsi: 80, nabbe: 90, nevu: 90,
  ikyasi: 81, bayasi: 82, tirasi: 83, chaurasi: 84, pachasi: 85, chhiyasi: 86, sattasi: 87, atthasi: 88, navasi: 89,
  ikyanve: 91, banve: 92, tiranve: 93, chauranve: 94, pachanve: 95, pachaanve: 95, panchanu: 95, chhiyanve: 96, sattanve: 97, atthanve: 98, ninyanve: 99, navvanu: 99,
  pehli: 1, pahli: 1, paheli: 1,
};

/**
 * Words that mean something else too ("do", "be", "one", "sat"). In a date (wordsToDigits): a number only next to another
 * number or a month name. In an amount (isAmbiguousNumber): only beside another part of the amount.
 */
const AMBIGUOUS = new Set([
  'one', 'first', 'second', 'do', 'be', 'teen', 'tin', 'char', 'chha', 'sat', 'ath', 'nau', 'nav', 'das', 'bar', 'ter', 'sol', 'bees', 'bis', 'vis', 'tis',
  'saath', 'sath', 'sola', 'chhe', 'pehli', 'pahli', 'paheli', 'so', 'છ', 'બાર',
]);

/** Every number word a date may hold, for wordsToDigits and isNumberWord. */
const NUMBERS = new Map<string, number>();
const add = (w: string, n: number) => NUMBERS.set(w.normalize('NFC').toLowerCase(), n);
HI.forEach((w, n) => w && add(w, n));
GU.forEach((w, n) => w && add(w, n));
EN_ONES.forEach((w, n) => add(w, n));
EN_TENS.forEach((w, n) => w && add(w, n * 10));
EN_ORD.forEach((w, n) => w && add(w, n));
for (const [w, n] of Object.entries(LATIN)) add(w, n);
// Spellings that differ only in a nasal mark or a dot below.
for (const [w, n] of [['पांच', 5], ['छः', 6], ['छे', 6], ['पन्द्रह', 15], ['अठाईस', 28], ['पहली', 1], ['પહેલી', 1], ['ઓગણીશ', 19]] as const) add(w, n);
add('thirtieth', 30);

/** Multipliers in a date ("two thousand", "do hazaar"). Amounts have their own, up to crore: MULTIPLIERS in lib/parsers.ts. */
const MULTIPLIER = new Map<string, number>(
  [['hundred', 100], ['sau', 100], ['so', 100], ['सौ', 100], ['સો', 100], ['thousand', 1000], ['hazaar', 1000], ['hazar', 1000], ['hajar', 1000], ['hajaar', 1000], ['हज़ार', 1000], ['हजार', 1000], ['હજાર', 1000]].map(
    ([w, n]) => [String(w).normalize('NFC'), Number(n)],
  ),
);
/** "two thousand and nineteen" */
const JOINERS = new Set(['and']);

/** True for a word that can be part of a date's number said in words (the fast path, lib/turn/route.ts, counts these as part of a value). */
export function isNumberWord(token: string): boolean {
  const t = token.normalize('NFC').toLowerCase();
  return NUMBERS.has(t) || MULTIPLIER.has(t) || JOINERS.has(t);
}

type Item = { kind: 'num'; n: number; unit: boolean } | { kind: 'mult'; n: number };

/** Numbers from one run of number words: "do hazaar unnis" -> [2019], "pandrah do hazaar unnis" -> [15, 2019], "twenty nineteen" -> [2019]. */
function readRun(items: Item[]): number[] {
  const out: { n: number; plain: boolean }[] = [];
  let total = 0;
  let cur = 0;
  let open = false;
  let afterMult = false;
  let plain = true;
  const flush = () => {
    if (open) out.push({ n: total + cur, plain });
    total = 0;
    cur = 0;
    open = false;
    afterMult = false;
    plain = true;
  };
  for (const it of items) {
    if (it.kind === 'mult') {
      if (it.n === 100) cur = (cur || 1) * 100;
      else {
        total += (cur || 1) * it.n;
        cur = 0;
      }
      open = true;
      afterMult = true;
      plain = false;
    } else if (!open) {
      cur = it.n;
      open = true;
    } else if (afterMult) {
      cur += it.n;
      afterMult = false;
    } else {
      flush();
      cur = it.n;
      open = true;
    }
  }
  flush();
  // A year said as two numbers: "twenty nineteen", "nineteen ninety five". Paired from the end, so the day before it stays.
  const nums: number[] = [];
  for (let i = out.length - 1; i >= 0; i--) {
    const a = out[i - 1];
    const b = out[i];
    if (a && a.plain && b.plain && (a.n === 19 || a.n === 20) && b.n >= 0 && b.n <= 99) {
      nums.unshift(a.n * 100 + b.n);
      i--;
    } else nums.unshift(b.n);
  }
  return nums;
}

/**
 * The text with every number said in words written as digits; other words are kept, separated by spaces.
 * "Pandar August, two thousand nineteen" -> "15 august 2019". `isMonth` tells which words are month names, so a lone
 * ambiguous word next to a month ("do August") still counts.
 */
export function wordsToDigits(text: string, isMonth: (token: string) => boolean = () => false): string {
  const toks = text
    .normalize('NFC')
    .toLowerCase()
    .replace(/([\p{L}\p{M}])(?=\d)/gu, '$1 ')
    .replace(/(\d)(?=\p{L})/gu, '$1 ')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
  const raw = (t: string | undefined) => !!t && (NUMBERS.has(t) || MULTIPLIER.has(t) || /^\p{Nd}+$/u.test(t));
  const numeric = toks.map((t, i) => {
    if (!NUMBERS.has(t) && !MULTIPLIER.has(t)) return false;
    if (!AMBIGUOUS.has(t)) return true;
    // "first of May": a day word, "of", then the month.
    const near = [toks[i - 1], toks[i + 1], ...(toks[i + 1] === 'of' ? [toks[i + 2]] : [])];
    return near.some((x) => (raw(x) && !AMBIGUOUS.has(x!)) || (!!x && isMonth(x)));
  });
  const out: string[] = [];
  let run: Item[] = [];
  const end = () => {
    if (run.length) out.push(...readRun(run).map(String));
    run = [];
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (numeric[i]) {
      const m = MULTIPLIER.get(t);
      if (m !== undefined) run.push({ kind: 'mult', n: m });
      else {
        const n = NUMBERS.get(t)!;
        const last = run[run.length - 1];
        // English compounds: "twenty one", "twenty-first".
        if (last && last.kind === 'num' && last.n >= 20 && last.n % 10 === 0 && last.n < 100 && n >= 1 && n <= 9 && /^[a-z]+$/.test(t)) last.n += n;
        else run.push({ kind: 'num', n, unit: n < 10 });
      }
    } else if (JOINERS.has(t) && run.some((x) => x.kind === 'mult') && numeric[i + 1]) {
      continue;
    } else {
      end();
      out.push(t);
    }
  }
  end();
  return out.join(' ');
}

/* ---- amounts: every number word 1 to 99 (parseAmount in lib/parsers.ts adds the fractions and multipliers) ---- */

/** Hindi numbers 1 to 99 in Latin letters, as typed or written by speech recognition; spellings of one number split by "|". */
const HI_LATIN = [
  '', 'ek', 'do', 'teen|tin', 'char|chaar', 'paanch|panch', 'chhah|chhe|chheh|chah|chhai', 'saat|sat', 'aath|ath', 'nau', 'das|dus',
  'gyarah|gyaarah|giyarah|gyara', 'barah|baarah|bara', 'terah|tera', 'chaudah|chaudha|chauda', 'pandrah|pandra|pandhra', 'solah|sola', 'satrah|satra|sattrah', 'atharah|athara|attharah|athaarah', 'unnis|unnees|unees|unis', 'bees|bis',
  'ikkis|ikkees', 'bais|baees|baais', 'teis|teees|teyis', 'chaubis|chaubees|chobis', 'pachchis|pachis|pacchis|pachees|pachchees', 'chhabbis|chabbis|chhabbees', 'sattais|sattaees|sattaais', 'atthais|athais|atthaees|athaees', 'untis|untees|unatees', 'tees|tis',
  'ikattis|iktis|ikatees|iktees|ikattees', 'battis|battees', 'taintis|taintees|tetis|tentis', 'chauntis|chauntees|chautis|chautees', 'paintis|paintees|pentis|pentees', 'chhattis|chhattees|chattis|chattees', 'saintis|saintees|sentis', 'adtis|adtees|artis|artees|adatis', 'untalis|untaalees|untalees|unchalis', 'chalis|chaalis|chalees|chaalees',
  'iktalis|iktaalees|iktalees|ektalis', 'bayalis|byalis|bayaalees|bayalees|beyalis', 'taintalis|taintaalees|tetalis|tentalis', 'chavalis|chauvalis|chawalis|chawaalees|chaualis', 'paintalis|paintaalees|pentalis|pentalees', 'chhiyalis|chhiyaalees|chiyalis', 'saintalis|saintaalees|sentalis', 'adtalis|adtaalees|artalis|artalees', 'unchas|unchaas', 'pachas|pachaas',
  'ikyavan|ikyaavan|ekyavan|ikkyavan', 'bavan|baavan', 'tirpan|tirepan|tirapan', 'chauvan|chauwan|chauvvan|chawan', 'pachpan', 'chhappan|chappan', 'sattavan|sattaavan', 'atthavan|athavan|athaavan|atthaavan', 'unsath|unsaath', 'saath|sath',
  'iksath|iksaath|eksath', 'basath|baasath', 'tirsath|tirasath|tiresath', 'chaunsath|chausath|chausaath', 'painsath|pensath|painsaath', 'chhiyasath|chhiyaasath|chiyasath', 'sadsath|sarsath|sadasath', 'adsath|arsath|adasath', 'unhattar|unahattar', 'sattar',
  'ikhattar|ikahattar|ekhattar', 'bahattar|behattar', 'tihattar|tehattar', 'chauhattar|chohattar', 'pachhattar|pachattar|pachahattar', 'chhihattar|chihattar|chhiyattar', 'sathattar|satattar|satahattar', 'athhattar|athattar|athahattar', 'unasi|unyasi|unaasi', 'assi|assee|asi',
  'ikyasi|ikyaasi|ekyasi', 'bayasi|byasi|bayaasi', 'tirasi|tiraasi', 'chaurasi|chauraasi', 'pachasi|pachaasi', 'chhiyasi|chhiyaasi|chiyasi', 'sattasi|sattaasi', 'atthasi|athasi|atthaasi', 'navasi|navaasi', 'nabbe|nabbey',
  'ikyanve|ikyaanve|ekyanve', 'banve|baanve', 'tiranve|tiraanve', 'chauranve|chauraanve', 'pachanve|pachaanve', 'chhiyanve|chhiyaanve|chiyanve', 'sattanve|sattaanve', 'atthanve|athanve|atthaanve', 'ninyanve|ninyaanve|ninnyanve',
];

/** Gujarati numbers 1 to 99 in Latin letters. */
const GU_LATIN = [
  '', 'ek', 'be|bey', 'tran|tren', 'char|chaar', 'panch|paanch', 'chha|chh|chhah', 'saat|sat', 'aath|ath', 'nav', 'das|dash',
  'agiyar|agiyaar|agyar', 'bar|baar', 'ter|tair', 'chaud', 'pandar|pandara|pandra', 'sol|sod|sodh', 'sattar', 'adhar|adhaar', 'ognis|oganis|oganees|ogannis|ognees', 'vis|vees|vish',
  'ekvis|ekvees', 'bavis|bavees', 'tevis|tevees', 'chovis|chovees', 'pachis|pachchis|pachees', 'chhavvis|chhavis|chavvis', 'sattavis|sattavees', 'athavis|aththavis|atthavis|athavees', 'ogantris|ogantrees', 'tris|trees|trish',
  'ekatris|ektris|ekatrees', 'batris|batrees', 'tetris|tetrees', 'chotris|chotrees', 'pantris|paantris|pantrees', 'chhatris|chatris|chhatrees', 'sadatris|sadtris|saadatris', 'adatris|aadtris|adtris|aadatris', 'oganchalis|oganchaalis', 'chalis|chaalis|chaalees',
  'ektalis|ektaalis', 'betalis|betaalis', 'tetalis|tetaalis', 'chumalis|chummalis|chumaalis', 'pistalis|pistaalis', 'chhetalis|chhetaalis', 'sudtalis|sudtaalis', 'adtalis|adtaalis', 'oganpachas|oganpachaas', 'pachas|pachaas',
  'ekavan|ekaavan', 'bavan|baavan', 'trepan', 'chopan', 'panchavan|panchaavan', 'chhappan|chappan', 'sattavan|sattaavan', 'athavan|aththavan|atthavan', 'ogansath|ogansaath', 'sath|saath',
  'eksath|eksaath', 'basath|baasath', 'tresath|tresaath', 'chosath|chosaath', 'pansath|paansath', 'chhasath|chhaasath', 'sadsath|sadasath', 'adsath|adasath', 'ogansittar|ogansitter', 'sittar|sitter',
  'ekoter|ekotter|ikoter', 'boter|botter', 'toter|totter', 'chumoter|chumotter', 'panchoter|panchotter', 'chhoter|chhotter', 'sityoter|sittyoter|sityotter', 'ithyoter|iththoter|athhoter|ithoter', 'oganensi|ogananshi', 'ensi|ainsi|enshi',
  'ekyasi|ekyaasi', 'byasi|byaasi', 'tyasi|tyaasi', 'choryasi|choryaasi', 'panchasi|panchaasi', 'chhyasi|chhyaasi', 'sityasi|sityaasi', 'ithyasi|ithyaasi|athyasi', 'nevyasi|nevyaasi', 'nevu|nevun|nevum',
  'ekanu|ekaanu', 'banu|baanu', 'tranu|traanu', 'choranu|choraanu', 'panchanu|panchaanu', 'chhannu|channu', 'sattanu|sattaanu', 'aththanu|athanu|atthanu', 'navvanu|navaanu|navvaanu',
];

/** Other spellings in the Gujarati and Devanagari scripts ("ચાળીસ", "પચીસ", "पचीस", "छः"), by value. */
const SCRIPT_VARIANTS: [string, number][] = [
  ['पांच', 5], ['छः', 6], ['छे', 6], ['छै', 6], ['अट्ठारह', 18], ['पन्द्रह', 15], ['पचीस', 25], ['अठाईस', 28], ['इकत्तीस', 31], ['तेंतीस', 33], ['चौतीस', 34], ['उन्तालीस', 39],
  ['तेतालीस', 43], ['चौवालीस', 44], ['तिरेपन', 53], ['चव्वन', 54], ['तिरेसठ', 63], ['चौसठ', 64], ['सरसठ', 67], ['उनासी', 79],
  ['દશ', 10], ['અગિઆર', 11], ['ઓગણીશ', 19], ['વીશ', 20], ['પચીસ', 25], ['છવીસ', 26], ['અઠાવીસ', 28], ['ત્રીશ', 30], ['અડત્રીસ', 38], ['ઓગણચાળીસ', 39], ['ચાળીસ', 40],
  ['ચુમ્માલીસ', 44], ['ચુંમાળીસ', 44], ['પિસ્તાળીસ', 45], ['છેંતાલીસ', 46], ['છેતાળીસ', 46], ['સુડતાળીસ', 47], ['અડતાળીસ', 48], ['અઠાવન', 58], ['ચોંસઠ', 64], ['ઇકોતેર', 71],
  ['સીત્યોતેર', 77], ['અઠ્ઠોતેર', 78], ['ઇઠ્યાસી', 88], ['અઠ્યાસી', 88], ['છન્નુ', 96],
];

/** Every number word of an amount, for amountNumber. */
const AMOUNT_NUMBERS = new Map<string, number>();
/** Latin words that are one number in Hindi and another in Gujarati ("sattar": 70 or 17): no amount is read from them. */
const AMOUNT_CLASH = new Set<string>();
const addAmount = (w: string, n: number) => {
  const k = w.normalize('NFC').toLowerCase();
  const was = AMOUNT_NUMBERS.get(k);
  if (was !== undefined && was !== n) AMOUNT_CLASH.add(k);
  else AMOUNT_NUMBERS.set(k, n);
};
HI.forEach((w, n) => w && addAmount(w, n));
GU.forEach((w, n) => w && addAmount(w, n));
EN_ONES.forEach((w, n) => n && addAmount(w, n));
EN_TENS.forEach((w, n) => w && addAmount(w, n * 10));
for (const table of [HI_LATIN, GU_LATIN]) table.forEach((ws, n) => ws && ws.split('|').forEach((w) => addAmount(w, n)));
for (const [w, n] of SCRIPT_VARIANTS) addAmount(w, n);
for (const [w, n] of Object.entries(LATIN)) if (!/^p[ae]h/.test(w)) addAmount(w, n);

/** A number word of an amount, 1 to 99 in any of the three languages and scripts; 'clash' for a word that is two numbers. */
export function amountNumber(token: string): number | 'clash' | null {
  const k = token.normalize('NFC').toLowerCase();
  if (AMOUNT_CLASH.has(k)) return 'clash';
  return AMOUNT_NUMBERS.get(k) ?? null;
}

/**
 * Number words that mean something else too ("do", "be", "one", "so", "sat", "bar"): part of an amount only next to another
 * part of one. Every Latin word of three letters or fewer is one of them.
 */
export function isAmbiguousNumber(token: string): boolean {
  const k = token.normalize('NFC').toLowerCase();
  return AMBIGUOUS.has(k) || (/^[a-z]+$/.test(k) && k.length <= 3);
}

/** The number tables, for the tests that read every word of them (tests/understanding/amounts.test.ts). */
export const NUMBER_TABLES = { hi: HI, gu: GU, hiLatin: HI_LATIN, guLatin: GU_LATIN, enOnes: EN_ONES, enTens: EN_TENS };
