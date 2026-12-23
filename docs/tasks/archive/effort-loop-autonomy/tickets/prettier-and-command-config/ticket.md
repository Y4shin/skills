---
type: ticket
subtype: feature
title: Prettier baseline and committed repository command configuration
status: deprecated
workflow_state: done
blocked_by: []
size: l
---

## What to build

Make the repository start from a Prettier-formatted baseline and give the effort loop a real committed command configuration for this repository.

Add Prettier as a developer dependency with industry-standard configuration, a write script, and a non-mutating check script. Format the repository's code and configuration files once in this ticket, leaving Markdown outside the formatting scope. Commit the repository's project settings file with the command configuration: typecheck, a test-typecheck entry, the test suite with a 600 second timeout, lint set to null, and the format entry running the non-mutating check. Replace the local ignored settings file, remove its local exclude entry, and drop the personal ticket budget override so the default 5 applies. Update the settings documentation to explain that committed project commands coexist with global personal loop settings. Add a repository configuration guard test that checks the committed commands against the repository scripts, CI, and formatter.

## Acceptance criteria

- [ ] Prettier is installed with industry-standard configuration, a write script, and a non-mutating check script; Markdown is excluded.
- [ ] Repository code and configuration files are formatted in this ticket and the format check passes from a clean baseline.
- [ ] The committed project settings file carries typecheck, test-typecheck, test with a 600 second timeout, lint null, and the non-mutating format check, and those commands match the repository scripts and CI.
- [ ] The local ignored settings file and its exclude entry are gone, the personal ticket budget of 8 is gone, and the default ticket budget of 5 applies.
- [ ] The settings documentation explains project commands versus global personal loop settings, and the repository configuration guard test passes.
- [ ] The package still ships no project settings directory or default command configuration for other repositories.
- [ ] The full suite and both typechecks pass on the formatted code.

## Blocked by

- None (can start immediately)

## Implementation notes

Prettier 3.10.3 landed as a devDependency with industry-standard `.prettierrc` values and a `.prettierignore` excluding `*.md` plus generated, vendored and local trees; `npm run format` writes and `npm run format:check` checks without mutating, and the repository was formatted once against that baseline (Markdown untouched). `.pi/settings.json` is now committed with the five commands (`typecheck`, `typecheck:tests`, `test` with a 600 second timeout, `lint: null`, `format: npm run format:check`); CI runs the same runnable commands in the same order, the local override and its exclude entry are gone, and the personal `ticketBudget: 8` override is dropped so the default 5 applies. `docs/workflow-settings.md` explains how committed project commands coexist with global personal loop settings, since there is no third local settings path. `tests/repo-config-guard.test.ts` pins the committed config against `package.json` scripts, CI, the Prettier files and the settings page; later tickets start from this clean baseline and update the guard when a script, CI step or formatter expectation changes.
