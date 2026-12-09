// Pre-commit guard: stops a commit that would leak a secret. Reads only what is staged.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Variable names whose values are secrets. Other values (model names, voices, numbers) are fine to commit.
 * COUNTER_USERS holds the counter staff's password hashes ("desk1:scrypt:...") and COUNTER_PATH the desk's unlisted address.
 */
export const SECRET_NAME = /KEY|SECRET|TOKEN|PASSWORD|COUNTER_USERS|COUNTER_PATH/;

/** The values of secret-named variables in an env file's text, 8 characters or longer. COUNTER_USERS adds each password too. */
export function secretValues(envText) {
  const values = new Set();
  for (const line of envText.split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/);
    const v = m?.[2]?.replace(/^["']|["']$/g, '');
    if (!m || !SECRET_NAME.test(m[1]) || !v) continue;
    if (v.length >= 8) values.add(v);
    if (m[1] === 'COUNTER_USERS') {
      for (const entry of v.split(',')) {
        const pass = entry.slice(entry.indexOf(':') + 1).trim();
        if (entry.includes(':') && pass.length >= 8) values.add(pass);
      }
    }
  }
  return values;
}

// Shapes of well-known keys.
const patterns = [
  [/AIza[0-9A-Za-z_-]{35}/, 'Google API key'],
  [/gsk_[A-Za-z0-9]{20,}/, 'Groq API key'],
  [/sk-(ant-)?[A-Za-z0-9_-]{20,}/, 'API key (sk-...)'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/ghp_[A-Za-z0-9]{30,}/, 'GitHub token'],
  [/sb_secret_[A-Za-z0-9_-]{16,}/, 'Supabase secret key'],
  [/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}/, 'JWT (a Supabase service_role key?)'],
  [/scrypt:[A-Za-z0-9_-]{16,}:[A-Za-z0-9_-]{40,}/, 'password hash (COUNTER_USERS)'],
];

/** What is wrong with one staged file. `localValues` are the secret values from your own env files. */
export function problemsIn(f, text, localValues) {
  const problems = [];
  const base = f.split('/').pop();
  // 1. Env files other than the example are never committed.
  if (/^\.env(\..+)?$/.test(base) && base !== '.env.example') problems.push(`${f}: env files must not be committed (only .env.example)`);
  if (text.includes('\u0000')) return problems; // binary
  // 2. Values of secret variables from your own local env files.
  for (const v of localValues) if (text.includes(v)) problems.push(`${f}: contains a secret value from your local env file`);
  // 3. Shapes of well-known keys.
  for (const [re, label] of patterns) if (re.test(text)) problems.push(`${f}: looks like a ${label}`);
  // 4. The example file names secrets but never holds one.
  if (base === '.env.example') {
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(\S+)/);
      if (m && SECRET_NAME.test(m[1])) problems.push(`.env.example: ${m[1]} must have no value`);
    }
  }
  return problems;
}

function main() {
  const sh = (cmd) => execSync(cmd, { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
  const files = sh('git diff --cached --name-only --diff-filter=ACM').split('\n').filter(Boolean);
  const localValues = new Set();
  for (const name of ['.env', '.env.local']) {
    if (existsSync(name)) for (const v of secretValues(readFileSync(name, 'utf8'))) localValues.add(v);
  }
  const problems = [];
  for (const f of files) {
    let text = '';
    try {
      text = sh(`git show :"${f}"`);
    } catch {
      /* unreadable: only its name is checked */
    }
    problems.push(...problemsIn(f, text, localValues));
  }
  if (problems.length) {
    console.error('\nCommit stopped. Possible secret:\n  ' + problems.join('\n  ') + '\n\nRemove it, and if a real key was exposed, replace it at the provider.\n');
    process.exit(1);
  }
}

/**
 * True when `entry` (process.argv[1]) is this script, so it runs as the hook; importing it, as the tests do, runs nothing.
 * Fails closed: if the paths cannot be compared, the checks run.
 */
export function isEntry(entry, self = fileURLToPath(import.meta.url)) {
  try {
    return realpathSync(entry) === realpathSync(self);
  } catch {
    return true;
  }
}
if (isEntry(process.argv[1])) main();
