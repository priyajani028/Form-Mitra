'use client';
/**
 * What opens below the conversation for typing on /start: the keypad for a field that takes it (a registration or a
 * private number), and everywhere else (rule questions, papers, read-backs, the review) the typing box, with the keyboard
 * that suits the field: numbers for digits, amounts and dates, plain text otherwise.
 */
import type { RefObject } from 'react';
import type { Lang, SkillField } from '@/lib/types';
import { t } from '@/lib/i18n';
import type { InputKind } from '@/lib/typing';
import type { TurnSource } from '@/lib/turn';
import { Keypad } from '@/components/Keypad';

export function TypingSheet({ lang, field, keypadField, kb, typed, inputKind, inputRef, onType, onSend }: {
  lang: Lang;
  field: SkillField | null;
  /** The asked value goes on the keypad (lib/screen.ts usesKeypad). */
  keypadField: boolean;
  /** Keyboard mode is on. */
  kb: boolean;
  typed: string;
  inputKind: InputKind;
  inputRef: RefObject<HTMLInputElement>;
  onType: (v: string) => void;
  onSend: (v: string, source: TurnSource) => void;
}) {
  if (keypadField) return <Keypad key={field?.id} lang={lang} field={field} onDone={(d) => onSend(d, 'keypad')} />;
  return (
    <form className="sheetpanel" data-keyboard={kb ? 'on' : 'off'} onSubmit={(e) => { e.preventDefault(); if (typed.trim()) onSend(typed, 'typed'); }}>
      <div className="typed">
        <input
          ref={inputRef}
          autoFocus
          value={typed}
          onChange={(e) => onType(e.target.value)}
          placeholder={t(lang, inputKind === 'date' ? 'ui.date_typed' : 'ui.type_here')}
          aria-label={t(lang, 'ui.type_here')}
          data-kind={inputKind}
          inputMode={inputKind === 'date' || inputKind === 'numeric' ? 'numeric' : 'text'}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="send"
        />
        <button className="pill" type="submit">{t(lang, 'ui.send')}</button>
      </div>
    </form>
  );
}
