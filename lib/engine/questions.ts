/**
 * Answers to questions asked at any step ("why do you need it?", "what is an index copy?", "is my data safe?") and check-ins
 * ("can you hear me?"): the model's checked rewording, else the prepared text. Nothing here changes the form; after the
 * answer the waiting question is asked again. Also the guard that keeps a question from being taken as a value.
 */
import type { FaqId, Interp, Lang, Out, Say, Session, Skill, SkillDoc, SkillField } from '../types';
import { aboutHearing, checkIn } from '../checkin';
import { asksInWords } from '../asking';
import { faqSays, faqTopic, matchFaq, saidAsWritten } from '../faq';
import { t } from '../i18n';
import { askKindOf, offTopic } from '../intents';
import { KB_EXTRA, kbKey, kbMatch } from '../kb';
import { choiceAsk, fieldSource, formAlts, kindsHeard, papersTaking } from '../papers';
import { parseByType } from '../parsers';
import { catalogueEntry, matchSkill, routeRequest } from '../catalogue';
import { getSkill, paperKind } from '../skills';
import { currentField, docOf, IN_FORM_STEPS, kindIn, line, reply, skillOf } from './core';
import { contextDoc, failedGate, paperStop } from './view';
import { resume } from './prompts';

type HelpKind = 'why' | 'what' | 'where';

/** A question about a kind of paper alone ("what is an index copy?"), not about one of the form's papers. */
const aboutKindOnly = (i: Interp): boolean => !!i.alt && i.alt !== 'any' && !i.doc && !Object.keys(i.docs ?? {}).length;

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

/** Prepared texts named by key and said as written: the offline answer to a question about one paper or field (lib/intents/index.ts). */
function preparedSays(lang: Lang, keys: string[] | undefined): Say[] | null {
  const ok = (keys ?? []).filter((k) => /^(?:help|doc|faq)\./.test(k) && t(lang, k) !== k && !t(lang, k).includes('{'));
  return ok.length ? ok.map((k) => line(lang, k)) : null;
}

/**
 * A question about one of the form's papers beyond what, why and where (lost, accepted instead, original or photocopy,
 * names that differ, how recent), answered from the knowledge base (lib/kb.ts) by the paper and topic heard in the words.
 * The paper is the one named, else the one the model named, else the paper the current question is read from; that last
 * one only for the paper itself (lost, a photocopy, something instead), since "what's the old name?" is about the value.
 */
function paperAnswer(s: Session, i: Interp): Say[] | null {
  const sk = skillOf(s);
  if (!sk) return null;
  const asked = i.doc ?? Object.keys(i.docs ?? {})[0];
  let m = kbMatch(sk, i.text, asked);
  if (!m && !asked && s.step === 'FIELDS') {
    const onScreen = kbMatch(sk, i.text, currentField(s)?.where?.doc);
    if (onScreen && ['lost', 'copy', 'alt'].includes(onScreen.topic)) m = onScreen;
  }
  return m && KB_EXTRA.includes(m.topic) ? [line(s.lang, kbKey(m.doc, m.topic))] : null;
}

/** A kind of paper the question is about that is not one of the form's own papers ("what is a city survey copy?"). */
function kindAsked(sk: Skill, i: Interp): string | null {
  if (i.alt && i.alt !== 'any' && paperKind(i.alt)) return i.alt;
  if (!i.text || kbMatch(sk, i.text)?.doc) return null;
  return kindsHeard(i.text, formAlts(sk)).sort((a, b) => b.at - a.at)[0]?.kind.id ?? null;
}

/**
 * Prepared help for the thing the person is asking about: a field or a paper they name, otherwise whatever is on screen.
 * The texts live in i18n/ and are chosen by id, so nothing here is made up and the form's state never changes.
 */
