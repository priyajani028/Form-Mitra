#!/usr/bin/env node
/**
 * Checks the keys in .env against the real services, without starting the app.
 * Run: npm run doctor            (or -- --models to time Gemini models, -- --voices to try every listed voice,
 *      -- --turns to send dummy sentences through the app's own model adapter; add --show-text to see its answers,
 *      --model <id> --thinking off|adaptive --effort low|medium --smart <id> to try Claude settings, and --compare
 *      [--set easy|hard|all] [--show-answers] [--configs ...] [--repeat n] [--no-warm] to score Claude configurations side
 *      by side: see scripts/doctor-turns.ts; -- --routing to show, offline and with no key, which sentences the app answers
 *      in code and which go to the model)
 * Prints the status and the vendor's own error message. It never prints a key.
 */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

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
  // The Gujarati voice the app uses when none was picked: SARVAM_TTS_SPEAKER_GU, else SARVAM_TTS_SPEAKER, else the default in lib/voices.json.
  ttsSpeaker: env.SARVAM_TTS_SPEAKER_GU || env.SARVAM_TTS_SPEAKER || 'pooja_gu_conversational',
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
  // A listed voice is sent with its own model, as the app does (app/api/say/route.ts); any other with SARVAM_TTS_MODEL.
  const { voices } = JSON.parse(readFileSync(new URL('../lib/voices.json', import.meta.url), 'utf8'));
  const model = voices.find((v) => v.id === cfg.ttsSpeaker)?.model ?? cfg.ttsModel;
  console.log(`Sarvam text to speech (model ${model}, Gujarati voice ${cfg.ttsSpeaker})`);
  if (!cfg.sarvamKey) return note('SARVAM_API_KEY is empty: skipped (the app will use the browser voice).');
  try {
    const res = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: { 'api-subscription-key': cfg.sarvamKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'નમસ્તે', language_code: 'gu-IN', model, speaker: cfg.ttsSpeaker, ...TTS_OUTPUT }),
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

// Keep in step with TTS_OUTPUT in lib/adapters/tts.ts.
const TTS_OUTPUT = { output_audio_codec: 'mp3', speech_sample_rate: 24000, enable_preprocessing: true };
const SAMPLE = {
  gu: 'નમસ્તે, હું ફોર્મ મિત્ર છું.',
  hi: 'नमस्ते, मैं फॉर्म मित्र हूँ।',
  en: "Hello, I'm Form Mitra.",
};
// LOCALE in lib/i18n.ts, repeated because this check runs in plain Node, without the app's TypeScript.
const LANG_CODE = { gu: 'gu-IN', hi: 'hi-IN', en: 'en-IN' };

