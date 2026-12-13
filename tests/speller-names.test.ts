import { describe, expect, it } from 'vitest';
import { COMMON_NAMES } from '../lib/common-names';
import { nameForms } from '../lib/parsers';
import { detectScript, gujaratiToDevanagari, hindiWordByRules, indicWordByRules, latinWordByRules, toGujarati, toLatin } from '../lib/speller';

/**
 * The names used in QA testing, each said in English, Hindi and Gujarati. Every spelling should give the other scripts'
 * usual one.
 */
const QA: [string, string, string][] = [
  ['Rudra Patel', 'रुद्र पटेल', 'રુદ્ર પટેલ'], ['Mahendra Patel', 'महेंद्र पटेल', 'મહેન્દ્ર પટેલ'], ['Rahul Shah', 'राहुल शाह', 'રાહુલ શાહ'],
  ['Pooja Shah', 'पूजा शाह', 'પૂજા શાહ'], ['Amit Desai', 'अमित देसाई', 'અમિત દેસાઈ'], ['Mahesh Joshi', 'महेश जोशी', 'મહેશ જોશી'],
  ['Pooja Mehta', 'पूजा मेहता', 'પૂજા મહેતા'], ['Kiran Desai', 'किरण देसाई', 'કિરણ દેસાઈ'], ['Suresh Parmar', 'सुरेश परमार', 'સુરેશ પરમાર'],
  ['Ramesh Shah', 'रमेश शाह', 'રમેશ શાહ'], ['Shanta Patel', 'शांता पटेल', 'શાંતા પટેલ'], ['Meena Shah', 'मीना शाह', 'મીના શાહ'],
  ['Aarav Shah', 'आरव शाह', 'આરવ શાહ'], ['Neha Trivedi', 'नेहा त्रिवेदी', 'નેહા ત્રિવેદી'], ['Kavita Bhatt', 'कविता भट्ट', 'કવિતા ભટ્ટ'],
  ['Sunita Parekh', 'सुनीता पारेख', 'સુનીતા પારેખ'], ['Geeta Rathod', 'गीता राठौड़', 'ગીતા રાઠોડ'], ['Anita Chauhan', 'अनीता चौहान', 'અનીતા ચૌહાણ'],
];

describe('names in the other script: common names in all three scripts', () => {
  it('gives the usual spelling of each name', () => {
    expect(toGujarati('Meena Shah')).toBe('મીના શાહ');
    expect(toGujarati('Pooja')).toBe('પૂજા');
    expect(toGujarati('Shanta')).toBe('શાંતા');
    expect(toGujarati('Kavita Bhatt')).toBe('કવિતા ભટ્ટ');
    expect(toGujarati('Rahul')).toBe('રાહુલ');
    expect(toLatin('पूजा मेहता')).toBe('POOJA MEHTA');
    expect(toLatin('सुरेश परमार')).toBe('SURESH PARMAR');
    expect(toLatin('भट्ट')).toBe('BHATT');
    expect(toLatin('પૂજા મહેતા')).toBe('POOJA MEHTA');
  });

  it('writes an English or Hindi name in Gujarati the usual way', () => {
    for (const [en, hi, gu] of QA) {
      expect(nameForms(en).local, en).toBe(gu);
      expect(nameForms(hi).local, hi).toBe(gu);
    }
  });

  it('reads a Hindi or Gujarati name in English without a silent a', () => {
    for (const [en, hi, gu] of QA) {
      expect(nameForms(hi).latin, hi).toBe(en.toUpperCase());
      expect(nameForms(gu).latin, gu).toBe(en.toUpperCase());
    }
  });
});