function helpFor(s: Session, kind: HelpKind, i: Interp): Say[] {
  const lang = s.lang;
  const sk = skillOf(s);
  const fieldId = i.field ?? i.value;
  const named = sk?.fields.find((f) => f.id === fieldId);
  const docId = i.doc ?? Object.keys(i.docs ?? {})[0];
  const paper = sk?.documents.find((d) => d.id === docId);
  // "Where is it?" for a value read from a paper brought instead: on that paper, where its picture marks it. Before the
  // model's words, whose texts name the form's own paper.
  const onAlt = (f: SkillField | null | undefined): Say | null => {
    if (kind === 'where' && f && choiceAsk(sk, s, f)) return line(lang, 'where.no_paper');
    const src = kind === 'where' && f ? fieldSource(sk, s, f) : null;
    return src?.kind ? line(lang, 'where.on_alt', { paper: kindIn(lang, src.kind) }) : null;
  };
  const altWhere = paper || (sk && !named && kindAsked(sk, i)) ? null : onAlt(named ?? (s.step === 'FIELDS' ? currentField(s) : null));
  if (altWhere) return [altWhere];
  const written = modelAnswer(i);
  if (written) return written;
  const forField = (f: SkillField): Say => onAlt(f) ?? line(lang, kind === 'why' ? f.whyKey : kind === 'what' ? f.whatKey : f.whereKey ?? f.whatKey);
  // "What if the Aadhaar is lost?", "is a photocopy fine?": the paper's own answer, before the field's or the paper's usual help.
  const kb = aboutKindOnly(i) ? null : paperAnswer(s, i);
  if (kb) return kb;
  if (named) return [forField(named)];
  // "What is it?" about a paper: what it is and where it is obtained.
  const forPaper = (d: SkillDoc): Say[] => (kind === 'what' ? [line(lang, kbKey(d, 'what')), line(lang, kbKey(d, 'where'))] : [line(lang, kbKey(d, kind))]);
  if (paper) return forPaper(paper);
  // "What is a city survey copy?": a kind of paper that may be brought instead of one of the form's papers.
  const kindId = sk ? kindAsked(sk, i) : null;
  const k = kindId ? paperKind(kindId) : null;
  if (sk && k) {
    if (kind === 'what') return [line(lang, k.whatKey), line(lang, k.whereKey)];
    if (kind === 'where') return [line(lang, k.whereKey)];
    const instead = papersTaking(sk, k.id)[0];
    if (instead) return [line(lang, kbKey(instead, 'alt'))];
  }
  if (s.step === 'FIELDS') {
    const f = currentField(s);
    if (f) return [forField(f)];
  }
  if (s.step === 'GATES') return [line(lang, kind === 'why' ? 'help.why.gate' : 'help.what.gate')];
  if (s.step === 'DOCS') {
    const here = contextDoc(s);
    return here ? forPaper(here) : [line(lang, `help.${kind}.docs`)];
  }
  return [line(lang, 'help.default')];
}

/**
 * The paper a question is about, for the screen to show it: the paper whose alternatives are being offered, else the one
 * named, else the one a kind of paper stands in for, else the one being asked about at the papers step.
 */
export function paperAbout(s: Session, i: Interp): Pick<Out, 'paper'> {
  const sk = skillOf(s);
  if (!sk || !IN_FORM_STEPS.has(s.step)) return {};
  if (s.altAsk) return { paper: s.altAsk.doc };
  const named = docOf(sk, i.doc ?? Object.keys(i.docs ?? {})[0]) ?? (i.text ? kbMatch(sk, i.text)?.doc ?? null : null);
  const kind = named ? null : kindAsked(sk, i);
  const d = named ?? (kind ? papersTaking(sk, kind)[0] ?? null : null) ?? (s.step === 'DOCS' ? contextDoc(s) : null);
  return d ? { paper: d.id } : {};
}

/** The prepared answer chosen by the model's id, else by the word lists (lib/faq.ts), filled in for the form asked about. */
export function faqFor(s: Session, i: Interp): Say[] {
  const id: FaqId = i.faq ?? matchFaq(i.text) ?? 'unknown';
  const skill = skillOf(s) ?? getSkill(matchSkill(i.text));
  return faqSays(s.lang, skill, id, i.text ? routeRequest(i.text).pick ?? undefined : undefined);
}

/**
 * The answer to a question, wherever it is asked: the model's checked rewording, else the prepared text for it. A question
 * about the form (why / what / where) gets the help for the field, paper or rule it is about; before a form is under way,
 * every question is answered from the prepared answers. Nothing here changes the session.
 */
