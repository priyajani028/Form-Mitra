// Makes a scrypt hash of a counter password, to put in COUNTER_USERS instead of the password itself:
//   npm run hash-password            (asks for the password; nothing is shown or kept)
//   COUNTER_USERS="desk1:scrypt:<salt>:<hash>,desk2:scrypt:..."
// The same scrypt settings as lib/counterauth.ts: N=16384, r=8, p=1, 32 bytes, a random 16-byte salt, base64url.
import { randomBytes, scrypt } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
/** The same as MIN_PASSWORD in lib/counterauth.ts. */
const MIN_LENGTH = 12;

/** `scrypt:<salt>:<hash>` for a password. */
export function hashPassword(password, salt = randomBytes(16)) {
  return new Promise((ok, fail) =>
    scrypt(password, salt, 32, OPTIONS, (e, key) => (e ? fail(e) : ok(`scrypt:${salt.toString('base64url')}:${key.toString('base64url')}`))),
  );
}

/** Reads one line from the terminal without showing it (or from a pipe: `printf '%s' "$PW" | npm run -s hash-password`). */
function readPassword(prompt) {
  return new Promise((ok) => {
    const input = process.stdin;
    if (!input.isTTY) {
      let text = '';
      input.setEncoding('utf8');
      input.on('data', (d) => (text += d));
      input.on('end', () => ok(text.replace(/\r?\n$/, '')));
      return;
    }
    process.stderr.write(prompt);
    let text = '';
    input.setRawMode(true);
    input.setEncoding('utf8');
    input.resume();
    const onData = (ch) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n' || c === '\u0004') {
          input.setRawMode(false);
          input.pause();
          input.off('data', onData);
          process.stderr.write('\n');
          return ok(text);
        }
        if (c === '\u0003') {
          input.setRawMode(false);
          process.stderr.write('\n');
          process.exit(130);
        }
        if (c === '\u007f' || c === '\b') text = text.slice(0, -1);
        else text += c;
      }
    };
    input.on('data', onData);
  });
}

async function main() {
  const password = await readPassword('Counter password (not shown): ');
  if (!password) return void (console.error('No password given.'), process.exit(1));
  if (password.includes(',')) return void (console.error('A password cannot contain a comma (COUNTER_USERS separates users with commas).'), process.exit(1));
  if (password.length < MIN_LENGTH) return void (console.error(`Use a password of at least ${MIN_LENGTH} characters.`), process.exit(1));
  console.log(await hashPassword(password));
  console.error('Put it after the name in COUNTER_USERS, for example  desk1:scrypt:...  (the hash is not a secret key, but keep it private).');
}

let entry = false;
try {
  entry = realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
} catch {
  entry = false;
}
if (entry) void main();
