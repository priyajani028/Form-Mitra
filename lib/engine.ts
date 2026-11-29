import type { Answer, FaqId, Interp, Lang, Mood, Out, Say, Session, Skill, SkillField } from './types';
import { t } from './i18n';
import { catalogueEntry, getSkill, matchSkill, officeKey, pickFromChoices, READY_SKILLS, routeRequest } from './skills';
import { formatDate, groupIndian, nameForms, parseByType, type Parsed } from './parsers';
import { spellLetters, toGujarati, toLatin } from './speller';
import { asksInWords, faqSays, faqTopic, matchFaq, saidAsWritten } from './faq';
import { askKindOf, saysWrong, stripPolarity } from './intents';
import { ASK_BELOW, FLAG_BELOW, LLM_ACK } from './thresholds';
import { correctDate, correctName, nameWords, spellWord, type NameCorrection, type NameValue } from './corrections';
import type { NameSpot } from './types';

export function newSession(lang: Lang): Session {
  return {
    lang,
    step: 'WELCOME',
    skillId: null,
    gateIdx: 0,
    blocked: false,
    docMode: 'all',
    docIdx: 0,
    docs: {},
    fieldIdx: 0,
    awaiting: 'value',
    pending: null,
    pendingLatin: null,
    pendingLocal: null,
    prefill: {},
    answers: {},
    editing: false,
    retries: 0,
  };
}

const clone = (s: Session): Session => JSON.parse(JSON.stringify(s)) as Session;

const sayK = (lang: Lang, key: string, vars?: Record<string, string | number>, focus?: string): Say => ({
  key,
  text: t(lang, key, vars),
  fixed: !vars,
  focus,
});

export function skillOf(s: Session): Skill | null {
  return getSkill(s.skillId);
}

export function currentField(s: Session): SkillField | null {
  const sk = skillOf(s);
  return sk ? sk.fields[s.fieldIdx] ?? null : null;
}

/** What the screen and the voice show for a stored value. */
export interface ValueView {
  display: string;
  spoken: string;
  parts: string[];
  /** Names: the Gujarati and English spellings, shown on two lines. */
  names?: { local: string; latin: string };
}

export type ValueLike = Pick<Answer, 'value'> & { latin?: string | null; local?: string | null };

export function describeValue(s: Session, field: SkillField, v: ValueLike): ValueView {
  const lang = s.lang;
  const value = v.value;
  // A private number never goes into what Mitra says (Say.text may be sent to a voice service): only its last four digits.
  if (field.sensitive) {
    const tail = value.replace(/\D/g, '').slice(-4).split('').join(' ');
    return { display: value, spoken: t(lang, 'privacy.ending', { digits: tail }), parts: [value] };
  }
  if (field.type === 'regno') {
    const [letter, year, serial] = value.split('/');
    return { display: value, spoken: `${letter}, ${year}, ${Array.from(serial ?? '').join(' ')}`, parts: [letter, year, serial].filter(Boolean) as string[] };
  }
  if (field.type === 'date') {
    const d = formatDate(value, lang);
    return { display: d, spoken: d, parts: [] };
  }
  if (field.type === 'amount') {
    const g = groupIndian(value);
    return { display: `₹ ${g}`, spoken: `${g} ${t(lang, 'unit.rupees')}`, parts: [`₹ ${g}`] };
  }
  if (field.type === 'text') return { display: value, spoken: value, parts: [value] };
  if (field.type === 'digits') {
    // Read in groups of four, digit by digit, so a long number is easy to check by ear and by eye.
    const groups = value.match(/.{1,4}/g) ?? [value];
    return { display: groups.join(' '), spoken: groups.map((g) => Array.from(g).join(' ')).join(', '), parts: groups };
  }
  const forms = v.latin && v.local ? { latin: v.latin, local: v.local } : nameForms(value);
  const same = forms.latin.toLowerCase() === forms.local.toLowerCase();
  return { display: same ? forms.local : `${forms.local}\n${forms.latin}`, spoken: value, parts: [], names: forms };
}

export function rowValue(s: Session, field: SkillField): string {
  const a = s.answers[field.id];
  if (!a || a.skipped || !a.value) return '';
  return describeValue(s, field, a).spoken;
}

/** Compact on-screen text for a stored value (summary list). Names show both spellings. */
export function rowDisplay(s: Session, field: SkillField): string {
  const a = s.answers[field.id];
  if (!a || a.skipped || !a.value) return '';
  return describeValue(s, field, a).display.replace(/\n/g, ' · ');
}

export function missingDocs(s: Session): string[] {
  const sk = skillOf(s);
  return sk ? sk.documents.filter((d) => s.docs[d.id] === false).map((d) => d.id) : [];
}

export function missingFields(s: Session): string[] {
  const sk = skillOf(s);
  if (!sk) return [];
  return sk.fields.filter((f) => !s.answers[f.id] || !s.answers[f.id].confirmed).map((f) => f.id);
}

/** Total and current position for the progress bar. */
export function progress(s: Session): { n: number; total: number } {
  const sk = skillOf(s);
  const gates = sk?.gates.length ?? 0;
  const fields = sk?.fields.length ?? 0;
  const total = gates + 1 + fields + 1;
  let n = 0;
  if (s.step === 'WELCOME' || s.step === 'REQUEST') n = 0;
  else if (s.step === 'GATES') n = s.gateIdx;
  else if (s.step === 'DOCS') n = gates;
  else if (s.step === 'FIELDS') n = gates + 1 + s.fieldIdx;
  else n = total;
  return { n, total };
}

export function expectsYesNo(s: Session): boolean {
  // Stopped at a failed rule check, Mitra has just offered the desk helper: a "yes" takes the offer.
  if (s.blocked) return true;
  if (s.step === 'REQUEST' || s.step === 'GATES' || s.step === 'DOCS' || s.step === 'REVIEW') return true;
  if (s.step === 'FIELDS' && s.awaiting === 'confirm') return true;
  return false;
}

/** Mitra keeps listening after a failed rule check too, so "go back", "why" or "help" can be said. */
export function expectsInput(s: Session): boolean {
  return s.step !== 'PRINT';
}

/** After a second failed try at a field (unclear, or an unsure value turned down twice), the screen offers typing and the desk helper. */
export function offersTyping(s: Session): boolean {
  const f = currentField(s);
  if (s.step !== 'FIELDS' || !f || s.awaiting !== 'value') return false;
  return s.retries >= 2 || (s.unsure?.field === f.id && s.unsure.misses >= 2);
}

