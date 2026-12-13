/**
 * What Mitra asks and says back, built from i18n/ keys and changing nothing: the question for the current step (promptFor),
 * the question again after an answer (resume), read-backs of a value, the review, the lines of a stop, and the offer of
 * what can be brought instead of a paper.
 */
import type { Lang, NameSpot, Say, Session, SkillDoc, SkillField } from '../types';
import { nameWords, spellWord } from '../corrections';
import { t } from '../i18n';
import { kbKey } from '../kb';
import { altsOf, choiceAsk, fieldSource, mustHave, proofOf } from '../papers';
import { catalogueEntry, officeKey } from '../catalogue';
import { getSkill, READY_SKILLS } from '../skills';
import { currentField, docIn, docName, docOf, kindIn, line, optionalDoc, pendingName, skillOf } from './core';
import { activeFix, describeValue, failedGate, missingFields, paperStop, spokenValue } from './view';

/** How many ready forms the welcome line names as examples. */
const SPOKEN_EXAMPLE_FORMS = 2;

/** Answers that already end by asking which form, so nothing needs asking after them at the start. */
const ASKS_FORM = new Set(['welcome.options', 'catalogue.which', 'catalogue.pick_one', 'faq.ask_form', 'faq.place.none']);

/** The question for where the person is: the offer to switch, a stop's lines, or the current step's own question. */
export function promptFor(s: Session): Say[] {
  const lang = s.lang;
  const sk = skillOf(s);
  if (s.switchTo) return [switchOffer(s)];
  if (s.blocked) return blockedSays(s);
  switch (s.step) {
    case 'WELCOME':
      return s.choices?.length ? [whichOne(lang, s.choices)] : [line(lang, 'greet')];
    case 'REQUEST':
      return sk ? [line(lang, sk.confirmKey)] : [welcomeOptions(lang)];
    case 'GATES':
      return sk && sk.gates[s.gateIdx] ? [line(lang, sk.gates[s.gateIdx].askKey)] : [];
    case 'DOCS': {
      const offered = s.altAsk ? docOf(sk, s.altAsk.doc) : null;
      if (offered) return offerSays(s, offered);
      if (s.docMode === 'which') return [line(lang, 'docs.which')];
      if (s.docMode === 'rest') return [line(lang, 'docs.rest')];
      if (s.docMode === 'each') {
        const d = sk?.documents[s.docIdx];
        // A paper the form cannot be done without, with nothing listed in its place, says so when it is asked about.
        if (!d) return [];
        const must = !optionalDoc(d) && !!sk && mustHave(sk, d) && !altsOf(d).length;
        const ask = optionalDoc(d) ? 'doc.one.ask_optional' : must ? 'doc.one.ask_must' : 'doc.one.ask';
        return [line(lang, ask, { doc: docName(s, d.id), ...(must ? { proof: proofOf(lang, d) } : {}) })];
      }
      return [line(lang, 'docs.ask')];
    }
    case 'FIELDS': {
      const f = currentField(s);
      if (!f) return [];
      if (s.edit && s.edit.field === null) return [line(lang, 'change.which')];
      if (s.awaiting === 'confirm' && s.pending) return readback(s, f);
      return [askSay(s, f)];
    }
    case 'REVIEW':
      return reviewSays(s);
    case 'PRINT':
      return [line(lang, 'declaration'), line(lang, 'print.ready')];
  }
}

/**
 * After an answer to a question, the question that was waiting, asked again: the same prompt (while stopped at a failed rule,
 * the rule and the offer of the desk helper), except that at the review only its last line is said, not every row again.
 */
