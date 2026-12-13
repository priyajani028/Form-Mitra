/**
 * The vendor adapters the API routes use: speech to text, text to speech and the model, each picked from the environment
 * (a no-key version when its key is not set). The submission store is lib/adapters/store.ts. Server only.
 */
// Server only: a Client Component that imports this fails the build (Next resolves 'server-only' itself).
import 'server-only';
import { readEnv, type Env } from '../env';
import { createInterpret } from './interpret';
import { createStt } from './stt';
import { createTts } from './tts';
import type { InterpretAdapter, SttAdapter, TtsAdapter } from './types';

export interface Adapters {
  stt: SttAdapter;
  tts: TtsAdapter;
  interpret: InterpretAdapter;
}

export function getAdapters(env: Env = readEnv()): Adapters {
  return { stt: createStt(env), tts: createTts(env), interpret: createInterpret(env) };
}

export * from './types';
