/**
 * Rule-based spelling of names between Gujarati, Devanagari and Latin, used to show every name in both scripts and to
 * spell it aloud ("R U D R A") with no network and no key. It is a heuristic: the user always confirms the result and
 * can type a correction. The rules come first; lib/common-names.ts gives the usual spelling of the common names the
 * rules cannot know.
 */
import { COMMON_NAMES, type CommonName } from './common-names';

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

const words = (text: string): string[] => text.trim().split(/\s+/).filter(Boolean);

/* ---------- The list of common names, looked up by any of their spellings ---------- */

/** One key for a Gujarati or Devanagari spelling: its Gujarati letters. */
const indicKey = (s: string): string => devanagariToGujarati(s.normalize('NFC'));

const BY_LATIN = new Map<string, CommonName>();
const BY_INDIC = new Map<string, CommonName>();
for (const n of COMMON_NAMES) {
  for (const s of [n.en, n.gu, n.hi, ...(n.also ?? [])]) {
    if (!s) continue;
    if (detectScript(s) === 'latin') BY_LATIN.set(s.toLowerCase(), n);
    else BY_INDIC.set(indicKey(s), n);
  }
}

/* ---------- Gujarati and Devanagari to Latin ---------- */

/** One letter of the word with its vowel: `v` is '' after a virama (or once a silent a is dropped), `coda` an anusvara or visarga. */
interface Unit {
  c: string;
  v: string;
  inherent: boolean;
  coda: string;
}

/** A word-final a after a cluster stays when the cluster ends in one of these: Rudra, Mahendra, Satya, Krushna, Shukla, Padma. */
const KEEP_FINAL_A = new Set(['r', 'y', 'v', 'l', 'n', 'm']);
/** વ after these, in a cluster, is written w: Ishwar, Shweta, Swati, Makwana, Ujjwal. Elsewhere it is v (Sarvesh, Satvik). */
const W_AFTER = new Set(['sh', 's', 'k', 'g', 'j']);

/**
 * The rules alone, without the list of common names. The inherent a is dropped where it is silent (schwa deletion): at
 * the end of a word (રમેશ RAMESH, ભટ્ટ BHATT, but રુદ્ર RUDRA after a cluster ending in r, y, v, l, n or m), and in
 * the middle between a vowel-consonant and a consonant-vowel, right to left (परमार PARMAR, मेहता MEHTA, કમલેશ KAMLESH).
 * Gujarati writes "eh" before a consonant as "ahe" (મહેતા, સહેગલ), so that reads back as MEHTA and SEHGAL.
 */
export function indicWordByRules(word: string, tb: Table = detectScript(word) === 'hi' ? HI : GU): string {
  const u: Unit[] = [];
  for (const ch of Array.from(word.normalize('NFC'))) {
    if (tb.ignore.includes(ch)) continue;
    const last = u[u.length - 1];
    if (tb.cons[ch] !== undefined) u.push({ c: tb.cons[ch], v: 'a', inherent: true, coda: '' });
    else if (ch === tb.virama && last) Object.assign(last, { v: '', inherent: false });
    else if (tb.matras[ch] !== undefined && last?.c) Object.assign(last, { v: tb.matras[ch], inherent: false });
    else if (tb.vowels[ch] !== undefined) u.push({ c: '', v: tb.vowels[ch], inherent: false, coda: '' });
    else if (tb.marks[ch] !== undefined && last) last.coda += tb.marks[ch];
    else if (/[A-Za-z]/.test(ch)) u.push({ c: ch.toLowerCase(), v: '', inherent: false, coda: '' });
  }
  // ज्ञ / જ્ઞ is "gn" in names: Jignesh, Pragnesh, Yagnik.
  for (let j = 0; j + 1 < u.length; j++) {
    if (u[j].c === 'j' && u[j].v === '' && u[j + 1].c === 'ny') {
      u[j].c = 'g';
      u[j + 1].c = 'n';
    }
  }
  const drop = (x: Unit) => Object.assign(x, { v: '', inherent: false });

  const end = u[u.length - 1];
  if (end?.inherent && !end.coda && u.slice(0, -1).some((x) => x.v)) {
    const before = u[u.length - 2];
    if (!(before.c && before.v === '' && KEEP_FINAL_A.has(end.c))) drop(end);
  }
  if (tb === GU) {
    for (let j = 0; j + 2 < u.length; j++) {
      const [a, h, c] = [u[j], u[j + 1], u[j + 2]];
      if (a.c && a.inherent && !a.coda && h.c === 'h' && h.v === 'e' && !h.coda && c.c && c.v) {
        Object.assign(a, { v: 'e', inherent: false });
        h.v = '';
      }
    }
  }
  for (let j = u.length - 2; j >= 1; j--) {
    const [prev, x, next] = [u[j - 1], u[j], u[j + 1]];
    if (x.c && x.inherent && !x.coda && prev.v && !prev.coda && next.c && next.v) drop(x);
  }

  let out = '';
  u.forEach((x, j) => {
    const prev = u[j - 1];
    out += (x.c === 'v' && prev && prev.v === '' && W_AFTER.has(prev.c) ? 'w' : x.c) + x.v;
    if (x.coda) out += x.coda === 'n' && /^[pbm]/.test(u[j + 1]?.c ?? '') ? 'm' : x.coda;
  });
  return out.replace(/aai/g, 'ai');
}

