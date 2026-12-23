---
type: ticket
subtype: bug
title: Never let git rebase --continue open an editor in the conflict repair path
status: deprecated
workflow_state: done
blocked_by: []
size: s
review_created: true
---

`LoopGit.rebaseContinue` runs a plain `git rebase --continue`. When the repairer stages a conflict resolution without reporting a changed path, the gateway commits nothing and the continue has to create the commit itself, which blocks on an interactive editor because no editor is configured.

What to build:

- In `src/loop/git.ts`, make `rebaseContinue` run the continue with an editor that always succeeds, for example `git -c core.editor=true rebase --continue`. The git seam takes argv only and the production runner passes no environment (`src/pi.ts`), so the argv form is the one that works through both the real runner and the fake runner in tests.
- Leave `rebaseOnto`, `rebaseAbort`, and `mergeAbort` behaviour unchanged.

Tests:

- Update the argv assertion at `tests/loop-git.test.ts:295-298` to the new argument list.
- Add a real-repository test in the scratch fixture: leave a rebase conflict, stage the resolution with `git add` and no commit, call `rebaseContinue` with `GIT_EDITOR` unset, and assert it returns instead of hanging and that the rebased commit exists on the branch.

No em-dashes in prose.

## Implementation notes

Landed: `LoopGit.rebaseContinue()` now runs `git -c core.editor=true rebase --continue`, so a conflict resolution the repairer staged without committing never blocks on an interactive editor.
Decision: the `LoopGit` runner seam takes argv only and `src/pi.ts` passes no environment, so the always-succeeding editor reaches git as `-c core.editor=true` in argv rather than `GIT_EDITOR`.
Tests: the fake-runner argv assertions in `tests/loop-git.test.ts` and `tests/loop-chain.test.ts` moved to the `-c` form, plus a scratch-repo test that unsets `GIT_EDITOR`/`EDITOR`/`VISUAL`, points `GIT_CONFIG_GLOBAL` at a missing file, and drives the continue through `spawnSync` with a timeout so an editor hang fails fast.
Later tickets: any git setting that would otherwise need an environment variable belongs in argv the same way; `rebaseOnto`, `rebaseAbort`, and `mergeAbort` are unchanged. `docs/testing.md` records the seam convention beside the branch refresh notes.
