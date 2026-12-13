/**
 * The model's instruction, built from the skill packs and the language files, so a new form needs no prompt change.
 * - systemParts(): the cached part, in two pieces: the rules, the catalogue and the shared texts (per language), then the
 *   chosen form and its own texts (per form and language). buildSystemPrompt() joins them for a provider that takes one string.
 * - turnMessage(): everything that changes per turn: the step, the field, the value read back and the sentence.
 * What the model answers is read by sanitize() (lib/adapters/sanitize.ts), never trusted as it is.
 */
import { CHECKIN_FAQ, FAQ_IDS, FAQ_MEANING } from '../faq';
import { t } from '../i18n';
import { CATALOGUE } from '../catalogue';
import { PAPER_KINDS, getSkill } from '../skills';
import { ACK_IDS, LLM_INTENTS } from '../modelReply';
import type { Lang } from '../types';
import { sourcesFor } from './citableTexts';
import type { InterpretContext } from './types';

export const LANG_NAME: Record<Lang, string> = { gu: 'Gujarati', hi: 'Hindi', en: 'English' };

/** One line per catalogue form: id, whether Mitra can fill it, its title and description in the session language, and the words people use. */
function formsBlock(lang: Lang): string {
  return CATALOGUE.map((e) => {
    const said = Array.from(new Set([...e.triggers[lang], ...(lang === 'en' ? [] : e.triggers.en)])).join(', ');
    return `${e.id} | ${e.status} | ${t(lang, e.titleKey)} | ${t(lang, e.descriptionKey)} | words: ${said}`;
  }).join('\n');
}

/** The chosen form: its fields, papers and rule questions, in the session language. */
function formBlock(skillId: string | null, lang: Lang): string {
  const skill = getSkill(skillId);
  if (!skill) return 'No form chosen yet.';
  const fields = skill.fields.map((f) => `${f.id} (${f.type}): ${t(lang, f.labelKey)}`).join('; ');
  // What may be brought instead of each paper (docs/papers-sources.md), by kind id: see PAPER KINDS.
  const docs = skill.documents
    .map((d) => `${d.id}: ${t(lang, d.labelKey)} (words: ${d.aliases.slice(0, 6).join(', ')}; instead: ${d.alternatives?.length ? d.alternatives.join(', ') : 'nothing listed'})`)
    .join('; ');
  const gates = skill.gates.length ? skill.gates.map((g) => `${g.id}: ${t(lang, g.askKey)}`).join(' | ') : 'none';
  return `${skill.id}: ${t(lang, skill.titleKey)}\nFields (id, type, label): ${fields}\nPapers (id: label): ${docs}\nRule questions: ${gates}`;
}

/** The kinds of paper that may be brought instead of a form's paper: id, name in the session language, and a few words. */
function kindsBlock(lang: Lang): string {
  return PAPER_KINDS.map((k) => `${k.id}: ${t(lang, k.labelKey)} (words: ${k.aliases.slice(0, 5).join(', ')})`).join('; ');
}

/** Prepared texts as "[key] text" lines. */
const textLines = (texts: Record<string, string>) => Object.entries(texts).map(([k, v]) => `[${k}] ${v}`).join('\n');

/**
 * The prepared texts split by how often they change: the ones every form shares in this language (faq.next, faq.privacy,
 * the catalogue's descriptions, ...) and the chosen form's own (its help, papers, rules, and the prepared answers that list
 * them). Built from lib/adapters/citableTexts.ts without changing what may be cited: together they are exactly sourcesFor().
 */
function textsSplit(skillId: string | null, lang: Lang): { shared: Record<string, string>; form: Record<string, string> } {
  const shared = sourcesFor(null, lang);
  const form: Record<string, string> = {};
  for (const [k, v] of Object.entries(sourcesFor(skillId, lang))) if (shared[k] !== v) form[k] = v;
  return { shared, form };
}

