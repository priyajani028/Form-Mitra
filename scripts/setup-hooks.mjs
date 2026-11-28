// Switches on the git hooks in .husky when this folder is a git checkout. Does nothing otherwise (for example inside Docker).
import { chmodSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

if (existsSync('.git')) {
  try {
    for (const h of ['pre-commit', 'pre-push']) if (existsSync(`.husky/${h}`)) chmodSync(`.husky/${h}`, 0o755);
    execSync('git config core.hooksPath .husky', { stdio: 'ignore' });
    console.log('git hooks enabled (.husky)');
  } catch {
    /* git not available: skip */
  }
}
