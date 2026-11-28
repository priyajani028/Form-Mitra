import type { Env } from '../env';
import { KeyNotSet, UpstreamError, failFrom, isTimeout, type FetchLike, type TtsAdapter } from './types';

const CODES = { gu: 'gu-IN', hi: 'hi-IN', en: 'en-IN' } as const;
export const MAX_TTS_CHARS = 500;

export function sarvamTts(env: Env, doFetch: FetchLike = fetch): TtsAdapter {
  return {
    async speak(text, lang, slow) {
      if (!text || text.length > MAX_TTS_CHARS) throw new UpstreamError('text length not allowed', 'bad_input');
      let res: Response;
      try {
        res = await doFetch('https://api.sarvam.ai/text-to-speech', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'api-subscription-key': env.sarvamKey },
          body: JSON.stringify({
            text,
            language_code: CODES[lang],
            model: env.ttsModel,
            speaker: env.ttsSpeaker,
            pace: slow ? 0.8 : 1.0,
            output_audio_codec: 'mp3',
            speech_sample_rate: 22050,
            // Reads digits and English words naturally inside Gujarati/Hindi sentences.
            enable_preprocessing: true,
          }),
          signal: AbortSignal.timeout(15_000),
        });
      } catch (e) {
        throw new UpstreamError('voice service unreachable', isTimeout(e) ? 'timeout' : 'vendor');
      }
      if (!res.ok) throw await failFrom(res, 'voice service');
      const j = (await res.json().catch(() => ({}))) as { audios?: unknown };
      const audio = Array.isArray(j.audios) && typeof j.audios[0] === 'string' ? j.audios[0] : '';
      if (!audio) throw new UpstreamError('voice service sent no audio', 'vendor');
      return { audio, mime: 'audio/mpeg' };
    },
  };
}

export const noKeyTts: TtsAdapter = {
  async speak() {
    throw new KeyNotSet('Sarvam');
  },
};

export const mockTts = (audio = 'AAAA'): TtsAdapter => ({ speak: async () => ({ audio, mime: 'audio/mpeg' }) });

export const createTts = (env: Env, doFetch?: FetchLike): TtsAdapter => (env.sarvamKey ? sarvamTts(env, doFetch) : noKeyTts);