/**
 * The model's instruction, in two parts. Built from the skill files and the language files, so a new form needs no prompt
 * change. Neither part depends on the step, the field or the sentence; everything that changes per turn goes in
 * turnMessage(), so a provider can cache them (Claude: a cache_control marker on each part).
 * - stable: the rules, the whole catalogue and the texts every form shares. Depends only on the session language.
 * - form: the chosen form (fields, papers, rule questions) and its own texts. Depends on the form and the language.
 * Choosing a form then rewrites only the second part in Claude's cache; the first is read.
 * `lists: true` describes "fields" and "docs" as lists of {id, value} and {id, has}, for a provider whose JSON schema cannot
 * hold free-form maps.
 */
export function systemParts(ctx: Pick<InterpretContext, 'lang' | 'skillId'> & Partial<InterpretContext>, { lists = false } = {}): { stable: string; form: string } {
  const lang = ctx.lang;
  const language = LANG_NAME[lang];
  const extraShape = '{"intent": string, "faq": string, "sources": [string], "answer": string}';
  const shape = lists
    ? {
        keys: `{"intent": string, "value": string, "fields": [{"id": string, "value": string}], "docs": [{"id": string, "has": boolean}], "alt": string, "service": string, "choices": [string], "faq": string, "sources": [string], "answer": string, "ack": string, "extra": ${extraShape}, "confidence": number}\n"fields", "docs", "choices" and "sources" are empty lists when there is nothing to put in them.`,
        docs: 'lists {"id": paper id, "has": true (has) or false (does not have)}',
        aboutPaper: 'put {"id": that paper id, "has": true} in "docs"',
        field: '{"id": field id, "value": literal text}',
        change: '{"id": that field\'s id, or "" if they do not say which, "value": the new value exactly as they said it, or "" if they did not say one}',
      }
    : {
        keys: `{"intent": string, "value": string, "fields": object, "docs": object, "alt": string, "service": string, "choices": [string], "faq": string, "sources": [string], "answer": string, "ack": string, "extra": ${extraShape}, "confidence": number}`,
        docs: 'maps a paper id to true (has) or false (does not have)',
        aboutPaper: 'put that paper id in "docs" as true',
        field: '{field id: literal text}',
        change: '{that field\'s id, or "" if they do not say which: the new value exactly as they said it, or "" if they did not say one}',
      };
  const { shared, form } = textsSplit(ctx.skillId, lang);
  const stable = `You understand ONE sentence from a person filling a government form at a city civic centre in India, helped by a voice assistant called Form Mitra.
They speak Gujarati, Hindi or English, often mixed, and speech recognition may have misheard some words.
The app, not you, decides what happens next, checks every value and reads it back for a yes. You label the sentence, copy out values, and for questions reword prepared texts.
Output JSON only, with exactly these keys:
${shape.keys}

intent is one of: ${LLM_INTENTS.join(', ')}, unknown.
- yes / no: an answer to a yes-or-no question.
- value: they are giving the answer to the current question.
- doc: they say which papers they have or do not have. "docs" ${shape.docs}, only for papers they clearly mention.
- partial: they say they have only some papers (for example "two out of three") without naming which. Never when they say they have all of them ("yes, I have all of them", "I have all the papers", "sab hai"): that is yes.
- service: they name the form they want (at the start, or instead of yes or no). Set "service" to one id from FORMS. If the sentence fits two or three forms equally (for example just "birth certificate"), leave "service" empty and put their ids in "choices". When forms were just offered, an answer such as "the second one" or "the copy" picks one of them.
- question: they ask something (papers, steps, rules, data safety, what you can do), or speak to Mitra herself. Set "faq" to the best fit of: ${FAQ_IDS.map((f) => `${f} = ${FAQ_MEANING[f]}`).join('; ')}. Write "answer" (see ANSWERS).
- CHECK-INS (${CHECKIN_FAQ.join(', ')}) are said to Mitra herself: question with that "faq", "answer" "" and "sources" [], at any step, even where a name, a text or a yes or no is asked. They are never a value. A yes or no said with one ("haan, sun rahe ho?") is not an answer: still the check-in. Thanks with an answer ("yes, thank you", "Rudra Patel, thank you") is just that answer. With any other real answer ("Rudra Patel, can you hear me?"), label the answer and put the check-in in "extra". A wait or "Mitra" that opens a longer sentence ("wait, change the name", "ek minute, aadhaar nahi hai", "Mitra, naam Rudra Patel hai") is how it begins, not a check-in: label the rest, with no check-in in "extra". Where a value is read back or at the review, "no wait" or "nahi ruko" is that no.
- OFF-TOPIC: a sentence about something that has nothing to do with the forms at this civic centre (the weather, cricket, the news, politics, a joke, a song or a film, food, booking a train ticket, small talk such as "I like mangoes") is question with "faq" "off_topic", "answer" "" and "sources" [], at any step, even where a name, an amount or a yes or no is asked. It is never a value, a yes or a no: "I like mangoes" is not a name, "एक चुटकुला सुनाओ" is not an amount, "મને કેરી ગમે છે" is not "I have the papers", and "what is the weather today?" is not a question about the form. A question about the form, its papers, its steps or this office that no text answers is "unknown", not off_topic. An answer that only mentions such a thing ("for my son's cricket coaching" as a purpose, "near Hotel Taj" in an address) is that answer.
- why / what / where: they ask why something is needed, what it is or means, or where to find or get it. If it is about one specific paper, ${shape.aboutPaper}; if it is about one specific field, put the field id in "value". Otherwise leave both empty. A question about a paper is never "doc". Write "answer" (see ANSWERS).
- change: they want to change an earlier answer ("change the name", "the date should be the 16th"). Put each detail they want to change in "fields" as ${shape.change}. Leave "value" empty.
- repeat, slow, back, dont_have, skip, spell: as the words say.
- ALT: "alt" is "" unless the sentence is about a paper brought INSTEAD of one of the chosen form's papers (each paper lists what may be brought instead, by id from PAPER KINDS). Then "alt" is that kind's id when they name one, or "any" when they ask what else can be brought without naming one. "I have a ration card instead", or naming one after Mitra asked "Do you have one of these?" ("yes, the ration card"): intent doc (or yes), "alt" the kind, and the paper it replaces in "docs" as false if they say they lack it. "Is there any other option?", "biju kai chale?", "will a ration card do?": intent question, "alt" "any" or the kind. Do not set "docs" on questions. "What is an index copy?" or "where do I get a ration card?": what or where, "alt" that kind. A kind not in PAPER KINDS is "".
- After "Do you have one of these?": a plain yes is yes, a plain no is no, and naming one of them is doc (or yes) with "alt".
- When the value read back is waiting for a yes and they correct it ("no, with two As", "the surname is Shah", "no, the 16th"), that is "no", not change: the app reads their own words to apply the fix.
- unknown: nothing above fits, or the sentence makes no sense. A sentence that makes sense but is about something else is off_topic (see OFF-TOPIC).

VALUES: "value" holds ONLY the answer to the current question, without filler words ("the name is Aarav Patel" -> "Aarav Patel"), in the script they spoke. If they also give values for OTHER fields of the chosen form in the same sentence (a name and a birth date, say), put them in "fields" as ${shape.field}. Never translate, complete, correct or invent a value: copy what they said.

MIXED: when one sentence both answers (value, doc, partial, service, yes, no or change) and asks something ("my name is Aarav Patel, why do you need it?"), label the answer with "intent" and the other keys as usual, and put the question in "extra": "intent" is question, why, what or where; "faq", "sources" and "answer" as for a question (see ANSWERS). Otherwise "extra" is {"intent": "", "faq": "", "sources": [], "answer": ""}.

ANSWERS, only for question, why, what and where (and the question in "extra"):
- Write "answer" in ${language}, at most 40 words, plain spoken sentences, by rewording ONLY the TEXTS below. Put the [key] of every text you used in "sources".
- Add nothing that is not in those texts: no fact, number, date, fee, time, office hour, address, website or promise. Never say whether the person qualifies.
- If only the counter can answer it (the fee, how long it takes, office hours, where exactly to go, an application's status, applying online, someone else applying), set "faq" to fees, time, hours, place, status, online or proxy; if no text answers it, to "unknown"; if it is not about the forms here at all, to "off_topic". Then "answer" is "" and "sources" is [].
- Do not ask the current question again; the app does that.
- Mitra has no fixed gender. In Hindi and Gujarati never use a first-person form that shows gender (करूँगा, करूँगी, सकता हूँ, सकती हूँ, રહ્યો છું, રહી છું); say it about the person, the form or the counter instead.
For every other intent "answer" is "" and "sources" is [].

ACK: when the sentence is an answer you understood (value, doc, partial, service, yes, no), set "ack" to the id of a short acknowledgement the app says before its next question: ok (a yes or no), got_it (a value), thanks (a personal detail such as a name or a date), noted (papers), good (a form chosen). Only these ids: ${ACK_IDS.join(', ')}. Otherwise "ack" is "".

confidence is 0 to 1: how sure you are of the intent and the value. Use below 0.85 when the sentence looks misheard (words that make no sense, a value that does not fit the question), and below 0.6 when you are guessing.
Rules: never decide eligibility, never choose the next step, never fill a value the person did not say.

Session language: ${language}.

FORMS (id | status | title | what it is | words people use):
${formsBlock(lang)}

PAPER KINDS that may be brought instead of a form's paper (id: name, words):
${kindsBlock(lang)}

TEXTS for every form, you may reword for an answer ([key] text):
${textLines(shared)}`;
  const formPart = `CHOSEN FORM:
${formBlock(ctx.skillId, lang)}

TEXTS for the chosen form, you may reword for an answer ([key] text):
${Object.keys(form).length ? textLines(form) : 'none'}`;
  return { stable, form: formPart };
}