/** The rule question the person did not pass, while they are stopped at it. */
export function failedGate(s: Session): Skill['gates'][number] | null {
  return s.blocked && s.step === 'GATES' ? skillOf(s)?.gates[s.gateIdx] ?? null : null;
}

/**
 * A failed rule check is never a dead end: the pack's own text explains the rule and ends with "the counter decides",
 * then Mitra offers the desk helper and a way back. It never gives a verdict.
 */
function blockedSays(s: Session): Say[] {
  return [sayK(s.lang, failedGate(s)?.failKey ?? 'gate.fail'), sayK(s.lang, 'gate.handoff')];
}

/** "I speak Gujarati, Hindi or English", one line in each language, each spoken in its own voice. */
function otherLangSays(): Say[] {
  return (['gu', 'hi', 'en'] as Lang[]).map((l) => ({ ...sayK(l, 'lang.unsupported'), lang: l }));
}

/** After a side remark (the helper, a restart hint): the current question again, or the services at the start. Nothing while stopped at a rule or reviewing. */
function askAgain(s: Session): Say[] {
  if (s.step === 'WELCOME') return [welcomeOptions(s.lang)];
  return s.blocked || s.step === 'REVIEW' || s.step === 'PRINT' ? [] : promptFor(s);
}

/** Two ready forms as examples; the rest are on the list on screen, so Mitra does not read out every title. */
const servicesList = (lang: Lang) => READY_SKILLS.slice(0, 2).map((x) => t(lang, x.titleKey)).join(', ');
const welcomeOptions = (lang: Lang): Say => sayK(lang, 'welcome.options', { list: servicesList(lang) });
const titleOf = (lang: Lang, id: string): string => t(lang, catalogueEntry(id)?.titleKey ?? getSkill(id)?.titleKey ?? id);
const whichOne = (lang: Lang, ids: string[]): Say => sayK(lang, 'catalogue.which', { list: ids.map((id) => titleOf(lang, id)).join(', ') });

function reviewSays(s: Session): Say[] {
  const sk = skillOf(s)!;
  const lang = s.lang;
  const out: Say[] = [sayK(lang, 'review.intro')];
  for (const f of sk.fields) {
    const v = rowValue(s, f);
    out.push(sayK(lang, 'review.row', { label: t(lang, f.labelKey), value: v || t(lang, 'print.empty') }, f.id));
  }
  out.push(sayK(lang, missingFields(s).length ? 'review.missing' : 'review.done'));
  return out;
}

const docName = (s: Session, id: string): string => {
  const d = skillOf(s)?.documents.find((x) => x.id === id);
  return d ? t(s.lang, d.labelKey) : id;
};
const undecidedDocs = (s: Session): string[] => skillOf(s)?.documents.filter((d) => s.docs[d.id] === undefined).map((d) => d.id) ?? [];

export function promptFor(s: Session): Say[] {
  const lang = s.lang;
  const sk = skillOf(s);
  if (s.blocked) return blockedSays(s);
  switch (s.step) {
    case 'WELCOME':
      return s.choices?.length ? [whichOne(lang, s.choices)] : [sayK(lang, 'greet')];
    case 'REQUEST':
      return sk ? [sayK(lang, sk.confirmKey)] : [welcomeOptions(lang)];
    case 'GATES':
      return sk && sk.gates[s.gateIdx] ? [sayK(lang, sk.gates[s.gateIdx].askKey)] : [];
    case 'DOCS': {
      if (s.docMode === 'which') return [sayK(lang, 'docs.which')];
      if (s.docMode === 'rest') return [sayK(lang, 'docs.rest')];
      if (s.docMode === 'each') {
        const id = sk?.documents[s.docIdx]?.id;
        return id ? [sayK(lang, 'doc.one.ask', { doc: docName(s, id) })] : [];
      }
      return [sayK(lang, 'docs.ask')];
    }
    case 'FIELDS': {
      const f = currentField(s);
      if (!f) return [];
      if (s.awaiting === 'confirm' && s.pending) return readback(s, f);
      return [sayK(lang, f.askKey)];
    }
    case 'REVIEW':
      return reviewSays(s);
    case 'PRINT':
      return [sayK(lang, 'declaration'), sayK(lang, 'print.ready')];
  }
}

/** Reads the pending value back. A name spells its first word letter by letter, then says the whole name. */
function readback(s: Session, f: SkillField, plain = false): Say[] {
  const fix = activeFix(s, f);
  if (fix) return fixPrompt(s, fix);
  const d = describeValue(s, f, { value: s.pending ?? '', latin: s.pendingLatin, local: s.pendingLocal });
  if (f.type === 'person_name') {
    const spelled = plain ? '' : spellWord(d.names?.latin ?? '');
    return [spelled ? sayK(s.lang, 'readback.person_name', { spelled, value: d.spoken }) : sayK(s.lang, 'readback.person_name.plain', { value: d.spoken })];
  }
  return [sayK(s.lang, `readback.${f.type}`, { value: d.spoken })];
}

const pendingName = (s: Session): NameValue => ({ value: s.pending ?? '', latin: s.pendingLatin ?? toLatin(s.pending ?? ''), local: s.pendingLocal ?? toGujarati(s.pending ?? '') });

/** The name correction in progress, if it still belongs to this field and this pending value. */
function activeFix(s: Session, f: SkillField): 'which' | NameSpot | null {
  const x = s.fixing;
  if (!x || f.type !== 'person_name' || s.step !== 'FIELDS' || s.awaiting !== 'confirm' || x.field !== f.id || x.pending !== s.pending) return null;
  return x.part;
}

/** "Which part is wrong?", or "What should Patel be?" for the part chosen, or "Please say the surname" for a missing one. */
function fixPrompt(s: Session, part: 'which' | NameSpot): Say[] {
  if (part === 'which') return [sayK(s.lang, 'fix.which')];
  const w = nameWords(pendingName(s))[part.at];
  if (part.insert || !w) return [sayK(s.lang, 'fix.add', { part: t(s.lang, `part.${part.part ?? 'last'}`) })];
  return [sayK(s.lang, 'fix.part', { word: w.value })];
}

function mk(s: Session, say: Say[], mood: Mood = 'speaking', extra: Partial<Out> = {}): Out {
  return { session: s, say, mood, ...extra };
}

/** Starts asking the field at s.fieldIdx. A value heard earlier is read back instead of asked again. */
function enterField(s: Session): Say[] {
  const f = currentField(s);
  if (!f) return [];
  const pre = s.prefill[f.id];
  s.retries = 0;
  if (pre && !s.answers[f.id]?.confirmed) {
    delete s.prefill[f.id];
    s.awaiting = 'confirm';
    s.pending = pre.value;
    s.pendingLatin = pre.latin ?? null;
    s.pendingLocal = pre.local ?? null;
    return [sayK(s.lang, 'prefill.heard'), ...readback(s, f)];
  }
  s.awaiting = 'value';
  s.pending = null;
  s.pendingLatin = null;
  s.pendingLocal = null;
  return [sayK(s.lang, f.askKey)];
}

