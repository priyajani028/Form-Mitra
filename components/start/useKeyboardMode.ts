'use client';
/**
 * Keyboard mode on /start, which is the same as the typing box being open. From the moment the quiet keyboard button (or
 * "Type") opens it, listening stops and Mitra does not listen by herself after she speaks; a keystroke stops her speech.
 * The box stays open from question to question (the keypad at a registration or private number) until it is closed (the
 * button again, Escape) or the mic is tapped (useTurnLoop's mic). Closing it starts nothing by itself: if Mitra is still
 * speaking she listens after that line as usual, otherwise the mic brings voice back.
 */
import { useCallback, useEffect, useRef } from 'react';
import { stopListening, stopSpeaking } from '@/lib/voice';
import { formatDateTyping, inputKindFor, keyboardAfterSend, keyStopsSpeech } from '@/lib/typing';
import type { TurnSource } from '@/lib/turn';
import type { TurnLoop } from './useTurnLoop';

export function useKeyboardMode({ loop, typed, setTyped, overlay }: {
  loop: TurnLoop;
  /** The typing box's text, kept by the screen (starting again empties it). */
  typed: string;
  setTyped: (v: string) => void;
  /** A sheet is open above the box (a paper's panel, the voice settings, "start again?"): Escape closes that one first. */
  overlay: boolean;
}) {
  const { s, kb, kbRef, setKb, pad, setPad, phRef, handleText } = loop;
  const inputRef = useRef<HTMLInputElement>(null);
  const inputKind = inputKindFor(s);

  // Opening the box stops listening at once (what was heard is dropped, see useTurnLoop's listen).
  const openKeyboard = () => {
    setKb(true);
    stopListening();
  };
  const closeKeyboard = useCallback(() => {
    setPad(false);
    setKb(false);
  }, [setKb, setPad]);
  // Escape closes the box (and ends keyboard mode), unless a sheet above it is open: that one closes first.
  const sheetOpen = kb || pad;
  useEffect(() => {
    if (!sheetOpen || overlay) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeKeyboard();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheetOpen, overlay, closeKeyboard]);
  // In keyboard mode the input keeps the focus from one question to the next.
  useEffect(() => {
    if (kb) inputRef.current?.focus({ preventScroll: true });
  }, [kb, s]);

  const toggleKeyboard = () => (kb ? closeKeyboard() : openKeyboard());
  // The keypad button at a registration number: the keypad alone (in keyboard mode it closes keyboard mode).
  const togglePad = () => (kb ? closeKeyboard() : setPad((v) => !v));
  // Sent from the typing box or the keypad. Only the box keeps keyboard mode on (lib/typing.ts), so a voice user's keypad
  // closes after the turn and Mitra listens again. The box is emptied and keeps the focus for the next question.
  const sendTyped = (v: string, source: TurnSource) => {
    setKb(keyboardAfterSend(source, kbRef.current));
    setTyped('');
    void handleText(v, { source });
    if (source === 'typed') inputRef.current?.focus();
  };
  // A keystroke stops a reply or a prompt (lib/typing.ts keyStopsSpeech). The holding line said while a sent answer is
  // worked on is left to finish.
  const onType = (v: string) => {
    if (keyStopsSpeech(phRef.current)) stopSpeaking();
    setTyped(inputKind === 'date' ? formatDateTyping(typed, v) : v);
  };

  return { inputRef, inputKind, openKeyboard, toggleKeyboard, togglePad, sendTyped, onType };
}
