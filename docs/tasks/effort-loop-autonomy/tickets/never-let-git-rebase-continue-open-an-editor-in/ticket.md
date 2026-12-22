---
type: ticket
subtype: bug
title: Never let git rebase --continue open an editor in the conflict repair path
status: stable
workflow_state: ready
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
