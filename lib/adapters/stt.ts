import type { Env } from '../env';
import { KeyNotSet, UpstreamError, failFrom, isTimeout, type FetchLike, type SttAdapter } from './types';

const CODES = { gu: 'gu-IN', hi: 'hi-IN', en: 'en-IN' } as const;

/** Sarvam speech to text. The language is always sent explicitly: letting the vendor guess can pick the wrong script. */
export function sarvamStt(env: Env, doFetch: FetchLike = fetch): SttAdapter {
  return {
    async transcribe(audio, lang) {
      const fd = new FormData();
      // Sarvam matches the content type exactly: "audio/webm" is accepted, the browser's "audio/webm;codecs=opus" is rejected.
      const bareType = (audio.type || 'audio/webm').split(';')[0].trim().toLowerCase();
      fd.append('file', new Blob([audio], { type: bareType }), bareType.includes('webm') ? 'turn.webm' : 'turn.m4a');
      fd.append('model', env.sttModel);
      // codemix keeps English words in Latin script inside Gujarati/Hindi speech.
      fd.append('mode', 'codemix');
      fd.append('language_code', CODES[lang]);
      let res: Response;
      try {
        res = await doFetch('https://api.sarvam.ai/speech-to-text', {
          method: 'POST',
          headers: { 'api-subscription-key': env.sarvamKey },
          body: fd,
          signal: AbortSignal.timeout(20_000),
        });
      } catch (e) {
        throw new UpstreamError('speech service unreachable', isTimeout(e) ? 'timeout' : 'vendor');
      }
      if (!res.ok) throw await failFrom(res, 'speech service');
      const j = (await res.json()) as { transcript?: string };
      return (j.transcript ?? '').trim();
    },
  };
}

export const noKeyStt: SttAdapter = {
  async transcribe() {
    throw new KeyNotSet('Sarvam');
  },
};

/** Test double. */
export const mockStt = (text: string): SttAdapter => ({ transcribe: async () => text });

export const createStt = (env: Env, doFetch?: FetchLike): SttAdapter => (env.sarvamKey ? sarvamStt(env, doFetch) : noKeyStt);
