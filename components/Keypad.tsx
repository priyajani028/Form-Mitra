'use client';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import type { Lang, SkillField } from '@/lib/types';
import { t } from '@/lib/i18n';
import {
  KEY_DELETE, KEY_TO_LETTERS, KEY_TO_NUMBERS, keypadClean, keypadEdit, keypadExample, keypadFirstView, keypadRows, keypadSpec, keypadStroke, keypadViewAt,
  type KeypadView,
} from '@/lib/keypad';
import { isTyping } from './PaperPanel';
import { CheckIcon } from './Icons';
import './keypad.css';

/**
 * The keypad sheet: what is typed shows in a real text box, so a laptop's own keyboard types, deletes, pastes and sends
 * (Enter) as the keys on the screen do. The box has inputMode "none": on a phone it never brings up the phone's keyboard,
 * because a private number is typed on this keypad only. The keys, the example and what may be typed all come from the
 * field (lib/keypad.ts).
 *
 * Focus: the box takes it when the keypad opens on a laptop (never from another text box, and never under a dialog such
 * as "start again?"). Keys typed while the focus is elsewhere but not in a text box (a button just tapped, the picture)
 * still reach the keypad, and bring the focus back to it.
 */
export function Keypad({ onDone, lang, field }: { onDone: (typed: string) => void; lang: Lang; field?: SkillField | null }) {
  const spec = keypadSpec(field);
  const example = keypadExample(lang, field);
  const [v, setV] = useState('');
  const [view, setView] = useState<KeypadView>(() => keypadFirstView(spec, example));
  const box = useRef<HTMLInputElement>(null);
  // Where the caret goes once a key's text is in the box.
  const caret = useRef<number | null>(null);
  // The latest state, for the listeners on the window (added once).
  const live = useRef({ v, spec, onDone });
  live.current = { v, spec, onDone };

  const focused = () => !!box.current && document.activeElement === box.current;
  // A key, a keystroke or a paste: at the caret when the box has the focus, else at the end. Returns where the caret is now.
  const put = (input: string): number => {
    const cur = live.current.v;
    const el = box.current;
    const sel: [number, number] = el && focused() ? [el.selectionStart ?? cur.length, el.selectionEnd ?? cur.length] : [cur.length, cur.length];
    const next = keypadEdit(live.current.spec, cur, sel, input);
    caret.current = next.caret;
    setV(next.value);
    return next.caret;
  };
  const send = () => {
    const cur = live.current.v;
    if (!cur) return;
    live.current.onDone(cur);
    setV('');
  };

  useLayoutEffect(() => {
    const el = box.current;
    if (el && caret.current !== null && focused()) el.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [v]);

  // On opening: the box takes the focus on a laptop, unless the person is in another text box or a dialog is open. A phone
  // (no fine pointer) is left alone: its keys are on the screen.
  useEffect(() => {
    const el = box.current;
    if (!el || !window.matchMedia?.('(pointer: fine)').matches) return;
    const now = document.activeElement;
    if (now && now !== el && isTyping(now)) return;
    if (document.querySelector('[aria-modal="true"]')) return;
    el.focus({ preventScroll: true });
  }, []);

  // Keys typed, or text pasted, while the focus is outside any text box (a button, the picture, nowhere) and no dialog is
  // open: they go to the keypad. Enter sends only when the focus is on nothing, since on a button it presses that button.
  useEffect(() => {
    const away = (target: EventTarget | null) => {
      const el = target instanceof Element ? target : null;
      return !isTyping(el) && !document.querySelector('[aria-modal="true"]');
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !away(e.target)) return;
      const k = keypadStroke(live.current.spec, e);
      if (k?.kind === 'send') {
        if (e.target !== document.body && e.target !== document.documentElement) return;
        e.preventDefault();
        send();
        return;
      }
      if (k?.kind !== 'insert' && k?.kind !== 'delete') return;
      e.preventDefault();
      box.current?.focus({ preventScroll: true });
      put(k.kind === 'delete' ? KEY_DELETE : k.text);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || !away(e.target)) return;
      const text = e.clipboardData?.getData('text') ?? '';
      if (!text) return;
      e.preventDefault();
      box.current?.focus({ preventScroll: true });
      put(text);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const press = (k: string) => {
    if (k === KEY_TO_LETTERS) return setView('letters');
    if (k === KEY_TO_NUMBERS) return setView('numbers');
    const at = put(k);
    // A key tapped on the screen: the view follows the field's example, so after a registration number's letter the digits are there.
    // Deleting, and typing on a keyboard, leave the view as it is.
    if (k !== KEY_DELETE) setView((cur) => keypadViewAt(spec, example, at) ?? cur);
  };
  const label = (k: string) =>
    k === KEY_DELETE ? t(lang, 'ui.keypad_delete') : k === KEY_TO_LETTERS ? t(lang, 'ui.keypad_letters') : k === KEY_TO_NUMBERS ? t(lang, 'ui.keypad_numbers') : undefined;
  const rows = keypadRows(spec, view);
  const syms = spec.symbols.length ? rows[rows.length - 1] : null;
  const grid = syms ? rows.slice(0, -1) : rows;

  return (
    <form className="sheetpanel" onSubmit={(e: FormEvent) => { e.preventDefault(); send(); }}>
      <input
        ref={box}
        className="kdisplay"
        value={v}
        placeholder={example}
        aria-label={field ? t(lang, field.labelKey) : t(lang, 'ui.keypad')}
        inputMode="none"
        enterKeyHint="send"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="characters"
        spellCheck={false}
        onKeyDown={(e) => {
          // Typing goes through the same edit as the keys on the screen (capitals, only what the field takes); deleting,
          // moving the caret, shortcuts and Enter (which sends the form) stay the browser's.
          const k = keypadStroke(spec, e);
          if (k?.kind === 'insert') {
            e.preventDefault();
            put(k.text);
          } else if (k?.kind === 'refuse') e.preventDefault();
        }}
        onPaste={(e) => {
          e.preventDefault();
          put(e.clipboardData.getData('text'));
        }}
        // Anything else that changes the box (dictation, a cut, a drop) is cleaned the same way.
        onChange={(e) => setV(keypadClean(spec, e.target.value))}
      />
      <div className="keypad" data-view={view}>
        {grid.flat().map((k, i) => k ? <Key key={k} k={k} label={label(k)} onPress={press} /> : <span key={`gap-${i}`} aria-hidden="true" />)}
        {syms && <div className="ksyms">{syms.map((k) => <Key key={k} k={k} onPress={press} />)}</div>}
      </div>
      <button className="pill" type="submit" disabled={!v}>
        <CheckIcon size={22} /> {t(lang, 'ui.send')}
      </button>
    </form>
  );
}

/** One key. A press keeps the focus where it is (in the box on a laptop, so the caret stays put). */
function Key({ k, label, onPress }: { k: string; label?: string; onPress: (k: string) => void }) {
  const fn = k === KEY_TO_LETTERS || k === KEY_TO_NUMBERS;
  const cls = fn ? 'key fn' : k === KEY_DELETE ? 'key del' : /^[A-Z]$/.test(k) ? 'key alt' : 'key';
  return (
    <button type="button" className={cls} aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={() => onPress(k)}>
      {k}
    </button>
  );
}