export function resume(s: Session, said: Say[]): Say[] {
  if (s.step === 'PRINT') return [];
  if (s.switchTo) return [switchOffer(s)];
  if (s.step === 'WELCOME') {
    if (ASKS_FORM.has(said.at(-1)?.key ?? '')) return [];
    return [s.choices?.length ? whichOne(s.lang, s.choices) : line(s.lang, 'faq.ask_form')];
  }
  if (s.step === 'REVIEW') return reviewSays(s).slice(-1);
  if (s.step === 'DOCS' && s.altAsk) return offerAgain(s);
  const f = currentField(s);
  // A value heard unsurely is still asked as "Did you say …?".
  if (s.step === 'FIELDS' && f && s.awaiting === 'confirm' && s.pending && s.unsure?.field === f.id && s.unsure.pending) return doubtReadback(s, f);
  return promptFor(s);
}

/**
 * The question that was waiting, asked again with nothing said before it: after the person asked Mitra to wait and came back
 * (the mic tapped, app/start/page.tsx). Changes nothing.
 */
export function askedAgain(s: Session): Say[] {
  return resume(s, []);
}

/** After a side remark (the helper, a restart hint): the current question again, or the services at the start. Nothing while stopped at a rule or reviewing. */
export function askAgain(s: Session): Say[] {
  if (s.switchTo) return [switchOffer(s)];
  if (s.step === 'WELCOME') return [welcomeOptions(s.lang)];
  return s.blocked || s.step === 'REVIEW' || s.step === 'PRINT' ? [] : promptFor(s);
}

/** A few ready forms as examples; the rest are on the list on screen, so Mitra does not read out every title. */
const servicesList = (lang: Lang) => READY_SKILLS.slice(0, SPOKEN_EXAMPLE_FORMS).map((x) => t(lang, x.titleKey)).join(', ');

/** "I can fill forms like …, and more in the list below. Which one do you need?" */
export const welcomeOptions = (lang: Lang): Say => line(lang, 'welcome.options', { list: servicesList(lang) });

/** A form's title, from the catalogue or else its pack. */
export const titleOf = (lang: Lang, id: string): string => t(lang, catalogueEntry(id)?.titleKey ?? getSkill(id)?.titleKey ?? id);

/** "A few forms fit: …. Which one do you need?" */
export const whichOne = (lang: Lang, ids: string[]): Say => line(lang, 'catalogue.which', { list: ids.map((id) => titleOf(lang, id)).join(', ') });

/** "This one is handled at the ward office, not at the civic centre": for a form another office handles. Nothing otherwise. */
export function officeNote(lang: Lang, id: string): Say[] {
  const entry = catalogueEntry(id);
  return entry && entry.office !== 'civic_centre' ? [line(lang, 'catalogue.office_note', { office: t(lang, officeKey(entry.office)) })] : [];
}

/** "I speak Gujarati, Hindi or English", one line in each language, each spoken in its own voice. */
export function otherLangSays(): Say[] {
  return (['gu', 'hi', 'en'] as Lang[]).map((l) => ({ ...line(l, 'lang.unsupported'), lang: l }));
}

/** The offer to switch, while it waits for its yes or no: to the one form named, or out of this one to choose another. */
export const switchOffer = (s: Session): Say =>
  s.switchTo?.length === 1 ? line(s.lang, 'switch.offer', { form: titleOf(s.lang, s.switchTo[0]) }) : line(s.lang, 'switch.offer_other');

/**
 * A field's question. When its value is read from a paper brought in place of the form's own (the passport for the child's
 * Aadhaar), the question names that paper ("Say the child's name as it is on your passport"), and the screen shows that
 * paper with the spot marked (fieldSource in lib/papers.ts).
 */
export function askSay(s: Session, f: SkillField): Say {
  // The person's own choice, which the paper brought instead does not show (the period of tax to pay): asked as such.
  const choice = choiceAsk(skillOf(s), s, f);
  if (choice) return line(s.lang, choice);
  const src = fieldSource(skillOf(s), s, f);
  return src?.kind && f.where?.askAltKey ? line(s.lang, f.where.askAltKey, { paper: kindIn(s.lang, src.kind) }) : line(s.lang, f.askKey);
}

