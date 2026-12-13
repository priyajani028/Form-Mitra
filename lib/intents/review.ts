import { asksInWords } from '../asking';
import { tokenize, nfcSet, wordHit } from './text';
import { NEGATION_TOKENS, saysWrong } from './yesno';
import { changeCue } from './fields';
import { CALL_TERMS } from './commands';

/*
 * Sending the form at the review: sendCheck says whether a sentence sends it now, asks for it to be read out again, or
 * holds a "not yet" that stops a yes too. lib/turn/route.ts sends a plain send with no model call.
 *
 * Every list here holds whole words (nfcSet), so a send word inside a name ("Jamalpur", "જમાઈ") never sends.
 */

/**
 * Words that send the form at the review (or print it), matched as whole words only: "Jamalpur" is not "jama", "જમાઈ"
 * is not "જમા", "भेजने" is not "भेज".
 */
const SEND_TOKENS = nfcSet([
  'send', 'submit', 'done', 'finish', 'finished', 'print', 'printout',
  'bhej', 'bhejo', 'bhejdo', 'bhejiye', 'bhejie', 'bhejna', 'jama', 'mokal', 'mokli', 'moklo', 'mokalo', 'moklido', 'mokaldo', 'moklijo', 'moklavu', 'mokalvu',
  'भेज', 'भेजो', 'भेजिए', 'भेजिये', 'भेजें', 'भेजना', 'भेजदो', 'जमा', 'सबमिट', 'प्रिंट', 'पिंट',
  'મોકલ', 'મોકલો', 'મોકલી', 'મોકલજો', 'મોકલશો', 'મોકલવું', 'મોકલવાનું', 'જમા', 'સબમિટ', 'છાપો', 'છાપ', 'છાપી', 'પ્રિન્ટ',
]);
/** Send words that only say something is finished: they send the whole form, not "done with the name, now the income". */
const COMPLETION_TOKENS = nfcSet(['done', 'finish', 'finished']);
/** "Next", "agla", "अगला", "આગળ": moving on to another part, so "done" there is not the whole form. */
const NEXT_TOKENS = nfcSet(['next', 'agla', 'agle', 'agli', 'अगला', 'अगली', 'अगले', 'આગળ', 'આગળનું', 'પછીનું']);
/** Words naming one detail of a form ("done with the name"), whatever the form. */
const DETAIL_TOKENS = nfcSet([
  'name', 'surname', 'income', 'date', 'birth', 'dob', 'address', 'number', 'purpose', 'place', 'amount', 'year', 'field', 'detail', 'details',
  'registration', 'father', 'mother', 'parent', 'husband', 'wife', 'child', 'village', 'ward', 'paper', 'papers', 'document', 'documents',
  'naam', 'aay', 'aavak', 'avak', 'tarikh', 'tareekh', 'pata', 'sarnamu', 'nambar', 'hetu', 'karan', 'vigat', 'jankari',
  'नाम', 'उपनाम', 'आय', 'आमदनी', 'तारीख', 'तारीख़', 'जन्म', 'पता', 'नंबर', 'कारण', 'उद्देश्य', 'जानकारी', 'कागज़', 'कागज',
  'નામ', 'અટક', 'આવક', 'તારીખ', 'જન્મ', 'સરનામું', 'નંબર', 'હેતુ', 'કારણ', 'વિગત', 'માહિતી', 'કાગળ',
]);
/** Words for the whole form: "all the details are right, done" is the whole form after all. */
const WHOLE_FORM_TOKENS = nfcSet(['all', 'everything', 'every', 'whole', 'entire', 'form', 'sab', 'sabhi', 'saari', 'sari', 'sara', 'poora', 'pura', 'puri', 'badhu', 'badha', 'aakhu', 'सब', 'सभी', 'सारी', 'सारा', 'पूरा', 'पूरी', 'फ़ॉर्म', 'फॉर्म', 'બધું', 'બધી', 'બધા', 'આખું', 'ફોર્મ']);
/** Two words that send together, and only together: "ho gaya", "થઈ ગયું", "हो गया". */
const SEND_PAIRS = [['ho', 'gaya'], ['ho', 'gya'], ['thai', 'gayu'], ['thai', 'gyu'], ['thai', 'gaya'], ['हो', 'गया'], ['થઈ', 'ગયું'], ['થઇ', 'ગયું']].map((p) => p.map((w) => w.normalize('NFC')));
/** Every word of SEND_PAIRS. */
const SEND_PAIR_TOKENS = new Set(SEND_PAIRS.flat());
/** "Before", "then", "first", "pehle", "phir", "बाद", "પછી": a send that comes after something else is not a send now. */
const SEQUENCE_TOKENS = nfcSet([
  'before', 'then', 'first', 'after', 'afterwards', 'pehle', 'pahle', 'pehla', 'pahla', 'phir', 'fir', 'baad', 'badme', 'pachhi', 'pachi', 'pela', 'pehlan',
  'पहले', 'फिर', 'फ़िर', 'बाद', 'પહેલાં', 'પહેલા', 'પછી',
]);
/** "Read it again", "पढ़कर सुनाओ", "ફરી વાંચી સંભળાવો": the form read out once more. */
const READ_TOKENS = nfcSet([
  'read', 'reread', 'repeat', 'again', 'padh', 'padho', 'padhkar', 'padhke', 'padhiye', 'sunao', 'sunaiye', 'sunado', 'dobara', 'dubara',
  'vanch', 'vancho', 'vanchi', 'vanchine', 'sambhlavo', 'sambhalavo', 'fari', 'farithi',
  'पढ़', 'पढ़ो', 'पढ़कर', 'पढ़के', 'पढ़िए', 'पढ़ें', 'सुनाओ', 'सुनाइए', 'सुनाएं', 'दोबारा', 'दुबारा',
  'વાંચ', 'વાંચો', 'વાંચી', 'વાંચીને', 'વાંચજો', 'સંભળાવો', 'સંભળાવ', 'સંભળાવશો', 'ફરી', 'ફરીથી',
]);
/** "Once more", "फिर से", "ફરી એક વાર": read out again, in words that are not one token. */
const READ_AGAIN_PATTERN = /\b(?:once more|one more time)\b|फिर से|फ़िर से|ફરી\s+એક\s+વાર/u;
/** "Let me check", "I haven't finished checking", "dekhna hai", "ચેક કરવું છે": still looking. */
const CHECK_TOKENS = nfcSet([
  'check', 'checking', 'checked', 'verify', 'look', 'looking', 'dekh', 'dekhna', 'dekhne', 'dekho', 'dekhlu', 'chek', 'joi', 'jou', 'jovu', 'tapas',
  'चेक', 'जांच', 'जाँच', 'जांचना', 'देख', 'देखना', 'देखने', 'देखो', 'देखूं', 'ચેક', 'જોઉં', 'જોવું', 'જોઈ', 'તપાસ', 'તપાસી',
]);
/** "Send me a copy", "send it to my son", "मुझे भेजो", "મને મોકલો": sent somewhere else, not to the counter. */
const RECIPIENT_TOKENS = nfcSet([
  'me', 'my', 'mine', 'myself', 'him', 'her', 'them', 'his', 'copy', 'copies', 'whatsapp', 'email', 'mail', 'sms', 'message',
  'mujhe', 'mujhko', 'mere', 'meri', 'mera', 'usko', 'unko', 'mane', 'mara', 'mari', 'maru', 'maro', 'nakal', 'kopi',
  'मुझे', 'मुझको', 'मेरे', 'मेरी', 'मेरा', 'उसे', 'उसको', 'उनको', 'कॉपी', 'कापी', 'प्रति',
  'મને', 'મારા', 'મારી', 'મારો', 'મારું', 'તેને', 'એને', 'કોપી', 'નકલ',
]);
/** "Don't send it yet", "abhi mat bhejo", "હમણાં ના મોકલો", "I haven't": not now. */
const NOT_NOW_TOKENS = nfcSet([
  'mat', 'yet', 'wait', 'hold', 'later', 'ruko', 'ruk',
  "haven't", 'havent', "didn't", 'didnt', "isn't", 'isnt', "can't", 'cant', 'never',
  'मत', 'रुको', 'रुकिए',
  'રોકો', 'થોભો',
]);
/**
 * "No changes", "nothing to change", "no, everything is correct", "कुछ नहीं बदलना", "કંઈ બદલવું નથી": nothing to change.
 * Taken out before the rest is read, so their "no" or "nahi" does not stop the send that follows ("no changes, send it").
 */
