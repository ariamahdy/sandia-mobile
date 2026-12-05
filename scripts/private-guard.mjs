import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { trackedFiles, unpushedAddedLines } from './lib/git-diff.mjs';
import { parseDenylist } from './lib/guard-core.mjs';
import {
  findPrivateViolations,
  formatPrivateViolation,
  MIN_PASSWORD_LENGTH,
  passwordFromEnv,
} from './lib/private-guard-core.mjs';

const cwd = process.cwd();
const password = passwordFromEnv(existsSync('.env') ? readFileSync('.env', 'utf8') : '');
const checkPassword = password.length >= MIN_PASSWORD_LENGTH;
const tracked = trackedFiles(cwd);
const denylist = parseDenylist(readFileSync(join(import.meta.dirname, 'guard.denylist.txt'), 'utf8'));

const readFile = (file) => {
  if (!existsSync(file) || !lstatSync(file).isFile()) return null;
  const content = readFileSync(file);
  return content.includes(0) ? null : content.toString('utf8');
};

const problems = findPrivateViolations({
  trackedFiles: tracked,
  addedLines: unpushedAddedLines(cwd),
  password: checkPassword ? password : '',
  readFile,
  denylist,
}).map(formatPrivateViolation);

if (problems.length > 0) {
  for (const problem of problems) console.error(`private-guard: ${problem}`);
  process.exit(1);
}
const note = checkPassword ? '' : `, password check skipped (no AUTH_PASSWORD of ${String(MIN_PASSWORD_LENGTH)}+ characters in .env)`;
console.log(`private-guard: ok (${String(tracked.length)} tracked files, ${String(denylist.length)} denylist patterns${note})`);