/** Reads the pending value back. A name spells its first word letter by letter, then says the whole name. */
export function readback(s: Session, f: SkillField, plain = false): Say[] {
  const fix = activeFix(s, f);
  if (fix) return fixPrompt(s, fix);
  const d = describeValue(s, f, { value: s.pending ?? '', latin: s.pendingLatin, local: s.pendingLocal });
  if (f.type === 'person_name') {
    const spelled = plain ? '' : spellWord(d.names?.latin ?? '');
    return [spelled ? line(s.lang, 'readback.person_name', { spelled, value: d.spoken }) : line(s.lang, 'readback.person_name.plain', { value: d.spoken })];
  }
  return [line(s.lang, `readback.${f.type}`, { value: d.spoken })];
}

/** "Did you say …?" for the value waiting for a yes. A name still spells its first word; a name correction asks its own question. */
export function doubtReadback(s: Session, f: SkillField): Say[] {
  const fix = activeFix(s, f);
  if (fix) return fixPrompt(s, fix);
  const d = describeValue(s, f, { value: s.pending ?? '', latin: s.pendingLatin, local: s.pendingLocal });
  const spelled = f.type === 'person_name' ? spellWord(d.names?.latin ?? '') : '';
  return [spelled ? line(s.lang, 'readback.unsure.person_name', { spelled, value: d.spoken }) : line(s.lang, 'readback.unsure', { value: d.spoken })];
}

/** "Which part is wrong?", or "What should Patel be?" for the part chosen, or "Please say the surname" for a missing one. */
export function fixPrompt(s: Session, part: 'which' | NameSpot): Say[] {
  if (part === 'which') return [line(s.lang, 'fix.which')];
  const w = nameWords(pendingName(s))[part.at];
  if (part.insert || !w) return [line(s.lang, 'fix.add', { part: t(s.lang, `part.${part.part ?? 'last'}`) })];
  return [line(s.lang, 'fix.part', { word: w.value })];
}

/** The second failure: offer the input this field has (the keypad for a registration number, else typing) and the desk helper. */
export const retryLine = (s: Session, f: SkillField): Say => line(s.lang, f.type === 'regno' ? 'retry.keypad' : 'retry.type');

/** The review: every detail read out ("blank" for one not given), then whether to send the form or get it ready to print. */
export function reviewSays(s: Session): Say[] {
  const sk = skillOf(s)!;
  const lang = s.lang;
  const out: Say[] = [line(lang, 'review.intro')];
  for (const f of sk.fields) {
    const v = spokenValue(s, f);
    out.push(line(lang, 'review.row', { label: t(lang, f.labelKey), value: v || t(lang, 'print.empty') }, f.id));
  }
  out.push(line(lang, missingFields(s).length ? 'review.missing' : 'review.done'));
  return out;
}

/**
 * A failed rule check is never a dead end: the pack's own text explains the rule and ends with "the counter decides",
 * then Mitra offers the desk helper and a way back ("change my answer"). It never gives a verdict. The first time, Mitra
 * also says that the screen goes back to the start by itself: its two-minute countdown starts once these lines are said
 * (components/hooks/useGateCountdown.ts). Said again later (repeat, why), that line is left out, as the time left is on screen.
 */
export function blockedSays(s: Session, first = false): Say[] {
  const p = paperStop(s);
  if (p) return [line(s.lang, p.needKey), ...stopSays(s, p, first)];
  return [line(s.lang, failedGate(s)?.failKey ?? 'gate.fail'), line(s.lang, 'gate.handoff'), ...(first ? [line(s.lang, 'gate.timer_note')] : [])];
}

/**
 * "This form needs proof of the marriage: the wedding card (or a paper listed in its place). Without it the form cannot be
 * filled.", then the desk helper offered with the way back ("if you do have it, say: I have it"), and the first time that
 * the screen goes back to the start by itself.
 */