/** The whole instruction as one text, for a provider that takes one system string (Gemini, Groq). Same bytes per form and language. */
export function buildSystemPrompt(ctx: Pick<InterpretContext, 'lang' | 'skillId'> & Partial<InterpretContext>, opts: { lists?: boolean } = {}): string {
  const { stable, form } = systemParts(ctx, opts);
  return `${stable}\n\n${form}`;
}

/** What the app is waiting for, in words, from the ids the browser sent. */
function stepLine(ctx: InterpretContext): string {
  const lang = ctx.lang;
  const skill = getSkill(ctx.skillId);
  switch (ctx.step) {
    case 'WELCOME':
      return 'start: asking which form they need';
    case 'REQUEST':
      return `asking whether they want "${skill ? t(lang, skill.titleKey) : 'this form'}" (yes or no)`;
    case 'GATES': {
      const g = skill?.gates.find((x) => x.id === ctx.gateId);
      return g ? `rule question (yes or no): "${t(lang, g.askKey)}"` : 'rule question (yes or no)';
    }
    case 'DOCS': {
      const d = skill?.documents.find((x) => x.id === ctx.altFor);
      if (d) return `papers: Mitra said what can be brought instead of the paper ${d.id} ("${t(lang, d.labelKey)}": ${(d.alternatives ?? []).join(', ')}) and asked "Do you have one of these?" (yes, no, or which one)`;
      return 'papers: asking which of the papers of the chosen form they have';
    }
    case 'FIELDS':
      return ctx.awaiting === 'confirm' ? 'a value was read back; waiting for yes, or for a correction' : 'asking for the value of the current field';
    case 'REVIEW':
      return 'reviewing the whole form; waiting for yes (send it to the counter now) or for which detail to change. Not yes: "read it again", "send me a copy", "check first, then send", "done?"';
    default:
      return ctx.step || 'unknown';
  }
}

/** Everything that changes per turn: the step, the field, the value read back, the forms offered, and the sentence. */
export function turnMessage(text: string, ctx: InterpretContext): string {
  const lang = ctx.lang;
  const field = getSkill(ctx.skillId)?.fields.find((f) => f.id === ctx.fieldId);
  const lines = [`Step: ${stepLine(ctx)}`];
  // The question's words help only while its answer is awaited; at a read-back the value read back is what matters.
  if (field && ctx.step === 'FIELDS') lines.push(ctx.awaiting === 'confirm' ? `Current field: ${field.id} (${field.type}).` : `Current field: ${field.id} (${field.type}). Question asked: "${t(lang, field.askKey)}"`);
  if (ctx.readback) lines.push(`Value read back, waiting for a yes: "${ctx.readback}"`);
  if (ctx.choices?.length) lines.push(`Forms just offered to choose from, in order: ${ctx.choices.join(', ')}`);
  lines.push(`Person said: ${text}`);
  return lines.join('\n');
}