/** Common names: English, Gujarati and, where the name has a usual Hindi spelling, Hindi. */
const NAMES: [string, string, string?][] = [
  // Surnames
  ['Shah', 'શાહ', 'शाह'], ['Patel', 'પટેલ', 'पटेल'], ['Mehta', 'મહેતા', 'मेहता'], ['Parmar', 'પરમાર', 'परमार'], ['Bhatt', 'ભટ્ટ', 'भट्ट'],
  ['Desai', 'દેસાઈ', 'देसाई'], ['Joshi', 'જોશી', 'जोशी'], ['Trivedi', 'ત્રિવેદી', 'त्रिवेदी'], ['Pandya', 'પંડ્યા', 'पंड्या'],
  ['Solanki', 'સોલંકી', 'सोलंकी'], ['Chauhan', 'ચૌહાણ', 'चौहान'], ['Rathod', 'રાઠોડ', 'राठौड़'], ['Parekh', 'પારેખ', 'पारेख'],
  ['Thakkar', 'ઠક્કર', 'ठक्कर'], ['Thakor', 'ઠાકોર'], ['Modi', 'મોદી', 'मोदी'], ['Gandhi', 'ગાંધી', 'गांधी'], ['Vyas', 'વ્યાસ', 'व्यास'],
  ['Dave', 'દવે', 'दवे'], ['Raval', 'રાવલ', 'रावल'], ['Soni', 'સોની', 'सोनी'], ['Jani', 'જાની', 'जानी'], ['Doshi', 'દોશી', 'दोशी'],
  ['Sheth', 'શેઠ'], ['Kothari', 'કોઠારી', 'कोठारी'], ['Pathak', 'પાઠક', 'पाठक'], ['Chavda', 'ચાવડા'], ['Vaghela', 'વાઘેલા'],
  ['Makwana', 'મકવાણા'], ['Jadeja', 'જાડેજા'], ['Zala', 'ઝાલા', 'झाला'], ['Prajapati', 'પ્રજાપતિ', 'प्रजापति'], ['Panchal', 'પંચાલ', 'पंचाल'],
  ['Chaudhari', 'ચૌધરી', 'चौधरी'], ['Rana', 'રાણા', 'राणा'], ['Sharma', 'શર્મા', 'शर्मा'], ['Gupta', 'ગુપ્તા', 'गुप्ता'],
  ['Mishra', 'મિશ્રા', 'मिश्रा'], ['Brahmbhatt', 'બ્રહ્મભટ્ટ'], ['Amin', 'અમીન', 'अमीन'], ['Vora', 'વોરા'], ['Mistry', 'મિસ્ત્રી', 'मिस्त्री'],
  // First names
  ['Pooja', 'પૂજા', 'पूजा'], ['Meena', 'મીના', 'मीना'], ['Kavita', 'કવિતા', 'कविता'], ['Rahul', 'રાહુલ', 'राहुल'], ['Suresh', 'સુરેશ', 'सुरेश'],
  ['Ramesh', 'રમેશ', 'रमेश'], ['Mahesh', 'મહેશ', 'महेश'], ['Priya', 'પ્રિયા', 'प्रिया'], ['Neha', 'નેહા', 'नेहा'], ['Anita', 'અનીતા', 'अनीता'],
  ['Sunita', 'સુનીતા', 'सुनीता'], ['Geeta', 'ગીતા', 'गीता'], ['Rudra', 'રુદ્ર', 'रुद्र'], ['Mahendra', 'મહેન્દ્ર', 'महेंद्र'],
  ['Narendra', 'નરેન્દ્ર', 'नरेंद्र'], ['Jitendra', 'જિતેન્દ્ર', 'जितेन्द्र'], ['Aarav', 'આરવ', 'आरव'], ['Amit', 'અમિત', 'अमित'],
  ['Kiran', 'કિરણ', 'किरण'], ['Shanta', 'શાંતા', 'शांता'], ['Hiral', 'હિરલ'], ['Hetal', 'હેતલ'], ['Nisha', 'નિશા', 'निशा'],
  ['Rekha', 'રેખા', 'रेखा'], ['Kalpesh', 'કલ્પેશ', 'कल्पेश'], ['Bhavna', 'ભાવના', 'भावना'], ['Sapna', 'સપના', 'सपना'],
  ['Dharmesh', 'ધર્મેશ', 'धर्मेश'], ['Rajesh', 'રાજેશ', 'राजेश'], ['Dinesh', 'દિનેશ', 'दिनेश'], ['Mukesh', 'મુકેશ', 'मुकेश'],
  ['Hitesh', 'હિતેશ', 'हितेश'], ['Paresh', 'પરેશ', 'परेश'], ['Bharat', 'ભરત', 'भरत'], ['Vijay', 'વિજય', 'विजय'], ['Sanjay', 'સંજય', 'संजय'],
  ['Anil', 'અનિલ', 'अनिल'], ['Ashok', 'અશોક', 'अशोक'], ['Prakash', 'પ્રકાશ', 'प्रकाश'], ['Harsh', 'હર્ષ', 'हर्ष'], ['Parth', 'પાર્થ', 'पार्थ'],
  ['Krushna', 'કૃષ્ણ', 'कृष्ण'], ['Jignesh', 'જિજ્ઞેશ'], ['Kamlesh', 'કમલેશ', 'कमलेश'], ['Jagdish', 'જગદીશ', 'जगदीश'],
  ['Hasmukh', 'હસમુખ'], ['Anand', 'આનંદ', 'आनंद'], ['Arvind', 'અરવિંદ', 'अरविंद'], ['Hemant', 'હેમંત', 'हेमंत'], ['Vasant', 'વસંત', 'वसंत'],
  ['Sita', 'સીતા', 'सीता'], ['Lata', 'લતા', 'लता'], ['Asha', 'આશા', 'आशा'], ['Kavya', 'કાવ્યા', 'काव्या'], ['Riya', 'રિયા', 'रिया'],
  ['Raj', 'રાજ', 'राज'], ['Dev', 'દેવ', 'देव'], ['Om', 'ઓમ', 'ओम'], ['Shweta', 'શ્વેતા', 'श्वेता'], ['Ankit', 'અંકિત', 'अंकित'],
  ['Gaurav', 'ગૌરવ', 'गौरव'], ['Rohan', 'રોહન', 'रोहन'], ['Aditya', 'આદિત્ય', 'आदित्य'], ['Champa', 'ચંપા', 'चंपा'],
  ['Chetna', 'ચેતના', 'चेतना'], ['Pushpa', 'પુષ્પા', 'पुष्पा'], ['Vishnu', 'વિષ્ણુ', 'विष्णु'], ['Devi', 'દેવી', 'देवी'], ['Arjun', 'અર્જુન', 'अर्जुन'],
];