/** Asks Sarvam to speak one short line with every voice the app lists (lib/voices.json), in the first language it is good for. Returns the number that failed. */
async function checkVoices() {
  const { voices } = JSON.parse(readFileSync(new URL('../lib/voices.json', import.meta.url), 'utf8'));
  console.log(`Sarvam voices listed in the app (${voices.length}); audio is not saved\n`);
  let failed = 0;
  for (const v of voices) {
    const lang = v.best[0];
    const t0 = Date.now();
    try {
      const res = await fetch('https://api.sarvam.ai/text-to-speech', {
        method: 'POST',
        headers: { 'api-subscription-key': cfg.sarvamKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: SAMPLE[lang], language_code: LANG_CODE[lang], model: v.model, speaker: v.id, ...TTS_OUTPUT }),
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) ok(`${v.id} (${v.model}, ${lang}): ${Date.now() - t0} ms`);
      else (failed++, bad(`${v.id} (${v.model}): ${res.status} ${(await vendorMessage(res)).slice(0, 160)}`));
    } catch (e) {
      failed++;
      bad(`${v.id}: could not reach api.sarvam.ai (${e.name}).`);
    }
  }
  console.log(failed ? `\n${failed} voice(s) failed: remove or fix them in lib/voices.json.` : '\nEvery listed voice works with your key.');
  return failed;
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
    // The same request shape as lib/adapters/groq.ts.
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

// Keep in step with FORM_DATA_KEY_RE and formDataKeyBytes in lib/env.ts (tests/counter/seal.test.ts compares them).
const FORM_DATA_KEY_RE = /^[A-Za-z0-9+/_-]{42}[AEIMQUYcgkosw048]=?$/;
const MAKE_KEY = 'node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"';

/** Why a FORM_DATA_KEY value cannot be used ('missing', 'format', 'weak'), or '' when it can. Never prints the value. */
function formDataKeyProblem(raw) {
  const v = (raw || '').trim();
  if (!v) return 'missing';
  if (!FORM_DATA_KEY_RE.test(v)) return 'format';
  const bytes = Buffer.from(v, 'base64');
  if (bytes.length !== 32) return 'format';
  return new Set(bytes).size < 16 ? 'weak' : '';
}

/**
 * The key that encrypts every stored form (lib/seal.ts). With Supabase it is required: without a usable one the app saves
 * nothing at all (it never stores a form unencrypted). Without Supabase the in-memory store uses a random key of its own.
 */
function checkFormDataKey(supabase) {
  const why = formDataKeyProblem(env.FORM_DATA_KEY);
  const prev = (env.FORM_DATA_KEY_PREVIOUS || '').trim();
  const prevWhy = prev ? formDataKeyProblem(prev) : '';
  if (why === 'missing') {
    if (supabase) {
      bad('FORM_DATA_KEY is empty: with Supabase set, every form send fails ("could not be saved") and the desk cannot open forms. Nothing is ever stored unencrypted.');
      note(`Make a key once and set it in .env and in the host's environment: ${MAKE_KEY}`);
    } else note('FORM_DATA_KEY is empty: the in-memory store encrypts forms with a random key made at start (they are lost on restart anyway). Set one before using Supabase.');
  } else if (why) {
    bad(`FORM_DATA_KEY is not 32 random bytes in base64 (${why === 'weak' ? 'it repeats too few bytes: a placeholder, not a random key' : 'wrong length or characters'}).${supabase ? ' With Supabase set, every form send fails until it is fixed.' : ' The in-memory store uses a random key instead.'}`);
    note(`Make one: ${MAKE_KEY}`);
  } else ok(`FORM_DATA_KEY is a valid 32-byte key: every stored form is encrypted with it${supabase ? '' : ' (in memory)'}.`);
  if (prevWhy) bad('FORM_DATA_KEY_PREVIOUS is not 32 random bytes in base64: forms written with the old key cannot be opened at the desk.');
  else if (prev && prev === (env.FORM_DATA_KEY || '').trim()) note('FORM_DATA_KEY_PREVIOUS is the same as FORM_DATA_KEY: remove it, it does nothing.');
  else if (prev) note('FORM_DATA_KEY_PREVIOUS is set: forms written with it can still be opened. Remove it 25 hours after the rotation (every form is gone by then).');
}

/** The counter: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (one read of the table, no row printed) and COUNTER_USERS. */
async function checkCounter() {
  const url = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  console.log('Counter desk (forms sent to the counter)');
  if (!url && !key) note('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are empty: forms are kept in the server\'s memory (lost on restart).');
  else if (!url || !key) bad(`${url ? 'SUPABASE_SERVICE_ROLE_KEY' : 'SUPABASE_URL'} is empty: both are needed. The app uses its in-memory store until then.`);
  else {
    try {
      const res = await fetch(`${url}/rest/v1/counter_submissions?select=id&limit=1`, {
        headers: { apikey: key, ...(/^eyJ/.test(key) ? { Authorization: `Bearer ${key}` } : {}), Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      if (res.ok) {
        ok(`Supabase answered ${res.status}: the counter_submissions table is there and the key can read it.`);
        // The save function, called with a time-to-live it refuses, so nothing is written: 400 counter_bad_ttl means it is there.
        const fn = await fetch(`${url}/rest/v1/rpc/counter_submit_sealed`, {
          method: 'POST',
          headers: { apikey: key, ...(/^eyJ/.test(key) ? { Authorization: `Bearer ${key}` } : {}), Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({ p_submit_key: '0'.repeat(64), p_sealed: 'doctor', p_content_mac: '0'.repeat(64), p_previous_mac: null, p_ttl_seconds: 0 }),
          signal: AbortSignal.timeout(10000),
        });
        const said = await fn.json().catch(() => null);
        if (said?.message === 'counter_bad_ttl') ok('The counter_submit_sealed function is there: forms are saved encrypted, in one transaction.');
        else if (fn.status === 404) bad('The counter_submit_sealed function is missing: run supabase/migrations/20261212000000_counter_sealed.sql (after *_counter_submissions.sql) in the SQL editor.');
        else bad(`The counter_submit_sealed function did not answer as expected (${fn.status}). Run the migrations again: supabase/migrations/*.sql, in order.`);
      } else {
        bad(`Supabase answered ${res.status}: ${await vendorMessage(res)}`);
        if (res.status === 401 || res.status === 403) note('The key was refused. Use the service-role (secret) key from Project Settings > API Keys, not the anon or publishable key.');
        if (res.status === 404) note('The table is missing: run supabase/migrations/*_counter_submissions.sql in the SQL editor.');
      }
    } catch (e) {
      bad(`could not reach ${url.replace(/^https?:\/\//, '')} (${e.name}). Check SUPABASE_URL (https://<project>.supabase.co).`);
    }
  }
  checkFormDataKey(!!(url && key));
  const users = (env.COUNTER_USERS || '').split(',').map((x) => x.trim()).filter(Boolean);
  const path = (env.COUNTER_PATH || '').trim().replace(/^\/+|\/+$/g, '');
  const pathOk = /^[A-Za-z0-9_-]{8,64}$/.test(path) && !['api', 'token', 'print', 'icons', 'docs', 'audio', 'mitra', '_next', 'counter'].includes(path.toLowerCase());
  if (!users.length && !path) note('COUNTER_USERS and COUNTER_PATH are empty: there is no counter desk (every address for it is a 404).');
  else if (!path) bad('COUNTER_USERS is set but COUNTER_PATH is empty: the desk stays off. Set COUNTER_PATH to a secret segment such as desk-k7f3q.');
  else if (!pathOk) bad('COUNTER_PATH must be one segment of 8 to 64 letters, digits, dashes or underscores: the desk stays off.');
  else if (!users.length) bad('COUNTER_PATH is set but COUNTER_USERS is empty: the desk stays off.');
  if (users.length) {
    const plain = users.filter((u) => !u.slice(u.indexOf(':') + 1).startsWith('scrypt:'));
    // The address itself is not printed: it is meant to stay unguessable.
    ok(`COUNTER_USERS lists ${users.length} counter user(s); ${plain.length} with a plain password.${pathOk ? ' Sign in at /<COUNTER_PATH>.' : ''}`);
    const short = plain.filter((u) => u.slice(u.indexOf(':') + 1).length < 12).map((u) => u.slice(0, Math.max(0, u.indexOf(':'))));
    if (short.length) bad(`${short.join(', ')}: the password is shorter than 12 characters, so that name cannot sign in.`);
    if (plain.length) note('To keep a hash instead of the password: npm run hash-password');
  }
  const ttl = env.SUBMISSION_TTL_HOURS;
  if (ttl && !(Number(ttl) >= 1 && Number(ttl) <= 24)) {
    const n = Number(ttl);
    bad(`SUBMISSION_TTL_HOURS=${ttl} is not 1 to 24: the app uses ${Number.isFinite(n) ? Math.min(24, Math.max(1, n)) : 24}.`);
  }
  const trust = (env.TRUST_PROXY || '').trim();
  // 5 is TRUST_PROXY_MAX in lib/forwarded.ts, repeated like LANG_CODE above.
  if (trust && !(/^\d+$/.test(trust) && Number(trust) <= 5)) bad(`TRUST_PROXY=${trust} is not a whole number from 0 to 5: the app uses ${env.VERCEL ? 1 : 0}.`);
  else if (trust && trust !== '0') note(`TRUST_PROXY=${trust}: the rate limits count the address ${trust} hop(s) from the right of X-Forwarded-For. Make sure the app is reachable only through ${trust === '1' ? 'that proxy' : 'those proxies'}.`);
}

async function loadTs(file) {
  // Runs a TypeScript file of the app through Vite (installed with the test tools).
  const vite = await import('vite').catch(() => null);
  if (!vite?.runnerImport) {
    bad('This check needs the dev dependencies. Run: npm install');
    process.exit(1);
  }
  return (await vite.runnerImport(fileURLToPath(new URL(file, import.meta.url)))).module;
}

if (process.argv.includes('--routing')) {
  // Offline: no key and no network. Exits 1 when an utterance took a path other than the expected one.
  const module = await loadTs('./doctor-routing.ts');
  process.exit(module.runRouting() ? 1 : 0);
}
console.log('Form Mitra key check (keys are never printed)\n');
if (process.argv.includes('--voices')) {
  // Exits 1 when the voices could not be checked or any of them failed, so a script can rely on it.
  if (!cfg.sarvamKey) {
    bad('SARVAM_API_KEY is empty.');
    process.exit(1);
  }
  process.exit((await checkVoices()) ? 1 : 0);
}
/** The value after a flag (`--model claude-haiku-5-5`), or undefined. */
const argValue = (name) => {
  const i = process.argv.indexOf(name);
  return i >= 0 && i + 1 < process.argv.length && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : undefined;
};

if (process.argv.includes('--turns')) {
  // Runs scripts/doctor-turns.ts with the app's real adapter, loaded through Vite (installed with the test tools).
  const turns = {
    showText: process.argv.includes('--show-text'),
    model: argValue('--model'),
    thinking: argValue('--thinking'),
    effort: argValue('--effort'),
    smart: argValue('--smart'),
    compare: process.argv.includes('--compare'),
    set: argValue('--set'),
    showAnswers: process.argv.includes('--show-answers'),
    configs: argValue('--configs'),
    repeat: argValue('--repeat') ? Number(argValue('--repeat')) : undefined,
    warm: !process.argv.includes('--no-warm'),
  };
  // Claude settings and --compare always use Claude, whatever LLM_PROVIDER says.
  const claude = turns.compare || !!(turns.model || turns.thinking || turns.effort || turns.smart);
  const provider = claude ? 'anthropic' : cfg.provider;
  const key = { anthropic: cfg.anthropicKey, gemini: cfg.geminiKey, groq: cfg.groqKey }[provider];
  if (!key) {
    bad(claude ? 'ANTHROPIC_API_KEY is empty: Claude settings and --compare need it in .env.' : cfg.provider === 'none' ? 'LLM_PROVIDER is none: set it to anthropic, gemini or groq, with its key, in .env.' : `LLM_PROVIDER=${cfg.provider} but its API key is empty.`);
    process.exit(1);
  }
  const module = await loadTs('./doctor-turns.ts');
  process.exit((await module.runTurns(env, turns)) ? 1 : 0);
}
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
if (cfg.provider !== 'none') {
  console.log('');
  note('To try the app\'s own prompt on dummy sentences (timings and cache reads): npm run doctor -- --turns');
  if (cfg.anthropicKey) note('To score Claude settings side by side (accuracy, time, tokens): npm run doctor -- --turns --compare');
}
console.log('');
await checkCounter();
if (env.RATE_LIMIT_PER_MIN) {
  console.log('');
  note('RATE_LIMIT_PER_MIN is no longer read. Each route has its own limit: RATE_LIMIT_STT_PER_MIN (60), RATE_LIMIT_SAY_PER_MIN (240), RATE_LIMIT_INTERPRET_PER_MIN (120).');
}
