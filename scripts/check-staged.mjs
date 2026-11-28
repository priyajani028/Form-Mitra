// Pre-commit guard: stops a commit that would leak a secret. Reads only what is staged.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const sh = (cmd) => execSync(cmd, { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 });
const files = sh('git diff --cached --name-only --diff-filter=ACM').split('\n').filter(Boolean);
const problems = [];

// 1. Env files other than the example are never committed.
for (const f of files) {
  const base = f.split('/').pop();
  if (/^\.env(\..+)?$/.test(base) && base !== '.env.example') problems.push(`${f}: env files must not be committed (only .env.example)`);
}

// 2. Values from your own local env files.
const localValues = new Set();
for (const name of ['.env', '.env.local']) {
  if (!existsSync(name)) continue;
  for (const line of readFileSync(name, 'utf8').split('\n')) {
    const m = line.match(/^\s*[A-Z0-9_]+\s*=\s*(.+?)\s*$/);
    const v = m?.[1]?.replace(/^["']|["']$/g, '');
    if (v && v.length >= 8) localValues.add(v);
  }
}

// 3. Shapes of well-known keys.
const patterns = [
  [/AIza[0-9A-Za-z_-]{35}/, 'Google API key'],
  [/gsk_[A-Za-z0-9]{20,}/, 'Groq API key'],
  [/sk-(ant-)?[A-Za-z0-9_-]{20,}/, 'API key (sk-...)'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'private key'],
  [/ghp_[A-Za-z0-9]{30,}/, 'GitHub token'],
];

for (const f of files) {
  let text = '';
  try {
    text = sh(`git show :"${f}"`);
  } catch {
    continue;
  }
  if (text.includes('\u0000')) continue; // binary
  for (const [re, label] of patterns) if (re.test(text)) problems.push(`${f}: looks like a ${label}`);
  for (const v of localValues) if (text.includes(v)) problems.push(`${f}: contains a value from your local env file`);
  if (f.split('/').pop() === '.env.example') {
    for (const line of text.split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]*(KEY|SECRET|TOKEN|PASSWORD)[A-Z0-9_]*)\s*=\s*(\S+)/);
      if (m) problems.push(`.env.example: ${m[1]} must have no value`);
    }
  }
}

if (problems.length) {
  console.error('\nCommit stopped. Possible secret:\n  ' + problems.join('\n  ') + '\n\nRemove it, and if a real key was exposed, replace it at the provider.\n');
  process.exit(1);
}
