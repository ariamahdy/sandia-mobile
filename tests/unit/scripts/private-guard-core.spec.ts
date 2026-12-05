import { strict as assert } from 'node:assert';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

type AddedLine = { commit: string; file: string; line: string };
type Violation = { kind: string; where: string; detail?: string };
type PrivateGuardInput = {
  trackedFiles: string[];
  addedLines: AddedLine[];
  password: string;
  readFile?: (path: string) => string | null;
  denylist?: RegExp[];
};
type PrivateGuardModule = {
  MIN_PASSWORD_LENGTH: number;
  findPrivateViolations: (input: PrivateGuardInput) => Violation[];
  formatPrivateViolation: (violation: Violation) => string;
  passwordFromEnv: (text: string) => string;
};

const load = async () =>
  (await import(pathToFileURL(resolve('scripts/lib/private-guard-core.mjs')).href)) as PrivateGuardModule;

describe('findPrivateViolations', () => {
  it('returns nothing for a clean private repository', async () => {
    const { findPrivateViolations } = await load();
    assert.deepEqual(
      findPrivateViolations({ trackedFiles: ['.env.example', 'src/pages/a.page.ts'], addedLines: [], password: '' }),
      [],
    );
  });

  it('flags env files, archives, app binaries and run output', async () => {
    const { findPrivateViolations } = await load();
    const files = ['.env', 'cfg/.env.uat', 'logs.zip', 'apps/app.apk', 'app.ipa', 'test-results/a.xml', 'allure-results/x', 'allure-report/i.html', 'shared-errors/e.xml'];
    const found = findPrivateViolations({ trackedFiles: [...files, '.env.example'], addedLines: [], password: '' });
    assert.deepEqual(
      found.map((v) => v.where),
      files,
    );
  });

  it('flags an unpushed line that adds the password, without printing it', async () => {
    const { findPrivateViolations } = await load();
    const password = 'Sup3r-secret';
    const found = findPrivateViolations({
      trackedFiles: [],
      addedLines: [
        { commit: '1234567890abc', file: 'src/data/user.factory.ts', line: `const p = '${password}';` },
        { commit: '1234567890abc', file: 'src/data/user.factory.ts', line: `again ${password}` },
      ],
      password,
    });
    assert.deepEqual(found, [{ kind: 'password', where: '1234567 src/data/user.factory.ts' }]);
    assert.ok(!JSON.stringify(found).includes(password));
  });

  it('skips the password check below the minimum length', async () => {
    const { findPrivateViolations, MIN_PASSWORD_LENGTH } = await load();
    assert.equal(MIN_PASSWORD_LENGTH, 6);
    const found = findPrivateViolations({
      trackedFiles: [],
      addedLines: [{ commit: '1234567890abc', file: 'a.ts', line: 'abc' }],
      password: 'abc',
    });
    assert.deepEqual(found, []);
  });
});

describe('findPrivateViolations with the core denylist', () => {
  const nik = ['3171', '0199', '9999', '0123'].join('');
  const denylist = [/(?<!\d)\d{16}(?!\d)/i];
  const texts: Record<string, string> = {
    'docs/test-cases/a.txt': `first line\nNIK ${nik}\n`,
    '.env.example': `X=${nik}\n`,
    'src/clean.ts': 'clean\n',
  };
  const readFile = (file: string): string | null => texts[file] ?? null;

  it('flags tracked lines, .env.example included, with file, line and pattern but never the value', async () => {
    const { findPrivateViolations, formatPrivateViolation } = await load();
    const found = findPrivateViolations({ trackedFiles: Object.keys(texts), addedLines: [], password: '', readFile, denylist });
    assert.deepEqual(
      found.map((v) => [v.kind, v.where]),
      [
        ['denylist', 'docs/test-cases/a.txt:2'],
        ['denylist', '.env.example:1'],
      ],
    );
    const printed = found.map(formatPrivateViolation).join('\n');
    assert.ok(printed.includes(denylist[0]?.source ?? 'missing'));
    assert.ok(!printed.includes(nik));
  });

  it('flags an unpushed added line once per commit and file, without the value', async () => {
    const { findPrivateViolations, formatPrivateViolation } = await load();
    const found = findPrivateViolations({
      trackedFiles: [],
      addedLines: [
        { commit: '1234567890abc', file: 'notes.txt', line: `a ${nik}` },
        { commit: '1234567890abc', file: 'notes.txt', line: `b ${nik}` },
        { commit: '1234567890abc', file: 'clean.txt', line: 'clean' },
      ],
      password: '',
      readFile,
      denylist,
    });
    assert.deepEqual(
      found.map((v) => [v.kind, v.where]),
      [['denylist', '1234567 notes.txt']],
    );
    assert.ok(!found.map(formatPrivateViolation).join('\n').includes(nik));
  });
});

describe('passwordFromEnv', () => {
  it('reads AUTH_PASSWORD, trimming spaces and matching quotes', async () => {
    const { passwordFromEnv } = await load();
    assert.equal(passwordFromEnv('AUT=uat\nAUTH_PASSWORD= "p@ss w0rd" \n'), 'p@ss w0rd');
    assert.equal(passwordFromEnv("AUTH_PASSWORD='abc123'"), 'abc123');
    assert.equal(passwordFromEnv('AUTH_PASSWORD=plain\r\n'), 'plain');
  });

  it('returns an empty string when AUTH_PASSWORD is absent', async () => {
    const { passwordFromEnv } = await load();
    assert.equal(passwordFromEnv('AUT=uat\n'), '');
  });
});
