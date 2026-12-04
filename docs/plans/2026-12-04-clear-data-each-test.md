# Clear app data before each test (opt-in)

Owner decision (2026-12-04, option A of three): an opt-in env key makes the per-test reset clear the app data,
for an app whose restored launch screen is not stable.

## Problem

D31/D35: before every test but the first of a spec file the root `beforeEach` terminates and activates the app, and
the test starts from the screen the app restores. Measured on a private app (2026-12-04, look-only probes): the
first cold start after login restores the role screen, the second one shows the login screen, so the second and
later tests of a spec start on different screens. Rejected: branching on the screen in the flow (`if` in specs and
flows, hides the app behavior), logging out in `afterEach` (no logout control once a test fails deep in a screen).

## Design

- `CLEAR_DATA_EACH_TEST`: optional, `true` or `false`, empty or missing = `false`. An app value: allowed in
  `private/.env.<app>` (`APP_KEYS`), for the demo in the root `.env`.
- `Env.clearDataEachTest: boolean`. `loadEnv` rejects `CLEAR_DATA_EACH_TEST=true` with `NO_RESET=true`:
  `CLEAR_DATA_EACH_TEST: needs NO_RESET=false`.
- `rootHooks` takes `() => { appId: string; clearData: boolean }` instead of `() => string`; a later test calls
  `resetApp(appId, clearData)`. `root-hooks.ts` passes `clearData = android && clearDataEachTest`, the expression
  `appLifecycle` uses for the spec-level clear. D35 (skip the first test) is unchanged.
- Docs: `docs/ARCHITECTURE.md` decision D41 (context generic: "a private app loses its login on every second cold
  start"; no app name), D31 note "amended by D41", the reset paragraph; `.env.example` gains the commented key.

## Tasks

- [x] 1. Env (test first, `tests/unit/config/env.spec.ts`): `it('CLEAR_DATA_EACH_TEST defaults to false')`
  (`clearDataEachTest === false` without the key and with `''`), `it('CLEAR_DATA_EACH_TEST must be the string true
  or false')` (`'yes'` -> `CLEAR_DATA_EACH_TEST: must be true or false`), `it('CLEAR_DATA_EACH_TEST needs
  NO_RESET=false')`. `tests/unit/config/uat-app.spec.ts`: `it('takes CLEAR_DATA_EACH_TEST from the app file')`.
  Implement in `src/config/env.ts` and `src/config/uat-app.ts`. Verify: `npm run test:unit`.
- [x] 2. Hooks (test first, `tests/unit/hooks/lifecycle.spec.ts`): existing `rootHooks` tests pass
  `() => ({ appId: 'app', clearData: false })`; new `it('clears the app data for every later test when asked')`
  (calls: `mobile: clearApp`, `mobile: changePermissions`, `activate app` per later test, none for the first). Implement in
  `src/hooks/lifecycle.ts` and `src/hooks/root-hooks.ts`. Verify: `npm run test:unit`, `npm run typecheck`.
- [x] 3. Docs: D41, D31 note, reset paragraph, `.env.example` (`# CLEAR_DATA_EACH_TEST=false` with one comment
  line). Verify: `npm run lint`, `npm run verify:lint`, `npm run guard`.
- [x] 4. Device (owner yes): `npm run doctor`, `npm run test:stability` (demo, key unset, about 6 min) proves the
  default path; then the private MP branch sets the key in `private/.env.mp` (not committed) and runs its spec.
- [ ] 5. Commit per task on `feat/clear-data-each-test`, merge to `main` with a merge commit after the owner's yes
  (the owner pushes core); drop this plan in its own commit.

## Results (2026-12-04)

- Unit 119 passing; typecheck, lint, verify:lint, guard clean. Device: doctor 8/8, demo `test:stability` 9/9 spec
  files with the key unset; the private app spec 3/3 and `--repeat 3` 9/9 with the key set.
- CLAUDE.md test-independence rule points to D41 (owner request).