/**
 * Common endings joined to a name: Mahendra-bhai, Hira-ben. Each is spelled as a word of its own, so the name before it
 * ends the way a word ends ("રમેશભાઈ" is RAMESHBHAI, not RAMESHABHAI).
 */
const ENDINGS: { indic: string; latin: string; gu: string }[] = [
  { indic: 'ભાઈ', latin: 'bhai', gu: 'ભાઈ' }, { indic: 'ભાઇ', latin: 'bhai', gu: 'ભાઇ' },
  { indic: 'બહેન', latin: 'ben', gu: 'બહેન' }, { indic: 'બેન', latin: 'ben', gu: 'બેન' },
  { indic: 'भाई', latin: 'bhai', gu: 'ભાઈ' }, { indic: 'भाइ', latin: 'bhai', gu: 'ભાઈ' },
  { indic: 'बहन', latin: 'ben', gu: 'બહેન' }, { indic: 'बेन', latin: 'ben', gu: 'બેન' },
];

const endingOf = (w: string) => ENDINGS.find((e) => w.length > e.indic.length && w.endsWith(e.indic));

function indicWordToLatin(word: string): string {
  const w = word.normalize('NFC');
  const known = BY_INDIC.get(indicKey(w));
  if (known) return known.en;
  const end = endingOf(w);
  if (end) return indicWordToLatin(w.slice(0, -end.indic.length)) + end.latin;
  return indicWordByRules(w);
}

/** Transliterates a name to upper-case Latin. Latin input is just upper-cased. */
export function toLatin(text: string): string {
  const script = detectScript(text);
  if (script === 'latin' || script === 'other') return words(text).join(' ').toUpperCase();
  return words(text)
    .map((w) => {
      const sc = detectScript(w);
      return sc === 'gu' || sc === 'hi' ? indicWordToLatin(w) : w.replace(/[^A-Za-z]/g, '');
    })
    .filter(Boolean)
    .join(' ')
    .toUpperCase();
}

/** Letters of the first word, for the spelled-out read-back. */
export function spellLetters(latinName: string): string[] {
  const first = latinName.trim().split(/\s+/)[0] ?? '';
  return Array.from(first).filter((c) => /[A-Z]/.test(c));
}

/* ---------- Devanagari to Gujarati ---------- */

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

/**
 * A Hindi word as Gujarati usually writes it: letter for letter, except that Gujarati names use no nukta (राठौड़ is
 * not રાઠૌડ઼), write -endra with a half n (महेंद्र is મહેન્દ્ર), and write "eh" before a consonant as "ahe"
 * (मेहता is મહેતા).
 */
export function hindiWordByRules(word: string): string {
  const w = word
    .normalize('NFC')
    .replace(/\u093c/g, '')
    .replace(/ं(?=द्र)/g, 'न्')
    .replace(/(?<!्)([क-ह])े(ह)(?=[क-ह])/g, '$1$2े');
  return devanagariToGujarati(w);
}

function hindiWordToGu(word: string): string {
  const w = word.normalize('NFC');
  if (detectScript(w) !== 'hi') return w;
  const known = BY_INDIC.get(indicKey(w));
  if (known) return known.gu;
  const end = endingOf(w);
  if (end) return hindiWordToGu(w.slice(0, -end.indic.length)) + end.gu;
  return hindiWordByRules(w);
}

/* ---------- Latin to Gujarati ---------- */

