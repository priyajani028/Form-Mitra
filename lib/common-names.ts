/**
 * The usual spellings of common names and surnames, where the speller's rules (lib/speller.ts) cannot know them: a long
 * vowel that the English spelling hides (Rahul is રાહુલ, not રહુલ), a retroflex letter (Patel is પટેલ), a Gujarati
 * spelling that differs from the Hindi one (चौहान is ચૌહાણ), or the English letters people use for a long vowel
 * (પૂજા is POOJA, not PUJA). The rules come first: a name belongs here only when they get it wrong in some direction,
 * and tests/understanding/speller-names.test.ts fails for an entry the rules would get right on their own.
 *
 * - `en`: the usual English spelling, given back for the Gujarati or Hindi name.
 * - `gu`: the usual Gujarati spelling, given for the English or Hindi name.
 * - `hi`: the Hindi spelling, only when it is not the Gujarati one letter for letter.
 * - `also`: other spellings of the same name, in any script, that should give the same result.
 *
 * Machine-drafted: the Gujarati and Hindi spellings still need a native speaker's review.
 */
export interface CommonName {
  en: string;
  gu: string;
  hi?: string;
  also?: string[];
}

export const COMMON_NAMES: CommonName[] = [
  // Surnames
  { en: 'Patel', gu: 'પટેલ' },
  { en: 'Parmar', gu: 'પરમાર' },
  { en: 'Pandya', gu: 'પંડ્યા' },
  { en: 'Chauhan', gu: 'ચૌહાણ', hi: 'चौहान' },
  { en: 'Rathod', gu: 'રાઠોડ', hi: 'राठौड़' },
  { en: 'Parekh', gu: 'પારેખ' },
  { en: 'Thakkar', gu: 'ઠક્કર' },
  { en: 'Thakor', gu: 'ઠાકોર' },
  { en: 'Gandhi', gu: 'ગાંધી' },
  { en: 'Kothari', gu: 'કોઠારી' },
  { en: 'Sheth', gu: 'શેઠ' },
  { en: 'Pathak', gu: 'પાઠક' },
  { en: 'Chavda', gu: 'ચાવડા' },
  { en: 'Vaghela', gu: 'વાઘેલા' },
  { en: 'Makwana', gu: 'મકવાણા' },
  { en: 'Jadeja', gu: 'જાડેજા' },
  { en: 'Zala', gu: 'ઝાલા' },
  { en: 'Prajapati', gu: 'પ્રજાપતિ' },
  { en: 'Rana', gu: 'રાણા' },
  { en: 'Brahmbhatt', gu: 'બ્રહ્મભટ્ટ' },
  { en: 'Vyas', gu: 'વ્યાસ' },
  { en: 'Raval', gu: 'રાવલ', also: ['Rawal'] },
  { en: 'Jani', gu: 'જાની' },
  { en: 'Panchal', gu: 'પંચાલ' },
  { en: 'Amin', gu: 'અમીન' },
  { en: 'Chaudhari', gu: 'ચૌધરી', also: ['Choudhary'] },
  { en: 'Mistry', gu: 'મિસ્ત્રી' },
  // First names
  { en: 'Rahul', gu: 'રાહુલ' },
  { en: 'Pooja', gu: 'પૂજા', also: ['Puja'] },
  { en: 'Meena', gu: 'મીના', also: ['Mina'] },
  { en: 'Geeta', gu: 'ગીતા', also: ['Gita'] },
  { en: 'Sita', gu: 'સીતા' },
  { en: 'Anita', gu: 'અનીતા' },
  { en: 'Sunita', gu: 'સુનીતા' },
  { en: 'Shanta', gu: 'શાંતા' },
  { en: 'Asha', gu: 'આશા' },
  { en: 'Kiran', gu: 'કિરણ' },
  { en: 'Aarav', gu: 'આરવ', also: ['Arav'] },
  { en: 'Kavya', gu: 'કાવ્યા' },
  { en: 'Raj', gu: 'રાજ' },
  { en: 'Krish', gu: 'કૃષ' },
  { en: 'Rajesh', gu: 'રાજેશ' },
  { en: 'Rakesh', gu: 'રાકેશ' },
  { en: 'Prakash', gu: 'પ્રકાશ' },
  { en: 'Parth', gu: 'પાર્થ' },
  { en: 'Harsh', gu: 'હર્ષ' },
  { en: 'Aditya', gu: 'આદિત્ય' },
  { en: 'Anand', gu: 'આનંદ' },
  { en: 'Arvind', gu: 'અરવિંદ' },
  { en: 'Jagdish', gu: 'જગદીશ' },
  { en: 'Hasmukh', gu: 'હસમુખ' },
  { en: 'Bhavna', gu: 'ભાવના', also: ['Bhavana'] },
  // Gujarati writes the vowel ઋ as "ru" in English (KRUSHNA); "Krishna" is the same name.
  { en: 'Krushna', gu: 'કૃષ્ણ', also: ['Krishna'] },
];
