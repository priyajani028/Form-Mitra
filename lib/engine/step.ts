/**
 * step(): one turn of the conversation, and the passes over its reply (withAck, withQuestion, withAlts, withReason; see
 * index.ts). turn() runs the checks that hold at every step, in order, then the current step's own handling. Also the taps
 * that need a turn's bookkeeping (pickAlt), and helperDone and reopenReview.
 */
import type { Interp, Out, Say, Session, Skill } from '../types';
import { isCheckIn } from '../faq';
import { t } from '../i18n';
import { asksIfLacking, saysDontKnow, saysWrong, takesBackAnswer } from '../intents';
import { isAckId } from '../modelReply';
import { altsOf } from '../papers';
import { catalogueEntry, routeRequest } from '../catalogue';
import { LLM_ACK } from '../thresholds';
import { ASKING, clone, currentField, IN_FORM_STEPS, line, reply, skillOf } from './core';
import { expectsYesNo, missingFields, paperStop } from './view';
import { askAgain, blockedSays, otherLangSays, promptFor, resume, welcomeOptions, whichOne } from './prompts';
import { answered, answerQuestion, checkInTurn, faqFor, paperAbout } from './questions';
import { type AltAsked, asksAlt, groundedAlt, ifLackingDoc, ifLackingSays, insteadElsewhere, isAltKey, keepSaidDocs, lackingAsksAlt, saidLacking } from './alternatives';
import { altTurn, docsStep, pickAltTurn, stopTurn } from './docs-step';
import { absorb, fieldsStep } from './fields';
import { changeStep } from './change';
import { offeredForms, offerSwitch, routeStep, switchStep, switchTarget } from './switch';

/**
 * The one place where conversation state changes. The LLM never calls this directly: its labels arrive as an Interp and
 * are handled exactly like the offline rules' labels. Values are still parsed, read back from the templates and confirmed.
 */
export function step(s0: Session, i0: Interp): Out {
  return withReason(s0, withAlts(withQuestion(s0, i0, withAck(s0, i0, turn(s0, i0)))));
}

/**
 * The model's acknowledgement goes before the reply, but only when the turn moved forward: a value heard and read back
 * plainly, a value confirmed, a rule answered, papers noted, a form chosen. Never with a doubt, an error, an unclear
 * answer, a question or a hidden number, and never when LLM_ACK is off. The model picks an id; the words are
 * the language file's `ack.<id>`, a fixed line like any other, so its audio can be cached.
 */
function withAck(s0: Session, i: Interp, out: Out): Out {
  if (!LLM_ACK || !isAckId(i.ack) || i.masked || out.mood === 'confused') return out;
  const doubtful = (x: Say) => x.key.startsWith('readback.unsure') || x.key.startsWith('invalid.') || x.key === 'yesno.unclear' || x.key === 'confirm.unsure' || x.key === 'fix.got' || x.key === 'answer';
  if (!out.say.length || out.say.some(doubtful)) return out;
  const n = out.session;
  const moved =
    n.step !== s0.step || n.skillId !== s0.skillId || n.gateIdx !== s0.gateIdx || n.fieldIdx !== s0.fieldIdx ||
    n.awaiting !== s0.awaiting || n.pending !== s0.pending || JSON.stringify(n.docs) !== JSON.stringify(s0.docs);
  if (!moved || n.blocked) return out;
  return { ...out, say: [line(n.lang, `ack.${i.ack}`), ...out.say] };
}

/**
 * A question asked along with an answer ("yes, but why do you need it?", "Rudra Patel, is my data safe?"). The
 * answer is handled as usual; the question is answered before what comes next (after a short acknowledgement, if any). It
 * is answered about where the person was when they asked: the rule, field or paper they were looking at.
 */
