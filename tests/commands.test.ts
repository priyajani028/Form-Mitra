import { describe, expect, it } from 'vitest';
import { localInterpret, pureCommand, type IntentCtx } from '../lib/intents';
import { getSkill } from '../lib/skills';

/**
 * Repeat, slowly and back are whole words (audit Tier 1 #4): ધીરેન, धीरेंद्र and ફરીદા hold ધીરે/धीरे ("slowly") and ફરી
 * ("again") inside them, and "Backer" holds "back". Taken as commands, those names could never be entered.
 */
const skill = getSkill('birth-cert-name-correction');
const atName: IntentCtx = { step: 'FIELDS', expectYesNo: false, inField: true, skill, nameField: true };
const atReadback: IntentCtx = { step: 'FIELDS', expectYesNo: true, inField: false, skill, nameField: true };
const atGate: IntentCtx = { step: 'GATES', expectYesNo: true, inField: false, skill };
const atText: IntentCtx = { step: 'FIELDS', expectYesNo: false, inField: true, skill };

describe('commands are whole words', () => {
  it('never finds a command inside a longer word', () => {
    for (const name of ['ધીરેન', 'ધીરેન પટેલ', 'धीरेंद्र', 'धीरेंद्र कुमार', 'ફરીદા', 'ફરીદા શેખ', 'Backer', 'Tom Backer', 'Slowinski', 'Againa'])
      for (const ctx of [atName, atReadback, atGate, atText]) expect(['repeat', 'slow', 'back'], `${name} @${ctx.step}`).not.toContain(localInterpret(name, ctx).intent);
  });
  it('takes the names as values where a value is asked', () => {
    for (const name of ['ધીરેન પટેલ', 'धीरेंद्र कुमार', 'ફરીદા શેખ', 'Tom Backer']) expect(localInterpret(name, atName).intent).toBe('value');
  });
  it('still hears the commands, alone or in a short sentence, in every language', () => {
    const said: [string, string][] = [
      ['repeat', 'repeat'], ['once more please', 'repeat'], ['ફરીથી', 'repeat'], ['ફરી બોલો', 'repeat'], ['दोबारा', 'repeat'], ['फिर से बोलिए', 'repeat'], ['phir se bolo', 'repeat'],
      ['slowly', 'slow'], ['say it slowly', 'slow'], ['ધીમે બોલો', 'slow'], ['ધીમેથી બોલો', 'slow'], ['धीरे बोलो', 'slow'], ['धीरे-धीरे बोलिए', 'slow'],
      ['go back', 'back'], ['back', 'back'], ['પાછળ', 'back'], ['पीछे जाओ', 'back'], ['wapas jao', 'back'],
    ];
    for (const [text, intent] of said) expect(localInterpret(text, atGate).intent, text).toBe(intent);
  });
  it('at a name, a command word counts only with words that go with a command, never beside a possible name', () => {
    expect(localInterpret('ધીમે બોલો', atName).intent).toBe('slow');
    expect(localInterpret('please repeat', atName).intent).toBe('repeat');
    expect(localInterpret('back', atName).intent).toBe('back');
    expect(localInterpret('ધીરે પટેલ', atName).intent).toBe('value');
    expect(localInterpret('Again Patel', atName).intent).toBe('value');
    // Elsewhere the old rule stands: a short sentence with a command word is a command.
    expect(localInterpret('ok repeat', atGate).intent).toBe('repeat');
  });
  it('hears repeat and slowly before a form is chosen, but only as a command on its own', () => {
    const welcome: IntentCtx = { step: 'WELCOME', expectYesNo: false, inField: false };
    const request: IntentCtx = { step: 'REQUEST', expectYesNo: true, inField: false };
    expect(localInterpret('फिर से बोलिए', welcome).intent).toBe('repeat');
    expect(localInterpret('ધીમે બોલો', request).intent).toBe('slow');
    expect(localInterpret('again the birth certificate', welcome).intent).toBe('service');
    expect(localInterpret('yes again', request).intent).toBe('yes');
  });
});

describe('a pure command', () => {
  it('is a command and nothing else', () => {
    expect(pureCommand('please say it again')).toBe('repeat');
    expect(pureCommand('થોડું ધીમે બોલો')).toBe('slow');
    expect(pureCommand('पीछे जाओ')).toBe('back');
    expect(pureCommand('repeat the question')).toBe('repeat');
  });
  it('is not a name, nor a command with other content', () => {
    for (const text of ['ધીરેન પટેલ', 'ધીરે પટેલ', 'go back to the name', 'ok repeat', 'Tom Backer', '', 'please']) expect(pureCommand(text), text).toBeNull();
  });
});