describe('common names, in every direction', () => {
  it('has enough names to mean something', () => {
    expect(NAMES.length).toBeGreaterThanOrEqual(40);
    expect(NAMES.filter(([, , hi]) => hi).length).toBeGreaterThanOrEqual(40);
  });

  it('writes English names in Gujarati', () => {
    for (const [en, gu] of NAMES) expect(toGujarati(en), en).toBe(gu);
  });

  it('reads Gujarati names in English', () => {
    for (const [en, gu] of NAMES) expect(toLatin(gu), gu).toBe(en.toUpperCase());
  });

  it('writes Hindi names in Gujarati and reads them in English', () => {
    for (const [en, gu, hi] of NAMES) {
      if (!hi) continue;
      expect(toGujarati(hi), hi).toBe(gu);
      expect(toLatin(hi), hi).toBe(en.toUpperCase());
    }
  });

  it('round-trips English to Gujarati to English, and Gujarati to English to Gujarati', () => {
    for (const [en, gu] of NAMES) {
      expect(toLatin(toGujarati(en)), en).toBe(en.toUpperCase());
      expect(toGujarati(toLatin(gu)), gu).toBe(gu);
    }
    for (const full of ['Pooja Mehta', 'Rudra Mahendrabhai Patel', 'Kavita Bhatt', 'Suresh Parmar', 'Meenaben Shah']) {
      expect(toLatin(toGujarati(full)), full).toBe(full.toUpperCase());
    }
  });

  it('takes the other usual English spellings of a listed name', () => {
    expect(toGujarati('Puja')).toBe('પૂજા');
    expect(toGujarati('Mina')).toBe('મીના');
    expect(toGujarati('Gita')).toBe('ગીતા');
    expect(toGujarati('Arav')).toBe('આરવ');
    expect(toGujarati('Krishna')).toBe('કૃષ્ણ');
    expect(toGujarati('Chaudhary')).toBe('ચૌધરી');
  });
});

describe('names with the -bhai and -ben endings', () => {
  const ENDED: [string, string, string][] = [
    ['Rameshbhai Patel', 'રમેશભાઈ પટેલ', 'रमेशभाई पटेल'],
    ['Mahendrabhai', 'મહેન્દ્રભાઈ', 'महेंद्रभाई'],
    ['Rajeshbhai Mehta', 'રાજેશભાઈ મહેતા', 'राजेशभाई मेहता'],
    ['Kiranben Shah', 'કિરણબેન શાહ', 'किरणबेन शाह'],
    ['Poojaben Parmar', 'પૂજાબેન પરમાર', 'पूजाबेन परमार'],
    ['Meenaben Bhatt', 'મીનાબેન ભટ્ટ', 'मीनाबेन भट्ट'],
  ];

  it('spells the name before the ending as a name of its own, in every direction', () => {
    for (const [en, gu, hi] of ENDED) {
      expect(toGujarati(en), en).toBe(gu);
      expect(toLatin(gu), gu).toBe(en.toUpperCase());
      expect(toGujarati(hi), hi).toBe(gu);
      expect(toLatin(hi), hi).toBe(en.toUpperCase());
    }
  });

  it('reads બહેન and बहन as BEN, and writes बहन as બહેન', () => {
    expect(toLatin('હીરાબહેન')).toBe('HIRABEN');
    expect(toLatin('हीराबहन')).toBe('HIRABEN');
    expect(toGujarati('हीराबहन')).toBe('હીરાબહેન');
  });
});