function withQuestion(s0: Session, i: Interp, out: Out): Out {
  const x = i.extra;
  if (!x || !ASKING.has(x.intent) || i.masked || ASKING.has(i.intent) || s0.step === 'PRINT') return out;
  // "I don't have it, is there another option?": the alternatives just said or offered answer it; they are not said twice
  // (once in the model's words, once as written).
  const saysAlts = out.say.some((y) => isAltKey(y.key) || ALT_LINES.has(y.key));
  if (saysAlts && ((x.intent === 'question' && (!x.faq || x.faq === 'unknown' || x.faq === 'docs')) || (x.sources ?? []).some(isAltKey))) return out;
  // "I don't have it, why is it needed?": the reply already says why the paper is needed, before what can be brought instead.
  if (x.intent === 'why' && givesReason(out)) return out;
  const at: Session = { ...clone(s0), lang: out.session.lang, skillId: s0.skillId ?? out.session.skillId };
  const q: Interp = { intent: x.intent, text: '', faq: x.faq, answer: x.answer, sources: x.sources };
  // "Rudra Patel, ek minute": the answer is handled, then "take your time", and Mitra waits for the mic.
  if (x.intent === 'question' && x.faq === 'wait') return { ...out, say: [...out.say, ...faqFor(at, q)], pause: true };
  const said = answerQuestion(at, q).filter((a) => !out.say.some((b) => b.key === a.key));
  const lead = out.say[0]?.key.startsWith('ack.') ? 1 : 0;
  return said.length ? { ...out, say: [...out.say.slice(0, lead), ...said, ...out.say.slice(lead)] } : out;
}

/** Lines that offer or say what can be brought instead of a paper (besides its kb.<paper>.alt text). */
const ALT_LINES = new Set(['alt.ask', 'alt.ask_one', 'alt.which', 'alt.listed', 'alt.not_listed', 'alt.offer', 'alt.none', 'alt.none_list', 'alt.also', 'alt.not_taken']);

/** Whether a reply says why one of the form's papers is needed (its needKey), as an offer or "nothing else is listed" does. */
const givesReason = (out: Out): boolean => !!skillOf(out.session)?.documents.some((d) => out.say.some((y) => y.key === d.needKey));

/**
 * Out.alts: the paper whose alternatives are on offer after this reply (the screen brings them into view). Set where an
 * answer says them away from the papers step (altTurn); at the papers step, whenever the reply is about the paper whose offer
 * is waiting for its answer.
 */
function withAlts(out: Out): Out {
  const waiting = out.session.step === 'DOCS' ? out.session.altAsk?.doc : undefined;
  return !out.alts && waiting && out.paper === waiting ? { ...out, alts: waiting } : out;
}

/**
 * Session.reasonSaid after a reply: the paper whose reason (its needKey) this reply gave, so the next reply about it does not
 * say it again. A reply that changes nothing (a question answered, then the offer's question again) keeps it, so a question
 * still changes nothing; any other reply clears it.
 */
function withReason(s0: Session, out: Out): Out {
  const d = skillOf(out.session)?.documents.find((x) => out.say.some((y) => y.key === x.needKey));
  const { reasonSaid: before, ...was } = s0;
  const { reasonSaid: _now, ...now } = out.session;
  const kept = d ? d.id : JSON.stringify(now) === JSON.stringify(was) ? before : undefined;
  return { ...out, session: kept ? { ...now, reasonSaid: kept } : now };
}