function startFields(s: Session): Say[] {
  s.step = 'FIELDS';
  s.fieldIdx = 0;
  s.editing = false;
  return enterField(s);
}

function afterField(s: Session): Say[] {
  const sk = skillOf(s)!;
  s.pending = null;
  s.pendingLatin = null;
  s.pendingLocal = null;
  s.fixing = null;
  s.retries = 0;
  if (s.editing || s.fieldIdx + 1 >= sk.fields.length) {
    s.editing = false;
    s.step = 'REVIEW';
    return reviewSays(s);
  }
  s.fieldIdx += 1;
  return enterField(s);
}

type HelpKind = 'why' | 'what' | 'where';

/**
 * The model's answer to a question, when it wrote one: a rewording of prepared texts that the server checked against the
 * texts it supplied (lib/adapters/guards.ts). Said like any other line, but never as a fixed clip. A question only the
 * counter can answer (fees, time, hours, where to go, status, online, someone else applying, anything else) never gets the
 * model's words: its prepared text is said as written (COUNTER_FAQ in lib/faq.ts).
 */
function modelAnswer(i: Interp): Say[] | null {
  if (!i.answer || saidAsWritten(i.faq)) return null;
  return [{ key: 'answer', text: i.answer, fixed: false }];
}

/**
 * Prepared help for the thing the person is asking about: a field or a paper they name, otherwise whatever is on screen.
 * The texts live in i18n/ and are chosen by id, so nothing here is made up and the form's state never changes.
 */
function helpFor(s: Session, kind: HelpKind, i: Interp): Say[] {
  const written = modelAnswer(i);
  if (written) return written;
  const lang = s.lang;
  const sk = skillOf(s);
  const fieldId = i.field ?? i.value;
  const named = sk?.fields.find((f) => f.id === fieldId);
  const docId = i.doc ?? Object.keys(i.docs ?? {})[0];
  const paper = sk?.documents.find((d) => d.id === docId);
  const forField = (f: SkillField): Say => sayK(lang, kind === 'why' ? f.whyKey : kind === 'what' ? f.whatKey : f.whereKey ?? f.whatKey);
  if (named) return [forField(named)];
  if (paper) return [sayK(lang, `doc.${kind}.${paper.id}`)];
  if (s.step === 'FIELDS') {
    const f = currentField(s);
    if (f) return [forField(f)];
  }
  if (s.step === 'GATES') return [sayK(lang, kind === 'why' ? 'help.why.gate' : 'help.what.gate')];
  if (s.step === 'DOCS') return [sayK(lang, `help.${kind}.docs`)];
  return [sayK(lang, 'help.default')];
}

/** Remembers values the person gave before their turn (a name and a date in one breath), after checking each with its parser. */
function absorb(s: Session, sk: Skill, i: Interp): void {
  const skip = s.step === 'FIELDS' && s.awaiting === 'value' ? currentField(s)?.id : undefined;
  const found: Record<string, string> = { ...(i.fields ?? {}) };
  // Dates and registration numbers are recognisable inside a longer sentence, with no model needed.
  if (s.step === 'FIELDS' && s.awaiting === 'value') {
    for (const f of sk.fields) if ((f.type === 'date' || f.type === 'regno') && f.id !== skip && found[f.id] === undefined) found[f.id] = i.text;
  }
  for (const f of sk.fields) {
    const raw = found[f.id];
    if (raw === undefined || f.id === skip || s.answers[f.id]?.confirmed) continue;
    const p = parseByType(f.type, raw);
    if (p && (f.type !== 'text' || i.fields?.[f.id] !== undefined)) s.prefill[f.id] = { value: p.value, latin: p.latin, local: p.local };
  }
}

function faqFor(s: Session, i: Interp): Say[] {
  const id: FaqId = i.faq ?? matchFaq(i.text) ?? 'unknown';
  const skill = skillOf(s) ?? getSkill(matchSkill(i.text));
  return faqSays(s.lang, skill, id, i.text ? routeRequest(i.text).pick ?? undefined : undefined);
}

const ASKING = new Set(['question', 'why', 'what', 'where']);

/** Prepared texts named by key and said as written: the offline answer to a question about one paper or field (lib/intents.ts). */
function preparedSays(lang: Lang, keys: string[] | undefined): Say[] | null {
  const ok = (keys ?? []).filter((k) => /^(?:help|doc|faq)\./.test(k) && t(lang, k) !== k && !t(lang, k).includes('{'));
  return ok.length ? ok.map((k) => sayK(lang, k)) : null;
}

/**
 * The answer to a question, wherever it is asked: the model's checked rewording, else the prepared text for it. A question
 * about the form (why / what / where) gets the help for the field, paper or rule it is about; before a form is under way,
 * every question is answered from the prepared answers. Nothing here changes the session.
 */
function answerQuestion(s: Session, q: Interp): Say[] {
  const written = modelAnswer(q) ?? (q.answer ? null : preparedSays(s.lang, q.sources));
  if (written) return written;
  // "What is this?" at the form question: what that form is, from the catalogue.
  const about = q.intent === 'what' && s.step === 'REQUEST' ? catalogueEntry(s.skillId)?.descriptionKey : undefined;
  if (about) return [sayK(s.lang, about)];
  if (q.intent === 'question' || !skillOf(s) || s.step === 'WELCOME' || s.step === 'REQUEST' || s.step === 'PRINT') return faqFor(s, q);
  // Stopped at a failed rule check, "why?" is about that rule: its own text, which ends with "the counter decides".
  if (s.blocked && !q.field && !q.doc && !Object.keys(q.docs ?? {}).length) return [sayK(s.lang, failedGate(s)?.failKey ?? 'gate.fail')];
  return helpFor(s, q.intent as HelpKind, q);
}

/** Answers that already end by asking which form, so nothing needs asking after them at the start. */
const ASKS_FORM = new Set(['welcome.options', 'catalogue.which', 'catalogue.pick_one', 'faq.ask_form', 'faq.place.none']);

/**
 * After an answer to a question, the question that was waiting, asked again: the same prompt (while stopped at a failed rule,
 * the rule and the offer of the desk helper), except that at the review only its last line is said, not every row again.
 */