const NO_CHANGE_PATTERNS: RegExp[] = [
  /\b(?:no|nothing)\s+(?:more\s+)?(?:changes?|corrections?)(?:\s+needed)?\b/giu,
  /\bnothing\s+(?:to|i\s+want\s+to|needs\s+to\s+be)\s+(?:change|correct)(?:ed)?\b/giu,
  /\bno\s+need\s+to\s+change\b/giu,
  /^\s*no\b[\s,.!-]*(?=(?:everything|all|it|it's|its|that's|thats|this)\b[^.]*\b(?:correct|fine|right|ok|okay|good|perfect)\b)/giu,
  /\b(?:kuch|kuchh|kuchhu)\s+(?:nahi|nahin|nai)\s+badal\w*(?:\s+(?:hai|he))?/giu,
  /\bkoi\s+(?:badlav|badlaav|change|sudhar)\s+(?:nahi|nahin|nai)(?:\s+(?:hai|he))?/giu,
  /कुछ\s+(?:भी\s+)?(?:नहीं|नही)\s+बदल\S*(?:\s+है)?/gu,
  /कोई\s+(?:बदलाव|परिवर्तन|सुधार|चेंज)\s+(?:नहीं|नही)(?:\s+है)?/gu,
  /\b(?:kai|kain|kashu|kasu|kai\s+pan)\s+badal\w*\s+(?:nathi|nai)\b/giu,
  /\bkoi\s+ferfar\s+nathi\b/giu,
  /(?:કંઈ|કઈ|કશું|કાંઈ|કંઈ\s+પણ)\s+બદલ\S*\s+નથી/gu,
  /કોઈ\s+ફેરફાર\s+નથી/gu,
];

