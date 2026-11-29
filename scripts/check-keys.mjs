#!/usr/bin/env node
/**
 * Checks the keys in .env against the real services, without starting the app.
 * Run: npm run doctor
 * Prints the status and the vendor's own error message. It never prints a key.
 */
import { readFileSync, existsSync } from 'node:fs';

function loadEnv() {
  const env = { ...process.env };
  for (const file of ['.env', '.env.local']) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !line.trim().startsWith('#')) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return env;
}

const env = loadEnv();
// Keep these defaults in step with lib/env.ts.
const cfg = {
  sarvamKey: env.SARVAM_API_KEY || '',
  ttsModel: env.SARVAM_TTS_MODEL || 'bulbul:v4-flash',
  ttsSpeaker: env.SARVAM_TTS_SPEAKER || 'shubh_enhi_companion',
  provider: (env.LLM_PROVIDER || 'none').toLowerCase(),
  geminiKey: env.GEMINI_API_KEY || '',
  geminiModel: env.GEMINI_MODEL || 'gemini-flash-lite-latest',
  geminiThinking: env.GEMINI_THINKING || '',
  groqKey: env.GROQ_API_KEY || '',
  groqModel: env.GROQ_MODEL || 'openai/gpt-oss-20b',
  anthropicKey: env.ANTHROPIC_API_KEY || '',
  anthropicModel: env.ANTHROPIC_MODEL || 'claude-haiku-5-5',
  // LLM_TIMEOUT_DEFAULT_MS in lib/thresholds.ts.
  llmTimeoutMs: Number(env.LLM_TIMEOUT_MS) || 6000,
};

const ok = (m) => console.log(`  OK    ${m}`);
const bad = (m) => console.log(`  FAIL  ${m}`);
const note = (m) => console.log(`        ${m}`);

async function vendorMessage(res) {
  try {
    const j = await res.json();
    return String(j?.error?.message ?? j?.message ?? JSON.stringify(j)).slice(0, 300);
  } catch {
    return '(no message)';
  }
}

async function checkSarvam() {
  console.log(`Sarvam text to speech (model ${cfg.ttsModel}, voice ${cfg.ttsSpeaker})`);
  if (!cfg.sarvamKey) return note('SARVAM_API_KEY is empty: skipped (the app will use the browser voice).');
  try {
    const res = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: { 'api-subscription-key': cfg.sarvamKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'નમસ્તે', language_code: 'gu-IN', model: cfg.ttsModel, speaker: cfg.ttsSpeaker, output_audio_codec: 'mp3', speech_sample_rate: 22050 }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) return ok(`answered ${res.status}. Gujarati text was accepted with this voice.`);
    bad(`${res.status}: ${await vendorMessage(res)}`);
    if (res.status === 401 || res.status === 403) note('The key was refused. Check SARVAM_API_KEY.');
    if (res.status === 400 || res.status === 422) note('The model or voice name is probably wrong. Set SARVAM_TTS_MODEL / SARVAM_TTS_SPEAKER from the Sarvam docs.');
    if (res.status === 402) note('Credits have run out.');
  } catch (e) {
    bad(`could not reach api.sarvam.ai (${e.name}).`);
  }
  note('Speech to text uses the same key; it is tested by speaking once in the app.');
}

async function geminiCall(model, thinking, timeoutMs) {
  const t0 = Date.now();
  const body = {
    contents: [{ role: 'user', parts: [{ text: 'Reply with the JSON {"ok":true}' }] }],
    generationConfig: { responseMimeType: 'application/json', ...(thinking ? { thinkingConfig: { thinkingLevel: thinking } } : {}) },
  };
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': cfg.geminiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: res.status, ms: Date.now() - t0, message: res.ok ? '' : await vendorMessage(res) };
  } catch (e) {
    return { status: 0, ms: Date.now() - t0, message: e.name };
  }
}

async function checkGemini() {
  const timeout = cfg.llmTimeoutMs;
  console.log(`Gemini (model ${cfg.geminiModel}${cfg.geminiThinking ? `, thinking ${cfg.geminiThinking}` : ''}; the app waits ${timeout} ms)`);
  const r = await geminiCall(cfg.geminiModel, cfg.geminiThinking, 30000);
  if (r.status === 200) {
    ok(`answered in ${r.ms} ms.`);
    if (r.ms > timeout) note(`That is slower than the ${timeout} ms the app waits. Try a lite model, or run: npm run doctor -- --models`);
    return;
  }
  bad(r.status ? `${r.status}: ${r.message}` : `no answer in 30 s (${r.message}). A thinking model, or a slow network.`);
  note('Run: npm run doctor -- --models   to time the models your key can use and see which is fast enough.');
}

/** Times a short list of models so you can pick one that answers well inside the app's wait. */
async function compareModels() {
  console.log('Timing Gemini models (each call may take up to 30 s)\n');
  const tries = [
    ['gemini-flash-lite-latest', ''],
    ['gemini-3.1-flash-lite', ''],
    ['gemini-3.5-flash-lite', ''],
    ['gemini-2.5-flash-lite', ''],
    ['gemini-3.8-flash', 'minimal'],
    ['gemini-3.8-flash', ''],
    ['gemini-flash-latest', 'minimal'],
  ];
  for (const [m, th] of tries) {
    const r = await geminiCall(m, th, 30000);
    const label = `${m}${th ? ` (thinking ${th})` : ''}`;
    if (r.status === 200) ok(`${label}: ${r.ms} ms`);
    else bad(`${label}: ${r.status || 'no answer'} ${r.message.slice(0, 110)}`);
  }
  console.log('\nPick one that answers in about 1500 ms or less, then set GEMINI_MODEL (and GEMINI_THINKING if it needed one) in .env.');
}