function resume(s: Session, said: Say[]): Say[] {
  if (s.step === 'PRINT') return [];
  if (s.step === 'WELCOME') {
    if (ASKS_FORM.has(said.at(-1)?.key ?? '')) return [];
    return [s.choices?.length ? whichOne(s.lang, s.choices) : sayK(s.lang, 'faq.ask_form')];
  }
  if (s.step === 'REVIEW') return reviewSays(s).slice(-1);
  const f = currentField(s);
  // A value heard unsurely is still asked as "Did you say …?".
  if (s.step === 'FIELDS' && f && s.awaiting === 'confirm' && s.pending && s.unsure?.field === f.id && s.unsure.pending) return doubtReadback(s, f);
  return promptFor(s);
}

/** A question answered, then the waiting question again (a line already said is not said twice). */
const answered = (s: Session, q: Interp): Say[] => {
  const said = answerQuestion(s, q);
  return [...said, ...resume(s, said).filter((r) => !said.some((x) => x.key === r.key && x.text === r.text))];
};

/**
 * A question said where a value was asked for ("kyon chahiye?", "આ શું છે?"), as the question it is: never kept as a name
 * or a purpose, even when a model labelled it a value. Null for a value. "Kahan" is also a name, so it alone does not ask.
 */
function questionInValue(f: SkillField, i: Interp): Interp | null {
  if (i.intent === 'set') return null;
  const said = i.fields?.[f.id] || i.value || i.text;
  if (!said || !asksInWords(said.replace(/\b(?:kahaan|kahan)\b/giu, ' '))) return null;
  // A registration number, date, amount or digit string that parses is a value, whatever else was said.
  if (f.type !== 'person_name' && f.type !== 'text' && parseByType(f.type, said)) return null;
  const topic = faqTopic(said);
  return topic ? { intent: 'question', text: said, faq: topic } : { intent: askKindOf(said) ?? 'what', text: said };
}

/** Which of the stored name spellings a typed or spoken correction replaces. */
function nameParsed(p: Parsed): Parsed {
  return p.latin && p.local ? p : { value: p.value, ...nameForms(p.value) };
}

/**
 * The one place where conversation state changes. The LLM never calls this directly: its labels arrive as an Interp and
 * are handled exactly like the offline rules' labels. Values are still parsed, read back from the templates and confirmed.
 */
export function step(s0: Session, i0: Interp): Out {
  return withQuestion(s0, i0, withAck(s0, i0, turn(s0, i0)));
}

/**
 * A question asked along with an answer (design C6: "yes, but why do you need it?", "Rudra Patel, is my data safe?"). The
 * answer is handled as usual; the question is answered before what comes next (after a short acknowledgement, if any). It
 * is answered about where the person was when they asked: the rule, field or paper they were looking at.
 */
function withQuestion(s0: Session, i: Interp, out: Out): Out {
  const x = i.extra;
  if (!x || !ASKING.has(x.intent) || i.masked || ASKING.has(i.intent) || s0.step === 'PRINT') return out;
  const at: Session = { ...clone(s0), lang: out.session.lang, skillId: s0.skillId ?? out.session.skillId };
  const q: Interp = { intent: x.intent, text: '', faq: x.faq, answer: x.answer, sources: x.sources };
  const said = answerQuestion(at, q).filter((a) => !out.say.some((b) => b.key === a.key));
  const lead = out.say[0]?.key === 'ack' ? 1 : 0;
  return said.length ? { ...out, say: [...out.say.slice(0, lead), ...said, ...out.say.slice(lead)] } : out;
}

/**
 * The model's acknowledgement ("Got it.") goes before the reply, but only when the turn moved forward: a value heard and
 * read back plainly, a value confirmed, a rule answered, papers noted, a form chosen. Never with a doubt, an error, an
 * unclear answer, a question or a hidden number, and never when LLM_ACK is off.
 */
function withAck(s0: Session, i: Interp, out: Out): Out {
  if (!LLM_ACK || !i.ack || i.masked || out.mood === 'confused') return out;
  const doubtful = (x: Say) => x.key.startsWith('readback.unsure') || x.key.startsWith('invalid.') || x.key === 'yesno.unclear' || x.key === 'confirm.unsure' || x.key === 'fix.got' || x.key === 'answer';
  if (!out.say.length || out.say.some(doubtful)) return out;
  const n = out.session;
  const moved =
    n.step !== s0.step || n.skillId !== s0.skillId || n.gateIdx !== s0.gateIdx || n.fieldIdx !== s0.fieldIdx ||
    n.awaiting !== s0.awaiting || n.pending !== s0.pending || JSON.stringify(n.docs) !== JSON.stringify(s0.docs);
  if (!moved || n.blocked) return out;
  return { ...out, say: [{ key: 'ack', text: i.ack, fixed: false }, ...out.say] };
}

