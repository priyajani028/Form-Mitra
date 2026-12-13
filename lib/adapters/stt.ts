/**
 * Speech to text on the server: Sarvam when SARVAM_API_KEY is set, else an adapter that throws KeyNotSet, so the browser
 * listens with its own recogniser. createStt picks one; mockStt is the test double.
 */
import type { Env } from '../env';
import { LOCALE } from '../i18n';
import { KeyNotSet, UpstreamError, failFrom, isTimeout, type FetchLike, type SttAdapter } from './types';

/** How long one transcription may take at the vendor. The browser stops waiting sooner (lib/voice STT_TIMEOUT_MS). */
const STT_VENDOR_TIMEOUT_MS = 20_000;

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
      fd.append('language_code', LOCALE[lang]);
      let res: Response;
      try {
        res = await doFetch('https://api.sarvam.ai/speech-to-text', {
          method: 'POST',
          headers: { 'api-subscription-key': env.sarvamKey },
          body: fd,
          signal: AbortSignal.timeout(STT_VENDOR_TIMEOUT_MS),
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