export function stopSays(s: Session, d: SkillDoc, first = false): Say[] {
  return [
    noFormSay(s, d),
    line(s.lang, 'stop.handoff'),
    ...(first ? [line(s.lang, 'gate.timer_note')] : []),
  ];
}

/** "This form needs {proof}: {doc} (or a paper listed in its place). Without it the form cannot be filled." */
export const noFormSay = (s: Session, d: SkillDoc): Say =>
  line(s.lang, altsOf(d).length ? 'stop.no_form_alt' : 'stop.no_form', { doc: docIn(s, d.id), proof: proofOf(s.lang, d) });

/**
 * Why the form asks for this paper, in one sentence that names the requirement it meets ("The electricity bill is asked for
 * as proof of your address."): said first whenever what can be brought in its place is offered, or that nothing is listed.
 * Not when it was just said (Session.reasonSaid: in the last reply, or before a question that changed nothing), so it is
 * never said twice in a row.
 */
export const reasonSays = (s: Session, d: SkillDoc): Say[] => (s.reasonSaid === d.id ? [] : [line(s.lang, d.needKey)]);

/** The kinds listed in place of a paper, for one sentence: "voter ID, passport or ration card". */
export function altList(lang: Lang, d: SkillDoc): string {
  const names = altsOf(d).map((k) => kindIn(lang, k));
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} ${t(lang, 'alt.or')} ${names[names.length - 1]}` : names[0] ?? '';
}

/**
 * Why the paper is needed, then what can be brought instead and "Do you have one of these?" (the screen shows them as
 * tiles): in one short line that says they show the same, when the paper has just been said to be missing, or with the
 * paper's own text (`long`) when the person asked what else they can bring. Asked about one kind ("will a ration card
 * do?"): that it is listed, then "Do you have the ration card?". Asked again after "yes" to several: "Which one do you have?".
 */
export function offerSays(s: Session, d: SkillDoc, long = false): Say[] {
  const hint = s.altAsk?.hint;
  if (s.altAsk?.which) return [line(s.lang, 'alt.which')];
  if (hint && s.altAsk?.also) return [alsoSay(s, d, hint)];
  if (hint && altsOf(d).includes(hint)) {
    const alt = kindIn(s.lang, hint);
    return [line(s.lang, 'alt.listed', { alt, doc: docIn(s, d.id) }), line(s.lang, 'alt.ask_one', { alt })];
  }
  const what = long ? line(s.lang, kbKey(d, 'alt')) : line(s.lang, 'alt.offer', { alts: altList(s.lang, d) });
  return [...reasonSays(s, d), what, line(s.lang, 'alt.ask')];
}

/** The offer's question alone, after a question was answered in between (the tiles are still on screen). */
export function offerAgain(s: Session): Say[] {
  const a = s.altAsk;
  if (!a) return [];
  if (a.which) return [line(s.lang, 'alt.which')];
  const d = docOf(skillOf(s), a.doc);
  if (a.hint && a.also && d) return [alsoSay(s, d, a.hint)];
  return a.hint ? [line(s.lang, 'alt.ask_one', { alt: kindIn(s.lang, a.hint) })] : [line(s.lang, 'alt.ask')];
}

/** "The passport can also be brought instead of the age proof. Note it for that one too?": a kind already brought for another paper. */
export const alsoSay = (s: Session, d: SkillDoc, kind: string): Say => line(s.lang, 'alt.also', { alt: kindIn(s.lang, kind), doc: docIn(s, d.id) });

/**
 * A paper with nothing listed in its place: why it is needed, that nothing else is listed, in one short line (or the paper's
 * own text when asked), and where it is obtained.
 */
export const noneSays = (s: Session, d: SkillDoc, long = false): Say[] => [...reasonSays(s, d), line(s.lang, long ? kbKey(d, 'alt') : 'alt.none'), line(s.lang, kbKey(d, 'where'))];