function turn(s0: Session, i0: Interp): Out {
  const s = clone(s0);
  const lang = s.lang;
  const sk = skillOf(s);
  // ---- a private number was heard and hidden before it reached here (D9) ----
  // Nothing in that sentence is used. The first time Mitra explains why; after that it says a short line and asks again.
  if (i0.masked && s.step !== 'PRINT') {
    const f = s.step === 'FIELDS' && s.awaiting === 'value' && !s.blocked ? currentField(s) : null;
    const again = f ? [sayK(lang, 'privacy.masked_field', { field: t(lang, f.labelKey) })] : [sayK(lang, 'privacy.masked_short'), ...promptFor(s)];
    const say = s.privacyWarned ? again : [sayK(lang, 'privacy.masked'), ...promptFor(s)];
    s.privacyWarned = true;
    return mk(s, say);
  }
  let i = i0;
  if (i.intent === 'service' && s.step !== 'WELCOME' && s.step !== 'REQUEST') i = { ...i, intent: 'unknown' };

  // ---- global intents ----
  if (i.intent === 'lang' && i.lang) {
    s.lang = i.lang;
    return mk(s, [sayK(s.lang, 'lang.switched'), ...promptFor(s)], 'happy');
  }
  // A language Mitra does not speak: say which ones it does, in all three. Nothing changes, and the language is never switched silently.
  if (i.intent === 'unsupported_lang') return mk(s, otherLangSays(), 'confused');
  // The desk helper is called (the screen shows "Helper needed"; nothing is sent anywhere). The conversation carries on.
  // Stopped at a failed rule check, a "yes" takes the helper offer Mitra has just made.
  if (i.intent === 'human_help' || (s.blocked && i.intent === 'yes')) {
    s.helper = true;
    return mk(s, [sayK(lang, 'helper.calling'), ...askAgain(s)], 'happy');
  }
  // "Start again" by voice points to the button; it never wipes the session by itself.
  if (i.intent === 'restart') return mk(s, [sayK(lang, 'restart.hint'), ...askAgain(s)]);
  // A question is answered wherever the person is, and the question that was waiting is then asked again. Nothing else changes.
  // Before a form is under way (and after printing), "what is a non-availability certificate?" is a question like any other.
  if (i.intent === 'question' || (ASKING.has(i.intent) && (s.step === 'WELCOME' || s.step === 'REQUEST' || s.step === 'PRINT'))) return mk(s, answered(s, i));
  if (s.step === 'PRINT') return mk(s, [], 'idle');
  if (s.blocked) return blockedStep(s, i);
  if (i.intent === 'repeat') return mk(s, promptFor(s));
  if (i.intent === 'slow') return mk(s, promptFor(s), 'speaking', { slow: true });

  // ---- welcome and request ----
  if (s.step === 'WELCOME') {
    if (i.intent === 'service') return routeStep(s, i);
    return mk(s, [s.choices?.length ? whichOne(lang, s.choices) : welcomeOptions(lang)], 'confused');
  }
  if (s.step === 'REQUEST') {
    if (i.intent === 'yes') {
      s.step = sk && sk.gates.length ? 'GATES' : 'DOCS';
      s.gateIdx = 0;
      return mk(s, promptFor(s));
    }
    if (i.intent === 'no') {
      s.step = 'WELCOME';
      s.skillId = null;
      s.choices = undefined;
      return mk(s, [welcomeOptions(lang)]);
    }
    // Another form named instead of yes or no: route it like a new request.
    if (i.intent === 'service') {
      const r = i.value ? null : routeRequest(i.text);
      if (catalogueEntry(i.value) || r?.pick || r?.choices.length || offeredForms(i).length > 1) return routeStep(s, i);
    }
    return mk(s, [sayK(lang, 'yesno.unclear'), ...promptFor(s)], 'confused');
  }
  if (!sk) return mk(s, [sayK(lang, 'help.default')]);

  // Values given early are remembered, whatever the current question is.
  if (i.fields || (s.step === 'FIELDS' && s.awaiting === 'value')) absorb(s, sk, i);

  // ---- help and navigation that work everywhere ----
  if (i.intent === 'why' || i.intent === 'what' || i.intent === 'where') return mk(s, answered(s, i));
  if (i.intent === 'change' && (s.step === 'REVIEW' || s.step === 'FIELDS') && !correctsReadback(s, i)) {
    const idx = i.field ? sk.fields.findIndex((f) => f.id === i.field) : -1;
    if (idx >= 0) {
      s.step = 'FIELDS';
      s.fieldIdx = idx;
      s.awaiting = 'value';
      s.pending = null;
      s.pendingLatin = null;
      s.pendingLocal = null;
      s.editing = true;
      s.retries = 0;
      return mk(s, promptFor(s));
    }
    return mk(s, [sayK(lang, 'review.change')]);
  }
  if (i.intent === 'back') {
    if (s.step === 'FIELDS') {
      if (s.awaiting === 'confirm') {
        s.awaiting = 'value';
        s.pending = null;
        return mk(s, promptFor(s));
      }
      if (s.fieldIdx > 0) {
        s.fieldIdx -= 1;
        s.awaiting = 'value';
        return mk(s, promptFor(s));
      }
    }
    if (s.step === 'GATES' && s.gateIdx > 0) {
      s.gateIdx -= 1;
      return mk(s, promptFor(s));
    }
    if (s.step === 'REVIEW') {
      s.step = 'FIELDS';
      s.fieldIdx = sk.fields.length - 1;
      s.awaiting = 'value';
      return mk(s, promptFor(s));
    }
    return mk(s, [sayK(lang, 'back.none'), ...promptFor(s)]);
  }

  // ---- gates ----
  if (s.step === 'GATES') {
    const gate = sk.gates[s.gateIdx];
    if (i.intent === 'yes' || i.intent === 'no') {
      const ans = i.intent === 'yes';
      if (ans !== gate.pass) {
        s.blocked = true;
        return mk(s, blockedSays(s), 'confused');
      }
      if (s.gateIdx + 1 < sk.gates.length) {
        s.gateIdx += 1;
        return mk(s, promptFor(s));
      }
      s.step = 'DOCS';
      s.docMode = 'all';
      s.docIdx = 0;
      return mk(s, promptFor(s));
    }
    return mk(s, [sayK(lang, 'yesno.unclear'), ...promptFor(s)], 'confused');
  }

  // ---- documents ----
  if (s.step === 'DOCS') return docsStep(s, sk, i);

  // ---- fields ----
  if (s.step === 'FIELDS') {
    const f = currentField(s)!;

    // At a read-back, "नहीं है" or "નથી" turns the value down; it never skips the field.
    if (s.awaiting === 'confirm' && i.intent === 'dont_have') i = { ...i, intent: 'no' };
    if (i.intent === 'dont_have' || i.intent === 'skip') {
      s.answers[f.id] = { value: '', confirmed: false, skipped: true };
      const say = afterField(s);
      return mk(s, [sayK(lang, 'help.dont_have'), ...say]);
    }

    if (s.awaiting === 'confirm') return confirmUnsure(s, f, i);
    s.fixing = null; // a name correction never outlives its read-back

    // awaiting a value
    if (i.intent === 'value' || i.intent === 'unknown' || i.intent === 'yes' || i.intent === 'no' || i.intent === 'set') {
      const asked = questionInValue(f, i);
      if (asked) return mk(s, answered(s, asked));
      const parsed = parseValue(f, i);
      if (parsed) {
        s.awaiting = 'confirm';
        s.pending = parsed.value;
        s.pendingLatin = parsed.latin ?? null;
        s.pendingLocal = parsed.local ?? null;
        s.retries = 0;
        return mk(s, readbackHeard(s, f, i));
      }
      s.retries += 1;
      // After "please say it slowly", an unclear value is the second failure too.
      if (s.unsure?.field === f.id && s.unsure.misses >= 1) s.unsure.misses += 1;
      const say: Say[] = [sayK(lang, `invalid.${f.type}`)];
      if (offersTyping(s)) say.push(retryLine(s, f));
      return mk(s, say, 'confused');
    }
    return mk(s, promptFor(s));
  }

  // ---- review ----
  if (s.step === 'REVIEW') {
    if (i.intent === 'yes' || i.intent === 'print') {
      s.step = 'PRINT';
      return mk(s, [sayK(lang, 'declaration'), sayK(lang, 'print.ready')], 'happy', { navigate: 'print' });
    }
    return mk(s, [sayK(lang, 'review.change')]);
  }

  return mk(s, promptFor(s));
}