function turn(s0: Session, i0: Interp): Out {
  const s = clone(s0);
  // Asked to hear it again, or in another language: a paper's reason is said again too.
  if (i0.intent === 'repeat' || i0.intent === 'slow' || i0.intent === 'lang') delete s.reasonSaid;
  if (i0.masked && s.step !== 'PRINT') return maskedTurn(s);
  const lang = s.lang;
  const sk = skillOf(s);
  let i = groundedAlt(s, i0);
  // Another form asked for part-way through this one ("actually I want a death certificate copy"): Mitra offers to switch.
  // Its name or id is never kept as an answer, whatever the label.
  const switchAsk = i.intent === 'service' && IN_FORM_STEPS.has(s.step) ? switchTarget(i) : null;
  if (i.intent === 'service' && s.step !== 'WELCOME' && s.step !== 'REQUEST') i = { ...i, intent: 'unknown', value: undefined, choices: undefined };
  // Stopped at the papers step with no paper left to stop at (an old session): the papers step goes on.
  if (s.blocked && s.step === 'DOCS' && !paperStop(s)) s.blocked = false;

  // ---- the same at every step, in this order ----
  if (i.intent === 'lang' && i.lang) {
    s.lang = i.lang;
    return reply(s, [line(s.lang, 'lang.switched'), ...promptFor(s)], 'happy');
  }
  // A language Mitra does not speak: say which ones it does, in all three. Nothing changes, and the language is never switched silently.
  if (i.intent === 'unsupported_lang') return reply(s, otherLangSays(), 'confused');
  // Stopped at a paper: "I have it after all", the paper brought in its place, or "go back" (stopTurn). Not while another
  // form is asked for or offered: that offer's yes or no is its own.
  const stopped = sk ? paperStop(s) : null;
  if (sk && stopped && !switchAsk && !s.switchTo && i.intent !== 'human_help') {
    const out = stopTurn(s, sk, stopped, i);
    if (out) return out;
  }
  // The desk helper is called (the screen shows "Helper needed"; nothing is sent anywhere). The conversation carries on.
  // Stopped at a failed rule check, a "yes" takes the helper offer Mitra has just made ("yes, I said it wrong" does not), and
  // Mitra says the answer can still be changed while the helper comes.
  if (i.intent === 'human_help' || (s.blocked && !s.switchTo && i.intent === 'yes' && !takesBackAnswer(i.text))) {
    s.helper = true;
    const after = s.blocked && s.step === 'GATES' ? [line(lang, 'gate.after_helper')] : stopped ? [line(lang, 'stop.after_helper')] : askAgain(s);
    return reply(s, [line(lang, 'helper.calling'), ...after], 'happy');
  }
  // "Start again" by voice points to the button; it never wipes the session by itself.
  if (i.intent === 'restart') return reply(s, [line(lang, 'restart.hint'), ...askAgain(s)]);
  // "What if I don't have the Aadhaar?": a question about that paper, whatever label it got (a model has given it the paper as
  // missing). Answered, then the waiting question again; the papers stay as they were.
  const ifLacking = sk && !s.blocked && s.step !== 'WELCOME' && s.step !== 'PRINT' && asksIfLacking(i.text ?? '') ? ifLackingDoc(sk, i) : null;
  if (sk && ifLacking) {
    const said = ifLackingSays(s, sk, ifLacking);
    return reply(s, [...said, ...resume(s, said)], 'speaking', { paper: ifLacking.id, ...(altsOf(ifLacking).length ? { alts: ifLacking.id } : {}) });
  }
  // "Is there any other option?", "will a ration card do?": what can be brought instead of one of the form's papers.
  // "I don't have the bill, what else?" is that question about the bill, whatever its label; at the papers step the bill is
  // then noted as missing (and anything else said about papers), and its alternatives are offered once.
  if (sk && !s.blocked && IN_FORM_STEPS.has(s.step)) {
    const lacking = lackingAsksAlt(sk, i);
    const asked: AltAsked | null = lacking ? { doc: lacking, lacking: true } : asksAlt(s, sk, i);
    if (asked && s.step === 'DOCS') {
      if (asked.doc && saidLacking(sk, i).includes(asked.doc.id)) asked.lacking = true;
      keepSaidDocs(s, sk, i, asked.lacking ? asked.doc : null);
    }
    const out = asked && altTurn(s, sk, asked);
    if (out) return out;
  }
  // A question is answered wherever the person is, and the question that was waiting is then asked again. Nothing else changes.
  // Before a form is under way (and after printing), "what is a non-availability certificate?" is a question like any other.
  if (i.intent === 'question' && isCheckIn(i.faq) && s.step !== 'PRINT') return checkInTurn(s, i);
  if (i.intent === 'question' || (ASKING.has(i.intent) && (s.step === 'WELCOME' || s.step === 'REQUEST' || s.step === 'PRINT'))) return reply(s, answered(s, i), 'speaking', paperAbout(s, i));
  if (s.step === 'PRINT') return reply(s, [], 'idle');
  if (switchAsk) return offerSwitch(s, switchAsk);
  if (s.switchTo) return switchStep(s, i);
  if (s.blocked) return blockedStep(s, i);
  if (i.intent === 'repeat') return reply(s, promptFor(s));
  if (i.intent === 'slow') return reply(s, promptFor(s), 'speaking', { slow: true });
  // "I don't know" ("पता नहीं", "ખબર નથી") where a yes or no is asked decides nothing: the question again, with the
  // desk helper offered. Never a no, which could fail a rule, refuse a value or mark the papers missing.
  if (i.intent === 'unknown' && expectsYesNo(s) && saysDontKnow(i.text)) return reply(s, [line(lang, 'yesno.dont_know'), ...resume(s, [])], 'confused');

  // ---- the step's own ----
  switch (s.step) {
    case 'WELCOME':
      if (i.intent === 'service') return routeStep(s, i);
      return reply(s, [s.choices?.length ? whichOne(lang, s.choices) : welcomeOptions(lang)], 'confused');
    case 'REQUEST':
      return requestStep(s, sk, i);
    default:
      return sk ? formTurn(s, sk, i) : reply(s, [line(lang, 'help.default')]);
  }
}

