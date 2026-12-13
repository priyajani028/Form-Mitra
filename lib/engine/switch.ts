/**
 * Choosing a form, and switching to another part-way through one. A request goes to a ready form's confirm question, to the
 * office of a form Mitra cannot fill yet, or to a choice between equal matches. Another form asked for later is offered as a
 * switch, which starts afresh only after a yes.
 */
import type { Interp, Out, Session } from '../types';
import { saysDontKnow } from '../intents';
import { catalogueEntry, MAX_FORM_CHOICES, pickFromChoices, routeRequest } from '../catalogue';
import { getSkill } from '../skills';
import { line, newSession, reply } from './core';
import { officeNote, promptFor, resume, switchOffer, titleOf, welcomeOptions, whichOne } from './prompts';

/**
 * A request for a form, from a tap, a chip or a sentence. A ready form goes to its confirm question; a catalogue entry
 * without a pack gets the office that handles it, never rules or papers. Several equal matches are offered as choices.
 */
export function routeStep(s: Session, i: Interp): Out {
  const lang = s.lang;
  let id = catalogueEntry(i.value) || getSkill(i.value ?? null) ? (i.value as string) : null;
  // The model found the request fits several forms equally: ask which one, as the word rules would.
  const offered = offeredForms(i);
  if (!id && offered.length > 1) {
    s.skillId = null;
    s.step = 'WELCOME';
    s.choices = offered;
    return reply(s, [whichOne(lang, offered)]);
  }
  if (!id && s.choices?.length) id = pickFromChoices(s.choices, i.text);
  const r = id || !i.text ? null : routeRequest(i.text);
  id = id ?? r?.pick ?? null;
  if (id) {
    s.choices = undefined;
    const sk = getSkill(id);
    const office = officeNote(lang, id);
    if (sk && sk.status === 'ready') {
      s.skillId = sk.id;
      s.step = 'REQUEST';
      return reply(s, [...office, line(lang, sk.confirmKey)]);
    }
    s.skillId = null;
    s.step = 'WELCOME';
    return reply(s, [line(lang, 'catalogue.planned', { service: titleOf(lang, id) }), ...office]);
  }
  s.skillId = null;
  s.step = 'WELCOME';
  if (r && r.choices.length > 1) s.choices = r.choices;
  if (s.choices?.length) return reply(s, [whichOne(lang, s.choices)], r && r.choices.length > 1 ? 'speaking' : 'confused');
  return reply(s, [welcomeOptions(lang)], 'confused');
}

/** The forms the model offered for an unclear request: known catalogue ids only, at most three. */
export function offeredForms(i: Interp): string[] {
  return Array.from(new Set((i.choices ?? []).filter((id) => !!catalogueEntry(id) || !!getSkill(id)))).slice(0, MAX_FORM_CHOICES);
}

/** The forms a request made part-way through a form names: the one form (by id or by its words), or the forms it fits equally. */
export function switchTarget(i: Interp): string[] {
  if (i.value && (catalogueEntry(i.value) || getSkill(i.value))) return [i.value];
  const offered = offeredForms(i);
  if (offered.length) return offered;
  const r = i.text ? routeRequest(i.text) : null;
  return r?.pick ? [r.pick] : (r?.choices ?? []).slice(0, MAX_FORM_CHOICES);
}

/**
 * Another form asked for part-way through this one. The form already being filled says so; a form Mitra cannot fill yet
 * gets its office, as at the start; any other is offered as a switch, with a warning that the answers given so far will not
 * carry over. Nothing else changes until the person says yes.
 */
export function offerSwitch(s: Session, ids: string[]): Out {
  const lang = s.lang;
  const others = ids.filter((id) => id !== s.skillId);
  if (ids.length && !others.length && s.skillId) {
    s.switchTo = null;
    const said = [line(lang, 'switch.same', { form: titleOf(lang, s.skillId) })];
    return reply(s, [...said, ...resume(s, said)]);
  }
  if (others.length === 1 && getSkill(others[0])?.status !== 'ready') {
    s.switchTo = null;
    const said = [line(lang, 'catalogue.planned', { service: titleOf(lang, others[0]) }), ...officeNote(lang, others[0])];
    return reply(s, [...said, ...resume(s, said)]);
  }
  s.switchTo = others;
  return reply(s, [switchOffer(s)]);
}

/**
 * The answer to the offer to switch. Yes starts the other form afresh (its first rule question, or its papers), keeping only
 * the language, the helper call and the privacy note; several forms, or none named, go back to the choice of form. No goes back
 * to the question that was waiting, with nothing changed. Anything else asks again.
 */
export function switchStep(s: Session, i: Interp): Out {
  const lang = s.lang;
  const ids = s.switchTo ?? [];
  if (i.intent === 'yes') {
    const n = newSession(lang);
    if (s.helper) n.helper = true;
    if (s.privacyWarned) n.privacyWarned = true;
    const sk = ids.length === 1 ? getSkill(ids[0]) : null;
    if (!sk) {
      if (ids.length) n.choices = ids;
      return reply(n, [ids.length ? whichOne(lang, ids) : welcomeOptions(lang)]);
    }
    n.skillId = sk.id;
    n.step = sk.gates.length ? 'GATES' : 'DOCS';
    return reply(n, [line(lang, 'switch.started', { form: titleOf(lang, sk.id) }), ...officeNote(lang, sk.id), ...promptFor(n)], 'happy');
  }
  if (i.intent === 'no' || i.intent === 'back') {
    s.switchTo = null;
    return reply(s, [line(lang, 'switch.stay'), ...resume(s, [])]);
  }
  if (i.intent === 'repeat' || i.intent === 'slow') return reply(s, [switchOffer(s)], 'speaking', i.intent === 'slow' ? { slow: true } : {});
  // "पता नहीं" decides nothing here either: the desk helper is offered, and the offer is made again.
  return reply(s, [line(lang, i.intent === 'unknown' && saysDontKnow(i.text) ? 'yesno.dont_know' : 'yesno.unclear'), switchOffer(s)], 'confused');
}