describe('the rules, before any list', () => {
  it('drops a silent a when reading Gujarati and Hindi, and keeps one that is said', () => {
    const cases: [string, string][] = [
      ['मेहता', 'MEHTA'], ['परमार', 'PARMAR'], ['भट्ट', 'BHATT'], ['ભટ્ટ', 'BHATT'], ['કમલેશ', 'KAMLESH'], ['ભાવના', 'BHAVNA'],
      ['જગદીશ', 'JAGDISH'], ['અરવિંદ', 'ARVIND'], ['હસમુખ', 'HASMUKH'], ['રમણલાલ', 'RAMANLAL'], ['અમરનાથ', 'AMARNATH'],
      // Kept at the end after a cluster with r, y, v, l, n or m; kept where a cluster or an anusvara comes before it.
      ['રુદ્ર', 'RUDRA'], ['આદિત્ય', 'AADITYA'], ['કૃષ્ણ', 'KRUSHNA'], ['શુક્લ', 'SHUKLA'], ['પદ્મ', 'PADMA'],
      ['કલ્પના', 'KALPANA'], ['વંદના', 'VANDANA'], ['સોલંકી', 'SOLANKI'], ['કિરણ', 'KIRAN'], ['રમેશ', 'RAMESH'],
      // Gujarati writes "eh" as "ahe" before a consonant; not before a final one.
      ['મહેતા', 'MEHTA'], ['સહેગલ', 'SEHGAL'], ['મહેશ', 'MAHESH'], ['મહેક', 'MAHEK'],
      // jñ is "gn" in names; v after sh, s, k, g or j in a cluster is w; an anusvara before p, b or m is m.
      ['જિજ્ઞેશ', 'JIGNESH'], ['ઈશ્વર', 'ISHWAR'], ['સર્વેશ', 'SARVESH'], ['અંબિકા', 'AMBIKA'],
    ];
    for (const [said, want] of cases) expect(indicWordByRules(said).toUpperCase(), said).toBe(want);
  });

  it('writes English spellings in Gujarati by rule', () => {
    const cases: [string, string][] = [
      // A final a is long, but short after "dr"; a final i is long; a final ai is ાઈ; an a before a final h is long.
      ['Meena', 'મીના'], ['Pooja', 'પૂજા'], ['Rudra', 'રુદ્ર'], ['Narendra', 'નરેન્દ્ર'], ['Joshi', 'જોશી'], ['Desai', 'દેસાઈ'], ['Shah', 'શાહ'],
      // Doubled t is retroflex; "eh" before a consonant is "ahe".
      ['Bhatt', 'ભટ્ટ'], ['Mehta', 'મહેતા'],
      // Anusvara before a consonant, a half n before a cluster with r, m before a labial.
      ['Sanjay', 'સંજય'], ['Solanki', 'સોલંકી'], ['Mahendra', 'મહેન્દ્ર'], ['Champa', 'ચંપા'],
      // Clusters that Gujarati writes, and the a that English leaves out between other consonants.
      ['Dharmesh', 'ધર્મેશ'], ['Kalpesh', 'કલ્પેશ'], ['Gupta', 'ગુપ્તા'], ['Priya', 'પ્રિયા'], ['Kamlesh', 'કમલેશ'], ['Sapna', 'સપના'],
      // ṣ before t, n and p; a final y after a consonant is ી; x is ક્ષ.
      ['Vishnu', 'વિષ્ણુ'], ['Pushpa', 'પુષ્પા'], ['Chaudhary', 'ચૌધરી'], ['Laxmi', 'લક્ષ્મી'],
    ];
    for (const [en, want] of cases) expect(latinWordByRules(en), en).toBe(want);
  });

  it('keeps a name in the list of common names only where the rules get it wrong', () => {
    for (const n of COMMON_NAMES) {
      const EN = n.en.toUpperCase();
      const differs = (s: string) =>
        detectScript(s) === 'latin'
          ? latinWordByRules(s) !== n.gu
          : indicWordByRules(s).toUpperCase() !== EN || (detectScript(s) === 'hi' && hindiWordByRules(s) !== n.gu);
      expect([n.en, n.gu, n.hi ?? n.gu, ...(n.also ?? [])].some(differs), n.en).toBe(true);
      for (const a of n.also ?? []) expect(differs(a), `${n.en}: ${a}`).toBe(true);
      // A Hindi spelling is given only when it is not the Gujarati one letter for letter.
      if (n.hi) expect(n.hi, n.en).not.toBe(gujaratiToDevanagari(n.gu));
    }
  });
});