/**
 * A private number was heard and hidden before it reached here (lib/privacy.ts): nothing in that sentence is used. The
 * first time Mitra explains why; after that it says a short line and asks again.
 */
function maskedTurn(s: Session): Out {
  const lang = s.lang;
  const f = s.step === 'FIELDS' && s.awaiting === 'value' && !s.blocked ? currentField(s) : null;
  const again = f ? [line(lang, 'privacy.masked_field', { field: t(lang, f.labelKey) })] : [line(lang, 'privacy.masked_short'), ...promptFor(s)];
  const say = s.privacyWarned ? again : [line(lang, 'privacy.masked'), ...promptFor(s)];
  s.privacyWarned = true;
  return reply(s, say);
}

/**
 * "Is this the form you want?": yes goes to its first rule question (or its papers), no back to the choice of form, and
 * another form named instead is routed like a new request.
 */
function requestStep(s: Session, sk: Skill | null, i: Interp): Out {
  const lang = s.lang;
  if (i.intent === 'yes') {
    s.step = sk && sk.gates.length ? 'GATES' : 'DOCS';
    s.gateIdx = 0;
    return reply(s, promptFor(s));
  }
  if (i.intent === 'no') {
    s.step = 'WELCOME';
    s.skillId = null;
    s.choices = undefined;
    return reply(s, [welcomeOptions(lang)]);
  }
  // Another form named instead of yes or no: route it like a new request.
  if (i.intent === 'service') {
    const r = i.value ? null : routeRequest(i.text);
    if (catalogueEntry(i.value) || r?.pick || r?.choices.length || offeredForms(i).length > 1) return routeStep(s, i);
  }
  return reply(s, [line(lang, 'yesno.unclear'), ...promptFor(s)], 'confused');
}

/**
 * A turn once a form is under way (its rule questions, papers, details or review): what works at all of these first, in
 * this order, then the step's own handling.
 */
function formTurn(s: Session, sk: Skill, i0: Interp): Out {
  let i = i0;
  // Values given early are remembered, whatever the current question is.
  if (i.fields || (s.step === 'FIELDS' && s.awaiting === 'value')) absorb(s, sk, i);
  // "Why?", "what is it?", "where do I find it?": about the rule, paper or field on screen, or the one named.
  if (i.intent === 'why' || i.intent === 'what' || i.intent === 'where') return reply(s, answered(s, i), 'speaking', paperAbout(s, i));
  if (s.step !== 'DOCS' && i.intent === 'doc') {
    const out = insteadElsewhere(s, sk, i);
    if (out) return out;
  }
  // Changing a detail: at any time during the fields or at the review.
  if (s.step === 'FIELDS' || s.step === 'REVIEW') {
    const ch = changeStep(s, sk, i);
    if (ch && 'out' in ch) return ch.out;
    if (ch) i = ch.as;
  }
  if (i.intent === 'back') return backStep(s, sk);
  switch (s.step) {
    case 'GATES':
      return gatesStep(s, sk, i);
    case 'DOCS':
      return docsStep(s, sk, i);
    case 'FIELDS':
      return fieldsStep(s, i);
    case 'REVIEW':
      return reviewStep(s, i);
    default:
      return reply(s, promptFor(s));
  }
}

/**
 * "Go back": from a value read back to its question, from a question to the one before it, from the review to the last
 * detail. With nothing to go back to, Mitra says so and asks again.
 */
function backStep(s: Session, sk: Skill): Out {
  if (s.step === 'FIELDS') {
    if (s.awaiting === 'confirm') {
      s.awaiting = 'value';
      s.pending = null;
      return reply(s, promptFor(s));
    }
    if (s.fieldIdx > 0) {
      s.fieldIdx -= 1;
      s.awaiting = 'value';
      return reply(s, promptFor(s));
    }
  }
  if (s.step === 'GATES' && s.gateIdx > 0) {
    s.gateIdx -= 1;
    return reply(s, promptFor(s));
  }
  if (s.step === 'REVIEW') {
    s.step = 'FIELDS';
    s.fieldIdx = sk.fields.length - 1;
    s.awaiting = 'value';
    return reply(s, promptFor(s));
  }
  return reply(s, [line(s.lang, 'back.none'), ...promptFor(s)]);
}

/**
 * A rule question: the answer that fails the rule stops the form there (blockedStep handles what comes next); the one that
 * passes goes to the next rule, or to the papers after the last. Anything else is asked again.
 */