/** Words that go with a plain send without adding anything: "please send it to the counter", "हाँ, भेज दो", "હા, મોકલી દો". */
const SEND_COMPANION_TOKENS = nfcSet([
  'please', 'it', 'now', 'do', 'the', 'form', 'go', 'ahead', 'everything', 'all', 'is', 'fine', 'good', 'ok', 'okay', 'yes', 'haan', 'ji', 'karo', 'kar', 'kijiye', 'sab', 'theek', 'hai',
  'to', 'counter', 'i', 'am', "i'm", 'we', 'are', 'de', 'dijiye', 'kari', 'karjo', 'aapo', 'badhu', 'barabar', 'che', 'chhe', 'have', 'par', 'pe', 'correct', 'right',
  'हाँ', 'हां', 'करो', 'कर', 'दो', 'दीजिए', 'कीजिए', 'करें', 'जी', 'सब', 'ठीक', 'है', 'अब', 'काउंटर', 'पर', 'को', 'सही',
  'હા', 'કરો', 'આપો', 'જી', 'બધું', 'બરાબર', 'છે', 'હવે', 'કરી', 'દો', 'કાઉન્ટર', 'પર', 'ને', 'સાચું',
]);

/** The sentence without its "nothing to change" parts, and whether there were any. */
function withoutNoChange(raw: string): { rest: string; noChange: boolean } {
  let rest = raw.normalize('NFC');
  for (const re of NO_CHANGE_PATTERNS) rest = rest.replace(re, ' , ');
  return { rest, noChange: rest !== raw.normalize('NFC') };
}

/** A send word, or a two-word send phrase, among these words. */
function sendWordIn(toks: string[]): boolean {
  if (toks.some((tk) => SEND_TOKENS.has(tk))) return true;
  return SEND_PAIRS.some(([a, b]) => toks.some((tk, i) => tk === a && toks[i + 1] === b));
}

/** What a sentence said at the review means for sending the form. */
export interface SendCheck {
  /** The form should go now. */
  send: boolean;
  /** The person asked for the form to be read out again first. */
  read: boolean;
  /**
   * Something in the sentence says "not yet" (a sequence, a read or check cue): a yes in it is not a send either
   * ("ok, let me check first"). A question mark or "me" / "a copy" stop only a send word, not a plain yes.
   */
  holdsYes: boolean;
  /** A send word that something above stops ("ok, don't send it yet", "yes, send me a copy"): no yes either. */
  held: boolean;
  /** Short and nothing but a send ("send it", "done", "મોકલી દો", "no changes, submit"): code answers with no model call. */
  plain: boolean;
}

/**
 * What a sentence said at the review means for sending the form. A send word counts only as a whole word, and not with:
 * a sequence ("read it before you send it", "pehle check karna hai phir bhejna"), a read or check cue, someone else to
 * send it to ("send me a copy", "send it to my son"), a question ("done?"), a negation ("don't send it yet", "I haven't
 * finished checking"), a change or "wrong", or a call for the helper. "Done" alone (no send verb) does not send one part:
 * "done with the name, now the income", "નામ થઈ ગયું, હવે આવક", "done, next the date". "No changes" and its like are taken out first, so
 * "no changes, send it" and "કંઈ બદલવું નથી, મોકલી દો" send.
 */
export function sendCheck(text: string): SendCheck {
  const raw = text.trim();
  const { rest, noChange } = withoutNoChange(raw);
  const toks = tokenize(rest);
  const low = rest.toLowerCase();
  const hasSend = sendWordIn(toks);
  const read = toks.some((tk) => READ_TOKENS.has(tk)) || READ_AGAIN_PATTERN.test(low);
  const holdsYes = read || toks.some((tk) => SEQUENCE_TOKENS.has(tk) || CHECK_TOKENS.has(tk));
  const blocked =
    holdsYes || /[?？]/.test(raw) || toks.some((tk) => RECIPIENT_TOKENS.has(tk) || NEGATION_TOKENS.has(tk) || NOT_NOW_TOKENS.has(tk)) ||
    changeCue(rest) || saysWrong(rest) || asksInWords(rest) || wordHit(low, toks, CALL_TERMS);
  // Only "done" / "ho gaya" with a next part or one named detail, and no word for the whole form: that part is done, not the form.
  const explicit = toks.some((tk) => SEND_TOKENS.has(tk) && !COMPLETION_TOKENS.has(tk));
  const partial = hasSend && !explicit && (toks.some((tk) => NEXT_TOKENS.has(tk)) || (toks.some((tk) => DETAIL_TOKENS.has(tk)) && !toks.some((tk) => WHOLE_FORM_TOKENS.has(tk))));
  const send = hasSend && !blocked && !partial;
  const plain = send && toks.length <= (noChange ? 5 : 6) && toks.every((tk) => SEND_TOKENS.has(tk) || SEND_PAIR_TOKENS.has(tk) || SEND_COMPANION_TOKENS.has(tk));
  return { send, read, holdsYes, held: hasSend && !send, plain };
}
