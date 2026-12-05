# Personal-data shapes in guard and private-guard

Audit 2026-12-05, gap 7: `private-guard` blocks env files, archives, binaries, run output and the `AUTH_PASSWORD` value, but not customer data (NIK, phone numbers) copied from a page source, screenshot or discovery dump into a tracked private file. The core guard does not look for them either.

## Options

1. Shapes in the core denylist, applied by both guards (recommended). Two regular expressions (16-digit NIK, Indonesian mobile number) in `scripts/guard.denylist.txt`; the core guard already scans tracked files and unpushed lines with it, and `private-guard` starts applying the same file to the private repo. One source, no company detail, catches data that never was in `.env`.
2. Match the values of `private/.env*`. Rejected after a dry run: 80 of 152 values (statuses, dates, branch labels) legitimately appear in private docs and code, and data copied from the app (the actual risk) is not in `.env`.
3. A separate pattern list only in `private-guard`. Leaves the public repo unprotected and duplicates the denylist mechanism.

Dry run of option 1 (2026-12-05): 0 hits in the core and private tracked files; the synthetic fixtures (`3200000000000001`, `081200000001`) stay allowed.

## Design

- `scripts/guard.denylist.txt` gains:
  - NIK: `(?<!\d)(?!\d*0{6})\d{16}(?!\d)`
  - mobile: `(?<![\d+])(?!(?:\+?62|0)8\d*0{6})(?:\+?62|0)8\d{8,11}(?!\d)`
  - Synthetic test values are exempt when they hold six zeros in a row (a real NIK cannot: region code and birth date rule it out).
  - Limits, stated in D42: digits only, no separators (`0812-3456-7890` passes); names and agreement numbers have no shape and stay manual (review).
- `scripts/lib/guard-core.mjs` exports `parseDenylist(text): RegExp[]` (moved from `scripts/guard.mjs`, same rules: trimmed, `#` comments and blank lines skipped, flag `i`).
- `scripts/lib/private-guard-core.mjs`: `findPrivateViolations({ trackedFiles, readFile, addedLines, password, denylist })` adds kind `denylist` for a tracked file line (`file:line`) and for an unpushed added line (`commit file`, once per commit and file), message "matches denylist pattern /<source>/". Never the line or the value. `.env.example` is scanned too.
- `scripts/private-guard.mjs` reads `../scripts/guard.denylist.txt` only (never `private/guard.denylist.txt`, whose company terms the private repo must contain), reads files like `guard.mjs` (binary or missing: skipped), and always collects the unpushed lines (today only when the password check runs).
- Unit tests build real-shaped values at runtime (`['3171', '0199', '9999', '0123'].join('')`, an impossible birth day) so no tracked file holds one.

## Tasks

- [ ] 1. Core branch `feat/personal-data-guard`. Failing tests:
  - `tests/unit/scripts/guard-core.spec.ts`: `parseDenylist` keeps the current behavior; the patterns of the real `scripts/guard.denylist.txt` flag a NIK, `08…` and `+62…` mobile numbers, and pass the synthetic fixtures, a date, a 17-digit number and a 9-digit number.
  - `tests/unit/scripts/private-guard-core.spec.ts`: a tracked line and an unpushed line with a NIK are flagged with `file:line` and `commit file`; the output never contains the value; `.env.example` is scanned; existing cases unchanged.
  - `npm run test:unit` fails.
- [ ] 2. Implement `parseDenylist`, use it in `scripts/guard.mjs`; extend `private-guard-core.mjs` and `private-guard.mjs`; add the two lines to `scripts/guard.denylist.txt`. `npm run test:unit` passes.
- [ ] 3. Docs: new row D42 in `docs/ARCHITECTURE.md` (context, decision with the limits above, enforcer `tests/unit/scripts/guard-core.spec.ts`, `tests/unit/scripts/private-guard-core.spec.ts`); D15 names the denylist scan. Private README rule (separate private branch `docs/synthetic-test-values`): synthetic NIK and phone values hold six zeros in a row.
- [ ] 4. Verify: `npm run typecheck`, `npm run lint`, `npm run verify:lint`, `npm run guard`, `npm run test:unit`, `npm run test:uat:unit`; in `private/`, `node ../scripts/private-guard.mjs` is ok. Negative check: a throw-away private branch commits a file with a runtime-impossible NIK, `node ../scripts/private-guard.mjs` fails naming the file and pattern without the value, then the branch is deleted unpushed. No device run.
- [ ] 5. Merge core `feat/personal-data-guard` (owner pushes core) and the private docs branch (Claude pushes, owner's yes), then drop this plan (`docs: drop the executed personal-data-guard plan`).

## Owner decisions (2026-12-05)

- Plan approved.
- UAT staff account names (SA, CMO, PIC) and the dealer in three private test-case files stay as they are (private repo, test accounts).
- Agreement or contract numbers: no shape given, so no pattern is built (YAGNI); they stay a review item.

## Regression risk

Low. A future fixture or doc with a 16-digit id or an `08…` number fails `guard`/`private-guard` with the file and line; the fix is a synthetic value with six zeros. The core guard runs in CI, so a false positive blocks CI until fixed.