export function answerQuestion(s: Session, q: Interp): Say[] {
  const written = modelAnswer(q) ?? (q.answer ? null : preparedSays(s.lang, q.sources)) ?? (aboutKindOnly(q) ? null : paperAnswer(s, q));
  if (written) return written;
  // "What is this?" at the form question: what that form is, from the catalogue.
  const about = q.intent === 'what' && s.step === 'REQUEST' ? catalogueEntry(s.skillId)?.descriptionKey : undefined;
  if (about) return [line(s.lang, about)];
  if (q.intent === 'question' || !skillOf(s) || s.step === 'WELCOME' || s.step === 'REQUEST' || s.step === 'PRINT') return faqFor(s, q);
  // Stopped at a failed rule check, "why?" is about that rule: its own text, which ends with "the counter decides".
  // Stopped at a paper, "why?" and "where do I get it?" are about that paper.
  if (s.blocked && !q.field && !q.doc && !Object.keys(q.docs ?? {}).length) {
    const p = paperStop(s);
    if (p) return helpFor(s, q.intent as HelpKind, { ...q, doc: p.id });
    return [line(s.lang, failedGate(s)?.failKey ?? 'gate.fail')];
  }
  return helpFor(s, q.intent as HelpKind, q);
}

/** A question answered, then the waiting question again (a line already said is not said twice). */
export const answered = (s: Session, q: Interp): Say[] => {
  const said = answerQuestion(s, q);
  return [...said, ...resume(s, said).filter((r) => !said.some((x) => x.key === r.key && x.text === r.text))];
};

/**
 * A check-in ("can you hear me?", "thank you", "ek minute"): its line, then the question that was waiting, with nothing
 * changed. "Wait" says only its line ("take your time, tap the mic when you're ready") and Mitra stops listening; the
 * question comes again when the person is back (askedAgain). It names no paper, so no panel opens, and an open one stays
 * open (paperAfterTurn in components/PaperPanel.tsx).
 */
export function checkInTurn(s: Session, i: Interp): Out {
  const said = faqFor(s, i);
  if (i.faq === 'wait') return reply(s, said, 'happy', { pause: true });
  return reply(s, [...said, ...resume(s, said)], i.faq === 'cant_hear' ? 'speaking' : 'happy');
}

/**
 * A question said where a value was asked for ("kyon chahiye?", "આ શું છે?"), as the question it is: never kept as a name
 * or a purpose, even when a model labelled it a value. Null for a value. "Kahan" is also a name, so it alone does not ask.
 */
export function questionInValue(f: SkillField, i: Interp): Interp | null {
  if (i.intent === 'set') return null;
  // A check-in is never a value, whatever label it got: "meri awaaz aa rahi hai kya" is not a name (lib/checkin.ts).
  const check = i.text ? checkIn(i.text, { nameField: f.type === 'person_name' }) : null;
  if (check) return { intent: 'question', text: i.text, faq: check };
  const said = i.fields?.[f.id] || i.value || i.text;
  // Nor a sentence about hearing, the voice or the mic that the check-in words missed ("aap sun pa rahe ho bhai?"): said,
  // so heard. Only where words are kept as they are (a name, a text); a number, date or amount must parse.
  if (said && (f.type === 'person_name' || f.type === 'text') && aboutHearing(said)) return { intent: 'question', text: said, faq: 'hear_me' };
  // Nor a sentence about something else ("I like mangoes", "एक चुटकुला सुनाओ", "what is the weather today?"), whatever its
  // label: Mitra helps only with the forms here, and asks again.
  if (i.text && offTopic(i.text, { step: 'FIELDS', expectYesNo: false, inField: true, nameField: f.type === 'person_name' })) return { intent: 'question', text: i.text, faq: 'off_topic' };
  if (!said || !asksInWords(said.replace(/\b(?:kahaan|kahan)\b/giu, ' '))) return null;
  // A registration number, date, amount or digit string that parses is a value, whatever else was said.
  if (f.type !== 'person_name' && f.type !== 'text' && parseByType(f.type, said)) return null;
  const topic = faqTopic(said);
  return topic ? { intent: 'question', text: said, faq: topic } : { intent: askKindOf(said) ?? 'what', text: said };
}