/** Latin vowels: the letter alone, and the sign after a consonant. */
const L_VOWELS: [string, string, string][] = [
  ['aa', 'આ', 'ા'], ['ee', 'ઈ', 'ી'], ['ii', 'ઈ', 'ી'], ['oo', 'ઊ', 'ૂ'], ['uu', 'ઊ', 'ૂ'], ['ai', 'ઐ', 'ૈ'], ['au', 'ઔ', 'ૌ'],
  ['a', 'અ', ''], ['i', 'ઇ', 'િ'], ['u', 'ઉ', 'ુ'], ['e', 'એ', 'ે'], ['o', 'ઓ', 'ો'],
];
/** Latin consonants, longest first. "tt" is the retroflex ટ્ટ (Bhatt), "x" and "gn" are ક્ષ and જ્ઞ in names (Laxmi, Jignesh). */
const L_CONS: [string, string][] = [
  ['chh', 'છ'], ['ksh', 'ક્ષ'], ['kh', 'ખ'], ['gh', 'ઘ'], ['ch', 'ચ'], ['jh', 'ઝ'], ['th', 'થ'], ['dh', 'ધ'], ['sh', 'શ'],
  ['ph', 'ફ'], ['bh', 'ભ'], ['tt', 'ટ્ટ'], ['gn', 'જ્ઞ'], ['k', 'ક'], ['g', 'ગ'], ['c', 'ક'], ['j', 'જ'], ['z', 'ઝ'],
  ['t', 'ત'], ['d', 'દ'], ['n', 'ન'], ['p', 'પ'], ['f', 'ફ'], ['b', 'બ'], ['m', 'મ'], ['y', 'ય'], ['r', 'ર'], ['l', 'લ'],
  ['v', 'વ'], ['w', 'વ'], ['s', 'સ'], ['h', 'હ'], ['q', 'ક'], ['x', 'ક્ષ'],
];
const L_VOWEL = new Map(L_VOWELS.map(([k, ind, sign]) => [k, { ind, sign }]));
const L_CON = new Map(L_CONS);

const STOPS = new Set(['k', 'kh', 'g', 'gh', 'c', 'q', 'ch', 'chh', 'j', 'jh', 'z', 't', 'tt', 'th', 'd', 'dh', 'p', 'ph', 'f', 'b', 'bh']);
const SIBILANTS = new Set(['s', 'sh', 'ksh', 'x']);
const LABIALS = new Set(['p', 'ph', 'f', 'b', 'bh']);

/**
 * Whether two consonants written together in English are a cluster in Gujarati (joined with a virama) or the English
 * spelling left out an a between them (Kamlesh is કમલેશ, Sapna is સપના). Clusters: a doubled letter, anything before
 * r or y, r or a sibilant before anything (Dharmesh, Pushpa), stops together (Gupta, Bhakti), hm (Brahma), lp (Kalpesh)
 * and a few more.
 */
function joins(a: string, b: string): boolean {
  if (a === b || b === 'r' || b === 'y' || a === 'r' || SIBILANTS.has(a)) return true;
  if (a === 'h') return b === 'm';
  if (a === 'l') return b === 'p' || b === 'k';
  if (!['k', 'g', 'c', 'ch', 't', 'tt', 'd', 'p', 'b'].includes(a)) return false;
  if (STOPS.has(b) || SIBILANTS.has(b) || b === 'm') return true;
  if (b === 'n') return a === 'g';
  if (b === 'v' || b === 'w') return a === 't' || a === 'd';
  if (b === 'l') return a === 'k' || a === 'p';
  return false;
}

type LTok = { v: string; c?: undefined } | { c: string; v?: undefined };

/** "sh" before t, th, n or p is ષ, and the letter after it is retroflex too: Vishnu વિષ્ણુ, Pushpa પુષ્પા, Drishti. */
const SH_RETRO: Record<string, string> = { t: 'ટ', th: 'ઠ', n: 'ણ', p: 'પ', ph: 'ફ' };
function retroflexS(t: LTok[], i: number): string | undefined {
  const c = t[i].c;
  if (c === 'sh' && t[i + 1]?.c && SH_RETRO[t[i + 1].c!]) return 'ષ';
  if (c && t[i - 1]?.c === 'sh' && SH_RETRO[c]) return SH_RETRO[c];
  return undefined;
}

