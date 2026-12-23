---
type: ticket
subtype: bug
title: Continue a multi-commit rebase refresh conflict through the repairer
status: deprecated
workflow_state: done
blocked_by: []
size: s
review_created: true
---

When a stale ticket branch conflicts on more than one commit, the refresh aborts after the first repair: `LoopGit.rebaseContinue` returns void, so any non-zero exit from `git -c core.editor=true rebase --continue` is caught in `src/loop/chain.ts` as the refresh failing and the chain aborts the rebase and climbs with `the branch refresh could not continue after the repair`, even when the rung's recovery allowance and wall-clock budget still have room. Change `rebaseContinue` in `src/loop/git.ts` to report what happened: a completed continue, or a further conflict with its conflicted paths (read from `conflictPaths()`), rejecting with the git error for any other failure. In the chain, a further conflict goes back through the repair gateway with the same `branch refresh conflict: <paths>` detail while the shared per-rung allowance and budget permit, and each repaired round commits the accepted paths and continues the rebase again; the abort-and-climb path stays for an exhausted allowance or budget, a failed repair, and a continue that fails for a reason other than a conflict. Add a scratch-repository test with a ticket branch carrying two commits that both conflict, asserting the refresh completes and lands without climbing while the allowance lasts, plus a test that exhausting the allowance still aborts and climbs. Record the new `rebaseContinue` contract in the branch refresh seam of the effort's architecture document.

## Implementation notes

`LoopGit.rebaseContinue()` now answers `RebaseContinueOutcome`: `{ status: "completed" }` when the rebase finishes, or `{ status: "conflict"; paths }` with the unmerged paths from `conflictPaths()` when a later commit in a multi-commit rebase conflicts, rejecting with the git error for any other failure. The chain's refresh wraps repair and continue in a loop: each further conflict goes back through the repair gateway with the same `branch refresh conflict: <paths>` detail while the shared per-rung allowance and wall-clock budget last, while `changed` accumulates across rounds so the gate and verification still rerun when any round touched source. A spent allowance still aborts the rebase and climbs with the gateway's detail, and a continue failing for a non-conflict reason keeps `the branch refresh could not continue after the repair: <error>`. `docs/testing.md` records the new contract and the multi-commit scratch-repo fixture recipe (two conflicting commits repaired round by round, three exhausting the rung's two repairs at `repairs === 4`).
