// TEMP re-export: callers move in the cross-area pass
/**
 * The old home of the countdown (lib/countdown.ts), of what the tab keeps in sessionStorage (lib/tabStorage.ts) and of
 * the printed checklist's paper note (lib/submit/papers.ts).
 */
export * from './countdown';
export { COUNTDOWN_KEY, loadCountdown, markResume, RESUME_KEY, resumeFromPrint, saveCountdown, SESSION_KEY, takeResume, wipeStored } from './tabStorage';
export { paperNoteKey } from './submit/papers';