function latinTokens(w: string): LTok[] {
  const toks: LTok[] = [];
  for (let i = 0; i < w.length; ) {
    // A final y after a consonant is a vowel: Mistry, Chaudhary.
    if (w[i] === 'y' && i === w.length - 1 && toks.length && toks[toks.length - 1].c) {
      toks.push({ v: 'ii' });
      break;
    }
    const v = L_VOWELS.find(([k]) => w.startsWith(k, i));
    if (v) {
      toks.push({ v: v[0] });
      i += v[0].length;
      continue;
    }
    const c = L_CONS.find(([k]) => w.startsWith(k, i));
    if (c) toks.push({ c: c[0] });
    i += c ? c[0].length : 1;
  }
  // Gujarati writes "eh" before a consonant as "ahe" after a single consonant: Mehta is મહેતા, Sehgal is સહેગલ (but
  // Snehlata is સ્નેહલતા).
  for (let i = 1; i + 2 < toks.length; i++) {
    const single = toks[i - 1].c && !toks[i - 2]?.c;
    if (single && toks[i].v === 'e' && toks[i + 1].c === 'h' && toks[i + 2].c) toks.splice(i, 2, { v: 'a' }, { c: 'h' }, { v: 'e' });
  }
  return toks;
}

/**
 * The rules alone, without the list of common names. A final a is long (Pooja પૂજા, Meena મીના), except after "dr"
 * (Rudra રુદ્ર, Mahendra મહેન્દ્ર); a final i is long (Joshi જોશી), a final ai is ાઈ (Desai દેસાઈ), and an a before a
 * final h is long (Shah શાહ). An n or m before a consonant is an anusvara (Sanjay સંજય, Champa ચંપા), but a half n
 * before a cluster with r (Mahendra).
 */
export function latinWordByRules(word: string): string {
  const t = latinTokens(word.toLowerCase().replace(/[^a-z]/g, ''));
  const last = t.length - 1;
  let out = '';
  for (let i = 0; i <= last; i++) {
    const tk = t[i];
    if (tk.v !== undefined) {
      const vw = L_VOWEL.get(tk.v)!;
      out += i > 0 && i === last && (tk.v === 'a' || tk.v === 'i') ? (tk.v === 'a' ? 'આ' : 'ઈ') : vw.ind;
      continue;
    }
    const next = t[i + 1];
    const letter = retroflexS(t, i) ?? L_CON.get(tk.c)!;
    if (next?.v !== undefined) {
      const atEnd = i + 1 === last;
      const beforeFinalH = i + 2 === last && t[last].c === 'h';
      let sign = L_VOWEL.get(next.v)!.sign;
      if (next.v === 'a' && atEnd && !(tk.c === 'r' && t[i - 1]?.c === 'd')) sign = 'ા';
      else if (next.v === 'a' && beforeFinalH) sign = 'ા';
      else if (next.v === 'i' && atEnd) sign = 'ી';
      else if (next.v === 'ai' && atEnd) sign = 'ાઈ';
      out += letter + sign;
      i++;
    } else if (next?.c !== undefined) {
      const afterVowel = t[i - 1]?.v !== undefined;
      if (afterVowel && tk.c === 'n' && next.c !== 'n') {
        const anusvara = (STOPS.has(next.c) || SIBILANTS.has(next.c) || (next.c === 'h' && i + 1 === last)) && t[i + 2]?.c !== 'r';
        out += anusvara ? 'ં' : `${letter}્`;
      } else if (afterVowel && tk.c === 'm' && LABIALS.has(next.c)) out += 'ં';
      else out += letter + (i === 0 || joins(tk.c, next.c) ? '્' : '');
    } else out += letter;
  }
  return out;
}

function latinWordToGu(word: string): string {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return '';
  const known = BY_LATIN.get(w);
  if (known) return known.gu;
  // "Mahendrabhai" is મહેન્દ્રભાઈ, not મહેન્દ્રભૈ: the ending is written as its own word, joined on. A name ending in a
  // takes a long a before "ben" (Hiraben, હિરાબેન; Chandraben, ચન્દ્રાબેન), as women's names ending in a usually do.
  for (const [end, gu] of [['bhai', 'ભાઈ'], ['ben', 'બેન']] as const) {
    if (w.length > end.length + 1 && w.endsWith(end)) {
      const stem = w.slice(0, -end.length);
      const name = latinWordToGu(stem);
      return (end === 'ben' && /[^a]a$/.test(stem) && !name.endsWith('ા') ? `${name}ા` : name) + gu;
    }
  }
  return latinWordByRules(w);
}

/** A name in Gujarati letters, from English or Hindi. A guess for the person to confirm or edit, never a final answer. */
export function toGujarati(text: string): string {
  const script = detectScript(text);
  if (script === 'gu') return text.trim();
  if (script === 'hi') return words(text).map(hindiWordToGu).join(' ');
  return words(text).map(latinWordToGu).filter(Boolean).join(' ');
}
