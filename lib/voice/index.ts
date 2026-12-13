/**
 * Browser-side voice layer. Everything here works with NO keys:
 *  - listening: browser speech recognition (Chrome, Edge, Android Chrome)          listen.ts
 *  - speaking: pre-recorded files in /public/audio, then browser speech synthesis    speak.ts
 * When the server reports Sarvam keys are set (health.ts), it upgrades to the server providers (serverAudio.ts for the
 * voice), and falls back to the browser ones if a server call fails. The chosen voice and speed are in prefs.ts; Mitra's
 * lips follow the sound through lipSync.ts.
 */
export { getHealth, loadHealth } from './health';
export { browserVoiceAvailable, browserVoices, getVoicePrefs, onBrowserVoicesChanged, setVoicePrefs, type BrowserVoiceInfo } from './prefs';
export { isSpeaking, speechLevel } from './lipSync';
export { SAY_TIMEOUT_MAX_MS, clearSpeechCache, sayTimeoutMs } from './serverAudio';
export { prefetchSpeech, previewVoice, speakAll, speakHold, stopSpeaking, type PrefetchBatch } from './speak';
export { STT_TIMEOUT_MS, combineConfidence, listen, stopListening, type ListenResult } from './listen';
