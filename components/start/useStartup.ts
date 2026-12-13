'use client';
/**
 * What /start does once, when it opens: resume the review after "Go back to edit" on the print page, or a failed rule
 * check whose countdown is still running (lib/gatestop.ts), and otherwise wipe whatever an earlier visit left; then ask
 * /api/health which services are on, make the first lines ready, and say a resumed turn. Returns the health answer (null
 * until it comes).
 */
import { useEffect, useRef, useState } from 'react';
import type { Health, Out, Session } from '@/lib/types';
import { newSession } from '@/lib/engine';
import { browserVoiceAvailable, clearSpeechCache, loadHealth, prefetchSpeech, stopListening, stopSpeaking } from '@/lib/voice';
import { warmModel } from '@/lib/turn';
import { langFromSearch } from '@/lib/landing';
import { resumeFromPrint, wipeStored } from '@/lib/tabStorage';
import { resumeFromGate } from '@/lib/gatestop';
import { readyLines } from './lines';

export function useStartup({ sRef, commit, apply, setStarted, setNotice }: {
  sRef: { readonly current: Session };
  commit: (s: Session) => void;
  apply: (out: Out) => Promise<void>;
  setStarted: (v: boolean) => void;
  setNotice: (key: string) => void;
}): Health | null {
  // What /api/health said: which services have their keys set, for the notes on the screen.
  const [health, setHealth] = useState<Health | null>(null);
  // Kept in a ref, so React's second mount in development resumes too. Nothing else is ever resumed.
  const resumed = useRef<Out | null>(null);
  useEffect(() => {
    resumed.current ??= resumeFromPrint() ?? resumeFromGate();
    let live = true;
    if (resumed.current) {
      // The review shows at once; Mitra speaks once the voice settings are known (below), so the line is in the chosen voice.
      setStarted(true);
      commit(resumed.current.session);
    } else {
      // Whatever a reload or Back from /print left in storage (the session, the print countdown) is wiped first.
      wipeStored();
      // Audio kept from an earlier applicant (who may have left via the print page) goes too.
      clearSpeechCache();
      // The landing page hands over the chosen language; a resumed session keeps its own.
      const l = langFromSearch(window.location.search);
      if (l && l !== sRef.current.lang) commit(newSession(l));
    }
    void loadHealth().then((h) => {
      setHealth(h);
      // The greeting, the holding line and the acknowledgements are ready before the first tap, and the model's instruction
      // for the welcome screen is loaded into its cache.
      const l = sRef.current.lang;
      prefetchSpeech([{ say: readyLines(l), lang: l }]);
      if (h.llm) void warmModel(resumed.current?.session.skillId ?? null, l);
      // Unless the person has already moved on (a tap on a row, say): then that turn has spoken.
      if (live && resumed.current && sRef.current === resumed.current.session) void apply(resumed.current);
      if (!h.stt && !browserVoiceAvailable(sRef.current.lang) && typeof window !== 'undefined') {
        const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
        if (!w.SpeechRecognition && !w.webkitSpeechRecognition) setNotice('ui.no_voice');
      }
    });
    return () => {
      live = false;
      stopSpeaking();
      stopListening();
    };
    // Runs once: the callbacks it uses read the latest session through sRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return health;
}