/**
 * While stopped at a failed rule check: "go back" or "I said it wrong" returns to that question; repeat, slow and a plain
 * "why?" explain the rule again; a question about a paper or field is answered first; anything else gets one short line
 * with the options. Language, questions and the helper are handled above.
 */
function blockedStep(s: Session, i: Interp): Out {
  if (i.intent === 'back' || saysWrong(i.text)) {
    s.blocked = false;
    return mk(s, [sayK(s.lang, 'gate.again'), ...promptFor(s)]);
  }
  if (i.intent === 'slow') return mk(s, blockedSays(s), 'speaking', { slow: true });
  if (i.intent === 'repeat') return mk(s, blockedSays(s));
  if (i.intent === 'why' || i.intent === 'what' || i.intent === 'where') return mk(s, answered(s, i));
  return mk(s, [sayK(s.lang, 'gate.options')], 'confused');
}

/** Speech recognition below FLAG_BELOW. A value typed or tapped carries no confidence and counts as sure. */
const heardUnsurely = (i: Interp): boolean => i.intent !== 'set' && i.confidence !== undefined && i.confidence < FLAG_BELOW;

/** Low-confidence ladder, step 1: a value heard unsurely is read back as "Did you say …?". Either way it still needs a yes. */
function readbackHeard(s: Session, f: SkillField, i: Interp): Say[] {
  const misses = s.unsure?.field === f.id ? s.unsure.misses : 0;
  if (!heardUnsurely(i)) {
    if (s.unsure?.field === f.id) s.unsure.pending = false;
    return readback(s, f);
  }
  s.unsure = { field: f.id, pending: true, misses };
  return doubtReadback(s, f);
}

/** The second failure: offer the input this field has (the keypad for a registration number, else typing) and the desk helper. */
const retryLine = (s: Session, f: SkillField): Say => sayK(s.lang, f.type === 'regno' ? 'retry.keypad' : 'retry.type');

/** "Did you say …?" for the value waiting for a yes. A name still spells its first word; a name correction asks its own question. */
function doubtReadback(s: Session, f: SkillField): Say[] {
  const fix = activeFix(s, f);
  if (fix) return fixPrompt(s, fix);
  const d = describeValue(s, f, { value: s.pending ?? '', latin: s.pendingLatin, local: s.pendingLocal });
  const spelled = f.type === 'person_name' ? spellWord(d.names?.latin ?? '') : '';
  return [spelled ? sayK(s.lang, 'readback.unsure.person_name', { spelled, value: d.spoken }) : sayK(s.lang, 'readback.unsure', { value: d.spoken })];
}

/** The same turn with its read-back asked as "Did you say …?", for a value heard unsurely. "Got it" is dropped: it was not sure. */
function asDoubt(out: Out, f: SkillField): Out {
  const isReadback = (x: Say) => x.key.startsWith('readback.') && !x.key.startsWith('readback.unsure');
  if (!out.say.some(isReadback)) return out;
  return { ...out, say: [...out.say.filter((x) => !isReadback(x) && x.key !== 'fix.got'), ...doubtReadback(out.session, f)] };
}

/** "No" with nothing new in it ("no", "no, that's wrong"). For a name, anything that says nothing about the name. */
function plainNoTo(s: Session, f: SkillField, i: Interp): boolean {
  if (i.intent !== 'no') return false;
  if (f.type === 'person_name') {
    const r = correctName(pendingName(s), i.text || i.value || '');
    return r.kind === 'unclear' && !!r.nothing;
  }
  const rest = stripPolarity(i.text);
  if (f.type === 'date' && s.pending && correctDate(s.pending, rest)) return false; // "no, the 16th"
  return !parseValue(f, { ...i, intent: 'value', text: rest, value: undefined });
}

/**
 * Low-confidence ladder, steps 2 and 3: a plain "no" to a value heard unsurely asks the person to say it slowly;
 * the second time, Mitra offers typing and the desk helper. Everything else is the normal read-back answer.
 */
function confirmUnsure(s: Session, f: SkillField, i: Interp): Out {
  const doubt = s.unsure?.field === f.id ? s.unsure : undefined;
  // "No" with no new value in it ("no", "no, that's wrong") is a miss; "no, it is Aarav" is a correction.
  const plainNo = plainNoTo(s, f, i);
  // A yes or no heard too unsurely to act on (below ASK_BELOW) is asked again; the value keeps waiting.
  if ((i.intent === 'yes' || plainNo) && i.confidence !== undefined && i.confidence < ASK_BELOW) {
    return mk(s, [sayK(s.lang, 'confirm.unsure'), ...(doubt?.pending ? doubtReadback(s, f) : readback(s, f))], 'confused');
  }
  if (doubt?.pending && plainNo) {
    s.awaiting = 'value';
    s.pending = null;
    s.pendingLatin = null;
    s.pendingLocal = null;
    s.unsure = { field: f.id, pending: false, misses: doubt.misses + 1 };
    if (s.unsure.misses < 2) return mk(s, [sayK(s.lang, 'unsure.slow'), sayK(s.lang, f.askKey)], 'speaking', { slow: true });
    return mk(s, [retryLine(s, f)], 'confused');
  }
  // A plain "no" to a sure read-back goes on to confirmStep: for a name of two or more words it asks which part is wrong.
  const beforeIdx = s.fieldIdx;
  const before = s.pending;
  const out = confirmStep(s, f, i);
  const n = out.session;
  // The value was kept, and its doubt with it. A yes to "which part is wrong?" keeps nothing, so the doubt stays.
  if (n.step !== 'FIELDS' || n.fieldIdx !== beforeIdx) {
    delete n.unsure;
    return out;
  }
  if (n.awaiting !== 'confirm') return out;
  if (n.pending !== before) {
    // A spoken correction is judged like any other value: heard unsurely, the ladder carries on from here.
    if (heardUnsurely(i)) n.unsure = { field: f.id, pending: true, misses: doubt?.misses ?? 0 };
    else if (doubt) doubt.pending = false;
  }
  // Whatever is read back while the value is in doubt is asked as "Did you say …?".
  return n.unsure?.field === f.id && n.unsure.pending ? asDoubt(out, f) : out;
}

/**
 * A request for a form, from a tap, a chip or a sentence. A ready form goes to its confirm question. A planned one gets an
 * honest "I can't fill this yet; the counter can help", never rules or papers. Several equal matches are offered as choices.
 */
