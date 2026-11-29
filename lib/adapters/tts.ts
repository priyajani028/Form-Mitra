import type { Env } from '../env';
import { findVoice, ttsPace } from '../voices';
import { KeyNotSet, UpstreamError, failFrom, isTimeout, type FetchLike, type TtsAdapter } from './types';

const CODES = { gu: 'gu-IN', hi: 'hi-IN', en: 'en-IN' } as const;
export const MAX_TTS_CHARS = 500;

/**
 * Output settings, from Sarvam's text-to-speech docs. mp3 is the format they suggest for web and mobile.
 * 24 kHz is the highest rate every Sarvam endpoint offers (REST and streaming), so a later move to streaming keeps it;
 * mp3 size is set by its bitrate, so it costs no more than 22.05 kHz. Preprocessing reads digits, dates and
 * English words naturally inside Gujarati and Hindi sentences.
 */
export const TTS_OUTPUT = { output_audio_codec: 'mp3', speech_sample_rate: 24000, enable_preprocessing: true } as const;

export function sarvamTts(env: Env, doFetch: FetchLike = fetch): TtsAdapter {
  return {
    async speak(text, lang, slow, opts = {}) {
      if (!text || text.length > MAX_TTS_CHARS) throw new UpstreamError('text length not allowed', 'bad_input');
      // Only a listed voice is used, with its own model: a speaker of another model is refused by the vendor.
      const voice = opts.voice === undefined ? null : findVoice(opts.voice);
      if (opts.voice !== undefined && !voice) throw new UpstreamError('voice not in the list', 'bad_input');
      let res: Response;
      try {
        res = await doFetch('https://api.sarvam.ai/text-to-speech', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'api-subscription-key': env.sarvamKey },
          body: JSON.stringify({
            text,
            language_code: CODES[lang],
            model: voice?.model ?? env.ttsModel,
            speaker: voice?.id ?? env.ttsSpeaker,
            // Slower speech is made slower by the vendor, never stretched in the browser.
            pace: ttsPace(opts.pace ?? 'normal', slow),
            ...TTS_OUTPUT,
            ...(env.ttsTemperature !== undefined ? { temperature: env.ttsTemperature } : {}),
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
