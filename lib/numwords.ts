/**
 * Numbers said in words, so a date can be said the way people say it: "Pandar August, two thousand nineteen",
 * "પંદર ઓગસ્ટ બે હજાર ઓગણીસ", "पंद्रह अगस्त दो हज़ार उन्नीस", "nineteen ninety five". Cardinals 1 to 99 in English,
 * Hindi and Gujarati (the full irregular tables), the common Latin spellings of the Hindi and Gujarati words, a few day
 * forms ("fifteenth", "पहली"), and the multipliers hundred / sau / સો and thousand / hazaar / હજાર.
 * Used by parseDate (lib/parsers.ts). Plain code, no model.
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

/** Hindi and Gujarati numbers as people type or speech recognition writes them in Latin letters: days, tens and year endings. */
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

/** Words that mean something else too ("do", "be", "one", "sat"): a number only next to another number or a month name. */
const AMBIGUOUS = new Set([
  'one', 'first', 'second', 'do', 'be', 'teen', 'tin', 'char', 'chha', 'sat', 'ath', 'nau', 'nav', 'das', 'bar', 'ter', 'sol', 'bees', 'bis', 'vis', 'tis',
  'saath', 'sath', 'sola', 'chhe', 'pehli', 'pahli', 'paheli', 'so', 'છ', 'બાર',
]);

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

const MULTIPLIER = new Map<string, number>(
  [['hundred', 100], ['sau', 100], ['so', 100], ['सौ', 100], ['સો', 100], ['thousand', 1000], ['hazaar', 1000], ['hazar', 1000], ['hajar', 1000], ['hajaar', 1000], ['हज़ार', 1000], ['हजार', 1000], ['હજાર', 1000]].map(
    ([w, n]) => [String(w).normalize('NFC'), Number(n)],
  ),
);
/** "two thousand and nineteen" */
const JOINERS = new Set(['and']);

/** True for a word that can be part of a number said in words (the fast path counts these as part of a value). */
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
