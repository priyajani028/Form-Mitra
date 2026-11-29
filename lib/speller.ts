/**
 * Rule-based Gujarati and Devanagari to Latin transliteration, used to spell names aloud
 * ("R U D R A") with no network and no key. It is a heuristic: the user always confirms
 * the result and can type a correction.
 */

interface Table {
  vowels: Record<string, string>;
  cons: Record<string, string>;
  matras: Record<string, string>;
  virama: string;
  marks: Record<string, string>;
  ignore: string[];
}

const GU: Table = {
  vowels: { 'અ': 'a', 'આ': 'aa', 'ઇ': 'i', 'ઈ': 'i', 'ઉ': 'u', 'ઊ': 'u', 'ઋ': 'ru', 'એ': 'e', 'ઐ': 'ai', 'ઓ': 'o', 'ઔ': 'au', 'ઍ': 'e', 'ઑ': 'o' },
  cons: {
    'ક': 'k', 'ખ': 'kh', 'ગ': 'g', 'ઘ': 'gh', 'ઙ': 'ng', 'ચ': 'ch', 'છ': 'chh', 'જ': 'j', 'ઝ': 'jh', 'ઞ': 'ny',
    'ટ': 't', 'ઠ': 'th', 'ડ': 'd', 'ઢ': 'dh', 'ણ': 'n', 'ત': 't', 'થ': 'th', 'દ': 'd', 'ધ': 'dh', 'ન': 'n',
    'પ': 'p', 'ફ': 'f', 'બ': 'b', 'ભ': 'bh', 'મ': 'm', 'ય': 'y', 'ર': 'r', 'લ': 'l', 'વ': 'v', 'શ': 'sh',
    'ષ': 'sh', 'સ': 's', 'હ': 'h', 'ળ': 'l',
  },
  matras: { 'ા': 'a', 'િ': 'i', 'ી': 'i', 'ુ': 'u', 'ૂ': 'u', 'ૃ': 'ru', 'ે': 'e', 'ૈ': 'ai', 'ો': 'o', 'ૌ': 'au', 'ૅ': 'e', 'ૉ': 'o' },
  virama: '્',
  marks: { 'ં': 'n', 'ઁ': 'n', 'ઃ': 'h' },
  ignore: ['઼'],
};

const HI: Table = {
  vowels: { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ऋ': 'ru', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऍ': 'e', 'ऑ': 'o' },
  cons: {
    'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
    'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
    'प': 'p', 'फ': 'f', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh',
    'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l', 'क़': 'q', 'ख़': 'kh', 'ग़': 'g', 'ज़': 'z', 'ड़': 'd', 'ढ़': 'dh', 'फ़': 'f',
  },
  matras: { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ru', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॅ': 'e', 'ॉ': 'o' },
  virama: '्',
  marks: { 'ं': 'n', 'ँ': 'n', 'ः': 'h' },
  ignore: ['़'],
};

export type Script = 'gu' | 'hi' | 'latin' | 'other';

export function detectScript(text: string): Script {
  let gu = 0, hi = 0, la = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (c >= 0x0a80 && c <= 0x0aff) gu++;
    else if (c >= 0x0900 && c <= 0x097f) hi++;
    else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) la++;
  }
  if (gu === 0 && hi === 0 && la === 0) return 'other';
  if (gu >= hi && gu >= la) return 'gu';
  if (hi >= gu && hi >= la) return 'hi';
  return 'latin';
}

function translitWord(word: string, tb: Table): string {
  const chars = Array.from(word.normalize('NFC')).filter((c) => !tb.ignore.includes(c));
  let out = '';
  let prevVirama = false;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];
    if (tb.cons[ch] !== undefined) {
      out += tb.cons[ch];
      if (next === tb.virama) {
        i++;
        prevVirama = true;
        continue;
      }
      if (next !== undefined && tb.matras[next] !== undefined) {
        out += tb.matras[next];
        i++;
        prevVirama = false;
        continue;
      }
      const atEnd = next === undefined || tb.marks[next] !== undefined;
      if (!atEnd || prevVirama) out += 'a';
      prevVirama = false;
    } else if (tb.vowels[ch] !== undefined) {
      out += tb.vowels[ch];
      prevVirama = false;
    } else if (tb.marks[ch] !== undefined) {
      out += tb.marks[ch];
      prevVirama = false;
    } else if (/[A-Za-z]/.test(ch)) {
      out += ch.toLowerCase();
      prevVirama = false;
    }
  }
  return out.replace(/aai/g, 'ai');
}

/** Transliterates a name to upper-case Latin. Latin input is just upper-cased. */
export function toLatin(text: string): string {
  const script = detectScript(text);
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (script === 'latin' || script === 'other') {
    return words.join(' ').toUpperCase();
  }
  const tb = script === 'gu' ? GU : HI;
  return words.map((w) => translitName(w, tb)).join(' ').toUpperCase();
}

/**
 * Common endings joined to a name: Mahendra-bhai, Hira-ben. Each is spelled as a word of its own, so the name before it
 * ends the way a word ends ("રમેશભાઈ" is RAMESHBHAI, not RAMESHABHAI).
 */
const ENDINGS: [string, string][] = [
  ['ભાઈ', 'bhai'], ['ભાઇ', 'bhai'], ['બહેન', 'ben'], ['બેન', 'ben'],
  ['भाई', 'bhai'], ['भाइ', 'bhai'], ['बहन', 'ben'], ['बेन', 'ben'],
];

function translitName(word: string, tb: Table): string {
  const w = word.normalize('NFC');
  const end = ENDINGS.find(([e]) => w.length > e.length && w.endsWith(e));
  return end ? translitWord(w.slice(0, -end[0].length), tb) + end[1] : translitWord(w, tb);
}

