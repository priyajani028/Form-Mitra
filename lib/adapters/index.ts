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