function routeStep(s: Session, i: Interp): Out {
  const lang = s.lang;
  let id = catalogueEntry(i.value) || getSkill(i.value ?? null) ? (i.value as string) : null;
  // The model found the request fits several forms equally: ask which one, as the word rules would.
  const offered = offeredForms(i);
  if (!id && offered.length > 1) {
    s.skillId = null;
    s.step = 'WELCOME';
    s.choices = offered;
    return mk(s, [whichOne(lang, offered)]);
  }
  if (!id && s.choices?.length) id = pickFromChoices(s.choices, i.text);
  const r = id || !i.text ? null : routeRequest(i.text);
  id = id ?? r?.pick ?? null;
  if (id) {
    s.choices = undefined;
    const entry = catalogueEntry(id);
    const sk = getSkill(id);
    const office = entry && entry.office !== 'civic_centre' ? [sayK(lang, 'catalogue.office_note', { office: t(lang, officeKey(entry.office)) })] : [];
    if (sk && sk.status === 'ready') {
      s.skillId = sk.id;
      s.step = 'REQUEST';
      return mk(s, [...office, sayK(lang, sk.confirmKey)]);
    }
    s.skillId = null;
    s.step = 'WELCOME';
    return mk(s, [sayK(lang, 'catalogue.planned', { service: titleOf(lang, id) }), ...office]);
  }
  s.skillId = null;
  s.step = 'WELCOME';
  if (r && r.choices.length > 1) s.choices = r.choices;
  if (s.choices?.length) return mk(s, [whichOne(lang, s.choices)], r && r.choices.length > 1 ? 'speaking' : 'confused');
  return mk(s, [welcomeOptions(lang)], 'confused');
}

/** The forms the model offered for an unclear request: known catalogue ids only, at most three. */
function offeredForms(i: Interp): string[] {
  return Array.from(new Set((i.choices ?? []).filter((id) => !!catalogueEntry(id) || !!getSkill(id)))).slice(0, 3);
}

/** A value for this field from what came in: a field the model tagged, then its value, then the whole sentence. */
function parseValue(f: SkillField, i: Interp): Parsed | null {
  if (i.intent === 'set') {
    const latin = (i.latin ?? '').trim();
    const local = (i.local ?? '').trim();
    if (!latin && !local) return null;
    const value = local || latin;
    return { value, latin: (latin || toLatin(local)).toUpperCase(), local: local || toGujarati(latin) };
  }
  const candidates = [i.fields?.[f.id], i.value, i.text].filter((x): x is string => !!x);
  for (const c of candidates) {
    const p = parseByType(f.type, c);
    if (p) return f.type === 'person_name' ? nameParsed(p) : p;
  }
  return null;
}

/** "Change the surname to Shah" while that value is read back corrects it; a change naming another field still jumps there. */
function correctsReadback(s: Session, i: Interp): boolean {
  return s.step === 'FIELDS' && s.awaiting === 'confirm' && (!i.field || i.field === currentField(s)?.id);
}

function confirmStep(s: Session, f: SkillField, i0: Interp): Out {
  const lang = s.lang;
  // A change aimed at this value is a correction of it, handled like "no, ...".
  const i: Interp = i0.intent === 'change' ? { ...i0, intent: 'no' } : i0;
  if (i.intent === 'spell' && f.type === 'person_name') {
    const latin = s.pendingLatin ?? toLatin(s.pending ?? '');
    const spelled = latin.split(/\s+/).map((w) => spellLetters(w).join(', ')).join(' . ');
    return mk(s, [sayK(lang, 'name.spell', { spelled }), ...readback(s, f)]);
  }
  // Names: "no, Rudra with two As", "the surname is Shah". The words decide, whatever label the sentence got.
  const named = f.type === 'person_name' && i.intent !== 'set' ? nameStep(s, f, i) : null;
  if (named) return named;
  if (i.intent === 'yes') {
    s.answers[f.id] = { value: s.pending ?? '', confirmed: true, latin: s.pendingLatin ?? undefined, local: s.pendingLocal ?? undefined };
    const say = afterField(s);
    return mk(s, say, (s.step as string) === 'REVIEW' ? 'happy' : 'speaking');
  }
  // "no, it is B 2019 04821", a bare new value, or two typed spellings: all count as a correction, never as a dead end.
  let candidate: Interp = i;
  if (i.intent === 'no') {
    const rest = stripPolarity(i.text);
    candidate = { ...i, intent: 'value', text: rest, value: undefined };
    if (!rest) {
      s.awaiting = 'value';
      s.pending = null;
      s.pendingLatin = null;
      s.pendingLocal = null;
      s.fixing = null;
      return mk(s, [sayK(lang, f.askKey)]);
    }
  }
  const valueLike = candidate.intent === 'value' || candidate.intent === 'unknown' || candidate.intent === 'set';
  if (valueLike && (f.type !== 'person_name' || candidate.intent === 'set')) {
    const parsed = parseValue(f, candidate);
    if (parsed) {
      s.pending = parsed.value;
      s.pendingLatin = parsed.latin ?? null;
      s.pendingLocal = parsed.local ?? null;
      s.fixing = null;
      return mk(s, readback(s, f));
    }
    // "No, the 16th" or "No, September": only that part of the date changes.
    const date = f.type === 'date' && s.pending ? correctDate(s.pending, candidate.text) : null;
    if (date) {
      s.pending = date;
      return mk(s, readback(s, f));
    }
  }
  return mk(s, [sayK(lang, 'yesno.unclear'), ...promptFor(s)], 'confused');
}

/**
 * A spoken correction of a name at its read-back. It applies to the person's own words whether the sentence was
 * labelled no, value or unknown, and never confirms: the corrected name is read back and still needs a yes.
 * Returns null when this turn is not a correction (a plain yes, a bare no to a one-word name, another intent).
 */
