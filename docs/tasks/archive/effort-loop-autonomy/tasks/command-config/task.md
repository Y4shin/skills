---
type: task
subtype: research
title: Specify this repository's committed command configuration and local loop settings
status: deprecated
workflow_state: done
blocked_by: []
---

Decision to settle: the exact `taskWorkflow.commands` entries for this repository's committed `.pi/settings.json`, and how that committed file interacts with local loop settings such as the ticket budget.

Work: inspect `package.json` scripts, the CI workflow commands, and the settings reader. Determine the command names and lines for the committed project config and whether the ignored local `.pi/settings.json` should be merged or replaced. Record findings in `## Notes` through `tw_write_task_note` and write the recommendation into the map before marking done.

Recommended answer: commit the commands the repository actually runs (typecheck, test, format, or the exact equivalents), keep per-repository commands out of the package defaults, and document how local loop settings coexist with the committed file.

## Notes

## Findings

Question: the exact `taskWorkflow.commands` entries for this repository's committed `.pi/settings.json`, and how that file interacts with local loop settings such as the ticket budget.

Sources (read directly, high confidence): `src/loop/command-gate.ts:29-150` (conventional names, parsing, null silencing, timeouts), `src/core/repo-gate.ts:286-299,471-500,579-640,807-861` (settings paths, pickSetting, loop settings, settings map merge), `docs/workflow-settings.md:1-64,125-180`, `package.json:14-47` (files and scripts), `.github/workflows/ci.yml:62-72`, `.github/workflows/release.yml` build steps, `docs/testing.md:52-57`, `src/loop/closeout.ts:55-95,177-186,409-431`, tests `tests/command-gate.test.ts:272-300,723-877`, `tests/settings-map.test.ts:42-71,152-165`, `tests/loop-settings.test.ts:30-96`, `tests/loop-command.test.ts:246-276`.

Current facts:
- The gate recognizes conventional names `typecheck`, `lint`, `test`, `format`; arbitrary non-integer-like names are allowed and run in JSON key order. A string entry is a command line; an object entry is `{ command, timeout? }` with timeout in seconds; `null` marks a conventional name present but non-runnable and silences its warning. Missing conventional names warn. Malformed entries are diagnosed and skipped.
- This repository's actual checks: `npm run typecheck` (`tsc --noEmit`), `npm run typecheck:tests` (`tsc -p tsconfig.test.json`), and `npm test` (`vitest run`). CI runs those in that order after `npm ci`. There is no lint or format script or tooling in `package.json`, CI, docs, or root config.
- `typecheck:tests` is a custom name and would be missed if only the four conventional names were configured; to match CI and `docs/testing.md`, it must appear as its own command entry.
- Only two settings paths exist: `<git-root>/.pi/settings.json` and global `~/.pi/agent/settings.json` (`$PI_CODING_AGENT_DIR/settings.json`). Project entries override global key by key; a malformed project entry shadows the global entry. `taskWorkflow.commands` merges as a map with project entries first then global-only entries.
- The current local `.pi/settings.json` is untracked and contains `taskWorkflow.loop.ticketBudget: 8`; it is hidden from git only by this checkout's `.git/info/exclude` line `.pi/`. There is no third local project settings path.
- `package.json` `files` ships `src`, `skills`, `agents`, and selected docs, not `.pi`, so a committed repository `.pi/settings.json` is not shipped in the package tarball.

Recommended committed `.pi/settings.json` content:
```json
{
  "taskWorkflow": {
    "commands": {
      "typecheck": "npm run typecheck",
      "typecheck:tests": "npm run typecheck:tests",
      "test": { "command": "npm test", "timeout": 600 },
      "lint": null,
      "format": null
    }
  }
}
```
Rationale: key order runs cheapest checks first and matches CI; `lint` and `format` are null because this repository has neither; the timeout on `test` is explicit (the gate also bounds commands by the rung's remaining budget and closeout uses a 15-minute default); `typecheck:tests` runs as a custom entry.

Interaction with local settings:
- Because the committed project file and the local ignored file share one path, the local `ticketBudget: 8` cannot remain in an ignored file at that path once `.pi/settings.json` is committed.
- Recommendation: replace the local file with the commands-only committed file, remove the `.pi/` line from `.git/info/exclude`, and decide separately what happens to the personal budget 8: move it to the global settings file (it applies to repositories whose project file omits `ticketBudget`), commit it as repository policy if the operator wants 8 for everyone, or drop it for the default 5.
- Trade-off: moving budget 8 to global settings affects other repositories without a project budget; committing 8 makes it repository policy and overrides the default 5; dropping it uses the default 5 settled by the non-negotiables task.

Docs and tests:
- Update `docs/workflow-settings.md` to state that per-project commands belong in the committed project file and personal loop settings such as a different ticket budget belong in the global file because there is no third local project settings path.
- Add a repository-config guard test asserting `.pi/settings.json` exists, the commands match `package.json`/CI, `lint` and `format` are null, and `package.json` `files` does not ship `.pi`.
- Ensure the new file uses LF line endings (platform-compat test).
- No existing test appears to assert absence of a repository `.pi/settings.json`; fixture tests use injected paths, but run the full suite after the change.

Open questions for `autonomy-decisions`: fate of `ticketBudget: 8` (global, committed repo policy, or drop); explicit per-command timeouts beyond test; whether to remove the whole `.pi/` exclude line; whether `typecheck:tests` is included (recommended yes).

Confidence: high on facts cited directly.