/** Letters of the first word, for the spelled-out read-back. */
export function spellLetters(latinName: string): string[] {
  const first = latinName.trim().split(/\s+/)[0] ?? '';
  return Array.from(first).filter((c) => /[A-Z]/.test(c));
}

/* ---------- Latin and Devanagari to Gujarati, so every name can be shown in both scripts ---------- */

/** Devanagari and Gujarati blocks line up letter for letter, 0x180 apart. */
export function devanagariToGujarati(text: string): string {
  return Array.from(text.normalize('NFC'))
    .map((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return c >= 0x0900 && c <= 0x097f && c !== 0x0964 && c !== 0x0965 ? String.fromCodePoint(c + 0x180) : ch;
    })
    .join('');
}

/** The reverse of devanagariToGujarati, so a corrected word can go back into a name said in Hindi. */
export function gujaratiToDevanagari(text: string): string {
  return Array.from(text.normalize('NFC'))
    .map((ch) => {
      const c = ch.codePointAt(0) ?? 0;
      return c >= 0x0a80 && c <= 0x0aff ? String.fromCodePoint(c - 0x180) : ch;
    })
    .join('');
}

const KNOWN: Record<string, string> = {
  patel: 'પટેલ', shah: 'શાહ', mehta: 'મહેતા', desai: 'દેસાઈ', joshi: 'જોશી', sharma: 'શર્મા', parmar: 'પરમાર',
  solanki: 'સોલંકી', thakkar: 'ઠક્કર', thakor: 'ઠાકોર', modi: 'મોદી', gandhi: 'ગાંધી', trivedi: 'ત્રિવેદી', pandya: 'પંડ્યા',
  aarav: 'આરવ', arav: 'આરવ', rudra: 'રુદ્ર', priya: 'પ્રિયા', riya: 'રિયા', krish: 'કૃષ', dev: 'દેવ', om: 'ઓમ',
  kavya: 'કાવ્યા', aarohi: 'આરોહી', diya: 'દિયા', het: 'હેત', jay: 'જય', raj: 'રાજ', amit: 'અમિત', hiral: 'હિરલ',
  bhai: 'ભાઈ', ben: 'બેન',
};

const L_VOWELS: [string, string, string][] = [
  ['aa', 'આ', 'ા'], ['ee', 'ઈ', 'ી'], ['ii', 'ઈ', 'ી'], ['oo', 'ઊ', 'ૂ'], ['uu', 'ઊ', 'ૂ'], ['ai', 'ઐ', 'ૈ'], ['au', 'ઔ', 'ૌ'],
  ['a', 'અ', ''], ['i', 'ઇ', 'િ'], ['u', 'ઉ', 'ુ'], ['e', 'એ', 'ે'], ['o', 'ઓ', 'ો'],
];
const L_CONS: [string, string][] = [
  ['chh', 'છ'], ['ksh', 'ક્ષ'], ['kh', 'ખ'], ['gh', 'ઘ'], ['ch', 'ચ'], ['jh', 'ઝ'], ['th', 'થ'], ['dh', 'ધ'], ['sh', 'શ'],
  ['ph', 'ફ'], ['bh', 'ભ'], ['k', 'ક'], ['g', 'ગ'], ['c', 'ક'], ['j', 'જ'], ['z', 'ઝ'], ['t', 'ત'], ['d', 'દ'], ['n', 'ન'],
  ['p', 'પ'], ['f', 'ફ'], ['b', 'બ'], ['m', 'મ'], ['y', 'ય'], ['r', 'ર'], ['l', 'લ'], ['v', 'વ'], ['w', 'વ'], ['s', 'સ'],
  ['h', 'હ'], ['q', 'ક'], ['x', 'ક્સ'],
];

function wordToGu(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return '';
  if (KNOWN[w]) return KNOWN[w];
  // "Mahendrabhai" is મહેન્દ્રભાઈ, not મહેન્દ્રભૈ: the ending is written as its own word, joined on. A name ending in a
  // takes a long a before "ben" (Hiraben, હિરાબેન), as women's names ending in a usually do.
  for (const [end, gu] of [['bhai', 'ભાઈ'], ['ben', 'બેન']] as const) {
    if (w.length > end.length + 1 && w.endsWith(end)) {
      const stem = w.slice(0, -end.length);
      return wordToGu(end === 'ben' && /[^a]a$/.test(stem) ? `${stem}a` : stem) + gu;
    }
  }
  type Tok = { v?: [string, string]; c?: string };
  const toks: Tok[] = [];
  for (let i = 0; i < w.length; ) {
    const v = L_VOWELS.find(([k]) => w.startsWith(k, i));
    if (v) {
      toks.push({ v: [v[1], v[2]] });
      i += v[0].length;
      continue;
    }
    const c = L_CONS.find(([k]) => w.startsWith(k, i));
    if (c) {
      toks.push({ c: c[1] });
      i += c[0].length;
      continue;
    }
    i += 1;
  }
  let out = '';
  for (let i = 0; i < toks.length; i++) {
    const tk = toks[i];
    const next = toks[i + 1];
    if (tk.v) {
      out += tk.v[0];
    } else if (tk.c) {
      out += tk.c;
      if (next?.v) {
        out += next.v[1];
        i += 1;
      } else if (next?.c) {
        out += '્';
      }
    }
  }
  return out;
}

/** Rough Latin to Gujarati. A guess for the person to confirm or edit, never a final answer. */
export function toGujarati(text: string): string {
  const script = detectScript(text);
  if (script === 'gu') return text.trim();
  if (script === 'hi') return devanagariToGujarati(text.trim());
  return text
    .trim()
    .split(/\s+/)
    .map(wordToGu)
    .filter(Boolean)
    .join(' ');
}