async function checkGroq() {
  const timeout = cfg.llmTimeoutMs;
  console.log(`Groq (model ${cfg.groqModel}; the app waits ${timeout} ms)`);
  if (cfg.groqModel === 'llama-3.1-8b-instant') note('llama-3.1-8b-instant was retired on the free and developer tiers on 16 Aug 2026. Leave GROQ_MODEL empty to use openai/gpt-oss-20b.');
  const t0 = Date.now();
  try {
    // The same request shape as lib/adapters/interpret.ts.
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.groqKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: cfg.groqModel,
        temperature: 0,
        response_format: { type: 'json_object' },
        ...(/gpt-oss/.test(cfg.groqModel) ? { reasoning_effort: 'low' } : {}),
        messages: [{ role: 'user', content: 'Reply with the JSON {"ok":true}' }],
      }),
      signal: AbortSignal.timeout(15000),
    });
    const ms = Date.now() - t0;
    if (res.ok) {
      ok(`answered ${res.status} in ${ms} ms.`);
      if (ms > timeout) note(`That is slower than the ${timeout} ms the app waits.`);
      return;
    }
    bad(`${res.status}: ${await vendorMessage(res)}`);
    if (res.status === 400 || res.status === 404) note('The model name is probably wrong or retired. See https://console.groq.com/docs/models');
  } catch (e) {
    bad(`could not reach Groq (${e.name}).`);
  }
}

/** One tiny labelling request with the app's settings (low effort, a JSON schema). Prints status, model and time only. */
async function checkAnthropic() {
  const timeout = cfg.llmTimeoutMs;
  console.log(`Claude (model ${cfg.anthropicModel}; the app waits ${timeout} ms)`);
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: cfg.anthropicKey, baseURL: 'https://api.anthropic.com', maxRetries: 0, timeout: 30000, logLevel: 'off', openTelemetry: { traces: false, propagation: false } });
  const schema = { type: 'object', additionalProperties: false, required: ['intent', 'confidence'], properties: { intent: { type: 'string', enum: ['yes', 'no', 'unknown'] }, confidence: { type: 'number' } } };
  const t0 = Date.now();
  try {
    const { data, response } = await client.messages
      .create({
        model: cfg.anthropicModel,
        max_tokens: 1024,
        system: 'You label one short sentence from a person answering a yes-or-no question.',
        messages: [{ role: 'user', content: 'Person said: haan ji' }],
        output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      })
      .withResponse();
    const ms = Date.now() - t0;
    ok(`answered ${response.status} in ${ms} ms (model ${cfg.anthropicModel}).`);
    if (data.stop_reason !== 'end_turn') note(`The answer stopped early (${data.stop_reason}); the app treats that as no answer.`);
    if (ms > timeout) note(`That is slower than the ${timeout} ms the app waits. The first request with a new answer format is slower: run the doctor again before changing anything.`);
  } catch (e) {
    const ms = Date.now() - t0;
    if (e instanceof Anthropic.APIConnectionTimeoutError) return bad(`no answer in 30 s (model ${cfg.anthropicModel}).`);
    if (!(e instanceof Anthropic.APIError) || !e.status) return bad(`could not reach api.anthropic.com (${e.name}).`);
    bad(`${e.status}${e.type ? ` ${e.type}` : ''} after ${ms} ms (model ${cfg.anthropicModel}).`);
    if (e.status === 401 || e.status === 403) note('The key was refused. Check ANTHROPIC_API_KEY.');
    if (e.status === 404) note('The model name is probably wrong, or not available to this key. Check ANTHROPIC_MODEL.');
    if (e.status === 400) note('The model may not accept effort or a JSON schema. Leave ANTHROPIC_MODEL empty to use claude-haiku-5-5.');
    if (e.status === 429) note('Rate limit or spend limit reached.');
  }
}

console.log('Form Mitra key check (keys are never printed)\n');
if (process.argv.includes('--models')) {
  if (!cfg.geminiKey) bad('GEMINI_API_KEY is empty.');
  else await compareModels();
  process.exit(0);
}
await checkSarvam();
console.log('');
if (cfg.provider === 'gemini') {
  if (cfg.geminiKey) await checkGemini();
  else bad('LLM_PROVIDER=gemini but GEMINI_API_KEY is empty.');
} else if (cfg.provider === 'groq') {
  if (cfg.groqKey) await checkGroq();
  else bad('LLM_PROVIDER=groq but GROQ_API_KEY is empty.');
} else if (cfg.provider === 'anthropic') {
  if (cfg.anthropicKey) await checkAnthropic();
  else bad('LLM_PROVIDER=anthropic but ANTHROPIC_API_KEY is empty. Set it in .env, or set LLM_PROVIDER=none to use the offline rules only.');
} else {
  console.log('Language model: LLM_PROVIDER is none, so the app understands speech with its offline rules only.');
  note('Set LLM_PROVIDER=anthropic and ANTHROPIC_API_KEY (or gemini, groq) to let people ask free-form questions in any wording.');
}