function nameStep(s: Session, f: SkillField, i: Interp): Out | null {
  const lang = s.lang;
  const fix = activeFix(s, f);
  const focus = fix && fix !== 'which' ? fix : undefined;
  const cur = pendingName(s);
  const words = nameWords(cur);
  const text = i.text || i.value || '';
  const rest = stripPolarity(text);
  const ask = (part: 'which' | NameSpot) => {
    s.fixing = { field: f.id, pending: s.pending ?? '', part };
    return fixPrompt(s, part);
  };
  let r: NameCorrection;
  if (i.intent === 'yes') {
    // "Yes, but the surname is Shah" still corrects; a plain yes keeps the value.
    r = rest ? correctName(cur, text, { focus, strict: true, choosing: fix === 'which' }) : { kind: 'unclear' };
    if (r.kind === 'unclear') {
      if (!fix) return null;
      // A yes to "which part is wrong?" is not a yes to the name: read it back again.
      s.fixing = null;
      return mk(s, readback(s, f));
    }
  } else if (i.intent === 'no' || i.intent === 'value' || i.intent === 'unknown') {
    if (!rest) {
      // A bare no: ask which part is wrong, so the rest of the name is not lost. A second bare no asks for the whole name.
      if (fix || words.length < 2) return null;
      s.retries = 0;
      return mk(s, ask('which'));
    }
    const opts = { focus, choosing: fix === 'which' };
    r = correctName(cur, text, opts);
    if (r.kind === 'unclear' && i.value && i.value !== text) r = correctName(cur, i.value, opts);
  } else return null;

  if (r.kind === 'changed') {
    s.pending = r.name.value;
    s.pendingLatin = r.name.latin;
    s.pendingLocal = r.name.local;
    s.fixing = null;
    s.retries = 0;
    // Spell what changed. A change only in the Gujarati or Hindi spelling has no new letters to spell, so it is said as is.
    const old = new Set(words.map((w) => w.latin));
    const spelled = r.changed.map((w) => (old.has(w.latin) ? w.value : spellWord(w.latin) || w.value)).join(', ');
    return mk(s, [sayK(lang, 'fix.got', { spelled }), ...readback(s, f, true)]);
  }
  // A reply that says nothing about the name ("next", "go ahead") is not a correction: ask for a yes or no, as at any read-back.
  if (r.kind === 'unclear' && r.nothing && !fix && i.intent !== 'no') return mk(s, [sayK(lang, 'yesno.unclear'), ...readback(s, f)], 'confused');
  s.retries = r.kind === 'point' ? 0 : s.retries + 1;
  if (r.kind === 'point') return mk(s, ask(r.spot));
  if (words.length < 2) return mk(s, [sayK(lang, 'invalid.person_name')], 'confused');
  const say = ask(focus ?? 'which');
  if (s.retries >= 2) say.push(sayK(lang, 'noheard2'));
  return mk(s, say, 'confused');
}

/** While a name is being corrected: its words as tap targets, and the one being asked about. Null otherwise. */
export function nameFix(s: Session): { words: { local: string; latin: string }[]; chosen: number | null } | null {
  const f = currentField(s);
  const fix = f ? activeFix(s, f) : null;
  if (!fix) return null;
  return { words: nameWords(pendingName(s)).map((w) => ({ local: w.local, latin: w.latin })), chosen: fix === 'which' || fix.insert ? null : fix.at };
}

/** A tap on one word of the name at its read-back: Mitra asks for that word again. */
export function pickNamePart(s0: Session, idx: number): Out {
  const s = clone(s0);
  const f = currentField(s);
  if (!f || f.type !== 'person_name' || s.step !== 'FIELDS' || s.awaiting !== 'confirm' || !s.pending || !nameWords(pendingName(s))[idx]) return mk(s, promptFor(s));
  s.fixing = { field: f.id, pending: s.pending, part: { at: idx } };
  s.retries = 0;
  return mk(s, fixPrompt(s, { at: idx }));
}

function docsStep(s: Session, sk: Skill, i: Interp): Out {
  const lang = s.lang;
  const finish = (): Out => {
    const missing = sk.documents.filter((d) => s.docs[d.id] === false).map((d) => docName(s, d.id));
    const first = missing.length ? sayK(lang, 'docs.missing', { missing: missing.join(', ') }) : sayK(lang, 'docs.all');
    return mk(s, [first, ...startFields(s)], missing.length ? 'speaking' : 'happy');
  };
  const askEach = (): Out => {
    const u = undecidedDocs(s);
    if (!u.length) return finish();
    s.docMode = 'each';
    s.docIdx = sk.documents.findIndex((d) => d.id === u[0]);
    return mk(s, promptFor(s));
  };
  const setUndecided = (v: boolean) => {
    for (const id of undecidedDocs(s)) s.docs[id] = v;
  };

  if (i.intent === 'doc' && i.docs) {
    for (const [id, v] of Object.entries(i.docs)) if (sk.documents.some((d) => d.id === id)) s.docs[id] = v;
    const left = undecidedDocs(s);
    if (!left.length) return finish();
    const miss = sk.documents.filter((d) => s.docs[d.id] === false).map((d) => docName(s, d.id));
    s.docMode = 'rest';
    return mk(s, [...(miss.length ? [sayK(lang, 'docs.noted', { missing: miss.join(', ') })] : []), ...promptFor(s)]);
  }
  if (i.intent === 'partial') {
    s.docMode = 'which';
    return mk(s, promptFor(s));
  }
  const yes = i.intent === 'yes';
  const no = i.intent === 'no' || i.intent === 'dont_have';
  if (!yes && !no) return mk(s, [sayK(lang, 'yesno.unclear'), ...promptFor(s)], 'confused');

  if (s.docMode === 'each') {
    const d = sk.documents[s.docIdx];
    if (d) s.docs[d.id] = yes;
    return askEach();
  }
  if (yes) {
    setUndecided(true);
    return finish();
  }
  // "No" to all, to "which are missing" or to "the rest": go through what is still open, one by one.
  if (s.docMode === 'all' && Object.keys(s.docs).length === 0) {
    s.docMode = 'which';
    return mk(s, promptFor(s));
  }
  return askEach();
}

/** A tap on a paper tile: unknown -> missing -> have -> missing. Quiet: it changes the screen and says nothing. */
export function toggleDoc(s0: Session, id: string): Session {
  const sk = skillOf(s0);
  if (s0.step !== 'DOCS' || !sk || !sk.documents.some((d) => d.id === id)) return s0;
  const s = clone(s0);
  s.docs[id] = s.docs[id] === false ? true : false;
  return s;
}

/** The desk helper has come: the "Helper needed" state ends. Quiet, like a tile tap. */
export function helperDone(s0: Session): Session {
  if (!s0.helper) return s0;
  const s = clone(s0);
  s.helper = false;
  return s;
}

export function checklist(s: Session): { id: string; labelKey: string; have: boolean }[] {
  const sk = skillOf(s);
  if (!sk) return [];
  return sk.documents.map((d) => ({ id: d.id, labelKey: d.labelKey, have: s.docs[d.id] === true }));
}

export function qrPayload(s: Session, sk: Skill | null = skillOf(s)): string {
  if (!sk) return '';
  const data: Record<string, string> = {};
  for (const key of sk.print.qrFields) {
    if (key === 'service') data.service = sk.id;
    // A private number never goes in the QR, even when a pack lists it there (D2).
    else if (sk.fields.find((f) => f.id === key)?.sensitive) continue;
    else {
      const a = s.answers[key];
      if (a && a.value) data[key] = a.latin ?? a.value;
    }
  }
  data.sample = 'true';
  return JSON.stringify(data);
}