function gatesStep(s: Session, sk: Skill, i: Interp): Out {
  const gate = sk.gates[s.gateIdx];
  if (i.intent === 'yes' || i.intent === 'no') {
    const ans = i.intent === 'yes';
    if (ans !== gate.pass) {
      s.blocked = true;
      return reply(s, blockedSays(s, true), 'confused');
    }
    if (s.gateIdx + 1 < sk.gates.length) {
      s.gateIdx += 1;
      return reply(s, promptFor(s));
    }
    s.step = 'DOCS';
    s.docMode = 'all';
    s.docIdx = 0;
    return reply(s, promptFor(s));
  }
  return reply(s, [line(s.lang, 'yesno.unclear'), ...promptFor(s)], 'confused');
}

/**
 * While stopped at a failed rule check: "change my answer", "go back" or "I said it wrong" (the "Change my answer" button
 * sends "back") returns to that question, before or after the helper is called; repeat, slow and a plain "why?" explain the
 * rule again; a question about a paper or field is answered first; anything else gets one short line with the options.
 * Language, questions and the helper are handled first (turn). The words decide whatever label the sentence got: a model may call
 * "no, I said it wrong" a "no" or "change my answer" a change.
 */
function blockedStep(s: Session, i: Interp): Out {
  if (i.intent === 'back' || i.intent === 'change' || saysWrong(i.text) || takesBackAnswer(i.text)) {
    s.blocked = false;
    return reply(s, [line(s.lang, 'gate.again'), ...promptFor(s)]);
  }
  if (i.intent === 'slow') return reply(s, blockedSays(s), 'speaking', { slow: true });
  if (i.intent === 'repeat') return reply(s, blockedSays(s));
  if (i.intent === 'why' || i.intent === 'what' || i.intent === 'where') return reply(s, answered(s, i));
  return reply(s, [line(s.lang, paperStop(s) ? 'stop.options' : 'gate.options')], 'confused');
}

/**
 * The review. "Yes", or send / submit / done / print: the form is confirmed and goes to the counter. The step stays PRINT
 * (the end of the form); the token page sends it, and offers the print sheet if sending fails. A form with answers missing
 * (skipped, or never confirmed) is not sent: the server would refuse it. It goes to the print sheet, which marks what is
 * missing for the employee (review.missing has said one will help).
 * Nothing is said between the yes and the next screen, so the token shows one save after the yes: the review's question
 * already carried the declaration ("if everything is correct and true…"), the review card shows it in full, and the token
 * screen (or the print sheet) speaks for itself. A change is handled before this (changeStep).
 */
function reviewStep(s: Session, i: Interp): Out {
  if (i.intent === 'yes' || i.intent === 'print') {
    s.step = 'PRINT';
    return reply(s, [], 'happy', { navigate: missingFields(s).length ? 'print' : 'submit' });
  }
  // Neither a send nor a change ("send me a copy", "let me check first", "done?"): how to send, or what to change.
  if (i.intent === 'unknown') return reply(s, [line(s.lang, 'review.confirm')]);
  return reply(s, [line(s.lang, 'review.change')]);
}

/**
 * A tap on an alternative's tile ("I have this one instead"): the paper is covered by that kind of paper, as if it were said.
 * At the papers step the step goes on; elsewhere the waiting question is asked again. Anywhere else nothing changes.
 */
export function pickAlt(s0: Session, docId: string, kind: string): Out {
  return withReason(s0, pickAltTurn(s0, docId, kind));
}

/** The desk helper has come: the "Helper needed" state ends. Quiet, like a tile tap. */
export function helperDone(s0: Session): Session {
  if (!s0.helper) return s0;
  const s = clone(s0);
  s.helper = false;
  return s;
}

/**
 * "Go back to edit" on the token page (or the print page): the same answers return to the review, which asks what to change.
 * Sent again from there, the form keeps its token (the token page sends the same submission id).
 * Only a session at the print step moves; any other comes back as it was, with nothing to say.
 * Any edit in progress from before the print (an `edit` return point, should the session carry one) is dropped, so a
 * stale return cannot carry over into the reopened review.
 */
export function reopenReview(s0: Session): Out {
  const s = clone(s0);
  if (s.step !== 'PRINT' || !skillOf(s)) return reply(s, [], 'idle');
  s.step = 'REVIEW';
  delete s.edit;
  return reply(s, [line(s.lang, 'review.change')]);
}
