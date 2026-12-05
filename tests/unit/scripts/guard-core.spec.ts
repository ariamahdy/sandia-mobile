import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

type AddedLine = { commit: string; file: string; line: string };
type Violation = { kind: string; where: string; detail?: string };
type GuardInput = {
  trackedFiles: string[];
  readFile: (path: string) => string | null;
  addedLines: AddedLine[];
  denylist: RegExp[];
  workflows: { file: string; text: string }[];
};
type GuardModule = { findViolations: (input: GuardInput) => Violation[]; parseDenylist: (text: string) => RegExp[] };

const load = async () => (await import(pathToFileURL(resolve('scripts/lib/guard-core.mjs')).href)) as GuardModule;

const SHA = 'a'.repeat(40);
const input = (overrides: Partial<GuardInput> = {}): GuardInput => ({
  trackedFiles: ['README.md', '.env.example', 'src/config/env.ts'],
  readFile: () => 'clean text\n',
  addedLines: [],
  denylist: [/\bforbiddenterm\b/i],
  workflows: [],
  ...overrides,
});

describe('findViolations', () => {
  it('returns nothing for a clean repository', async () => {
    const { findViolations } = await load();
    assert.deepEqual(findViolations(input()), []);
  });

  it('flags a tracked private/ path', async () => {
    const { findViolations } = await load();
    assert.deepEqual(findViolations(input({ trackedFiles: ['private/src/a.ts'] })), [
      { kind: 'private', where: 'private/src/a.ts' },
    ]);
  });

  it('flags env files but allows .env.example', async () => {
    const { findViolations } = await load();
    const found = findViolations(input({ trackedFiles: ['.env', '.env.local', 'config/.env.test', '.env.example'] }));
    assert.deepEqual(
      found.map((v) => v.where),
      ['.env', '.env.local', 'config/.env.test'],
    );
    assert.ok(found.every((v) => v.kind === 'env'));
  });

  it('flags app binaries', async () => {
    const { findViolations } = await load();
    const found = findViolations(input({ trackedFiles: ['apps/demo.apk', 'x.ipa', 'deep/x.AAB'], readFile: () => null }));
    assert.deepEqual(
      found.map((v) => [v.kind, v.where]),
      [
        ['binary', 'apps/demo.apk'],
        ['binary', 'x.ipa'],
        ['binary', 'deep/x.AAB'],
      ],
    );
  });

  it('flags run output folders', async () => {
    const { findViolations } = await load();
    const files = ['test-results/a.png', 'allure-results/b.json', 'allure-report/index.html', 'shared-errors/c.xml'];
    const found = findViolations(input({ trackedFiles: files }));
    assert.deepEqual(
      found.map((v) => [v.kind, v.where]),
      files.map((f) => ['output', f]),
    );
  });

  it('flags a denylist match in tracked text by file and line, without the line text', async () => {
    const { findViolations } = await load();
    const found = findViolations(
      input({ trackedFiles: ['notes.md'], readFile: () => 'ok\nsecret ForbiddenTerm here\n' }),
    );
    assert.deepEqual(found, [{ kind: 'denylist', where: 'notes.md:2', detail: '\\bforbiddenterm\\b' }]);
    assert.ok(!JSON.stringify(found).includes('secret'));
  });

  it('skips binary files and the denylist files themselves', async () => {
    const { findViolations } = await load();
    const found = findViolations(
      input({
        trackedFiles: ['image.png', 'scripts/guard.denylist.txt'],
        readFile: (path) => (path === 'image.png' ? null : 'forbiddenterm\n'),
      }),
    );
    assert.deepEqual(found, []);
  });

  it('flags a denylist match in an unpushed added line once per commit and file, without the line text', async () => {
    const { findViolations } = await load();
    const line = 'secret forbiddenterm';
    const found = findViolations(
      input({
        addedLines: [
          { commit: 'abcdef1234567', file: 'notes.md', line },
          { commit: 'abcdef1234567', file: 'notes.md', line: 'forbiddenterm again' },
          { commit: 'abcdef1234567', file: 'scripts/guard.denylist.txt', line: 'forbiddenterm' },
        ],
      }),
    );
    assert.deepEqual(found, [{ kind: 'unpushed', where: 'abcdef1 notes.md', detail: '\\bforbiddenterm\\b' }]);
    assert.ok(!JSON.stringify(found).includes('secret'));
  });

  it('flags workflow actions not pinned to a full SHA, allows local and docker actions', async () => {
    const { findViolations } = await load();
    const text = [
      'steps:',
      '  - uses: actions/checkout@v7',
      `  - uses: actions/setup-node@${SHA} # v7.1.0`,
      '  - uses: ./.github/actions/local',
      '  - uses: docker://alpine:3',
      '  - { uses: "org/action@main" }',
    ].join('\n');
    const found = findViolations(input({ workflows: [{ file: '.github/workflows/ci.yml', text }] }));
    assert.deepEqual(found, [
      { kind: 'unpinned', where: '.github/workflows/ci.yml:2', detail: 'actions/checkout@v7' },
      { kind: 'unpinned', where: '.github/workflows/ci.yml:6', detail: 'org/action@main' },
    ]);
  });
});

const nik = ['3171', '0199', '9999', '0123'].join('');
const mobile = ['08', '1234', '5678', '91'].join('');
const intlMobile = ['+62', '812', '3456', '7891'].join('');

describe('parseDenylist', () => {
  it('keeps one case-insensitive pattern per line and skips comments and blank lines', async () => {
    const { parseDenylist } = await load();
    const patterns = parseDenylist('# comment\n\n  \\bfoo\\b  \nbar\r\n');
    assert.deepEqual(
      patterns.map((p) => [p.source, p.flags]),
      [
        ['\\bfoo\\b', 'i'],
        ['bar', 'i'],
      ],
    );
  });
});

describe('personal-data shapes in scripts/guard.denylist.txt', () => {
  const hits = async (text: string): Promise<boolean> => {
    const { parseDenylist } = await load();
    return parseDenylist(readFileSync('scripts/guard.denylist.txt', 'utf8')).some((p) => p.test(text));
  };

  it('flags a NIK and Indonesian mobile numbers', async () => {
    for (const text of [`nik: '${nik}'`, `phone ${mobile}`, `call ${intlMobile}`, `62${mobile.slice(1)}`]) {
      assert.ok(await hits(text), `${String(text.length)}-character sample was not flagged`);
    }
  });

  it('passes synthetic values with six zeros in a row, dates and other lengths', async () => {
    for (const text of ['3200000000000001', '081200000001', '+62812000000001', '2026-08-01', `${nik}7`, nik.slice(0, 15), '081234567', mobile.replace(/(\d{4})(\d{4})/, '$1-$2-')]) {
      assert.ok(!(await hits(text)), `${text} was flagged`);
    }
  });
});
