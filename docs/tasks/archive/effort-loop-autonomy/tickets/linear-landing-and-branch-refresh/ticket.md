---
type: ticket
subtype: feature
title: Linear ticket landing and stale branch refresh
status: deprecated
workflow_state: done
blocked_by:
- recovery-and-verifier-feedback
size: l
---

## What to build

Keep the effort branch history linear and prevent stale ticket branches from causing landing conflicts.

Before verification and before landing, ensure the ticket branch is checked out, recovering from a failed landing that left the effort branch checked out, and rebase a stale ticket branch onto the current local effort branch. In the normal sequential case no rebase happens; the loop never fetches from origin. Landing applies the ticket diff as one squash commit with a semantic ticket message on the effort branch, so no merge commit and no WIP commit noise enters the shared history; delete the ticket branch only on success. Extend the landing contract with explicit conflict paths and have the land worker leave a conflicted squash merge in progress and report those paths. Until the later repairer ticket integrates conflict repair, abort a refresh or landing conflict cleanly and climb the ladder. The final effort landing into the trunk keeps the profile's existing merge mode and merge flag. Add tests for sequential no-op, stale branch rebase, checkout recovery, squash landing history, branch deletion, conflict evidence, and unchanged final effort landing.

## Acceptance criteria

- [ ] The ticket branch is checked out at attempt start and rebased onto the local effort branch before verification and landing only when stale; no origin fetch occurs.
- [ ] Landing produces one semantic squash commit on the effort branch with no merge commit or WIP commits, and deletes the ticket branch only on success.
- [ ] The landing contract carries explicit conflict paths; a conflicted landing merge is left in progress with paths reported.
- [ ] Until conflict repair integration, refresh and landing conflicts abort cleanly and climb.
- [ ] The final effort landing keeps the profile merge mode and flag.
- [ ] Tests cover the full landing and refresh surface; docs and both typechecks pass.

## Blocked by

- `recovery-and-verifier-feedback`

## Implementation notes

Deviation reconciliation before rerun: the architecture now names `LoopGit.mergeAbort()` (merge --abort with reset --merge fallback for a squash conflict), `rebaseOnto`'s `merge-base --is-ancestor` no-op and `git rebase --autostash <base>` (the chain leaves `docs/tasks/state.yaml` dirty), a no-path rebase failure climbing with its error, and the interim climb details `branch refresh conflict: <paths>` and `landing conflict: <paths>` with abort-failure notes. The shared land procedure squash-lands for both land workers; the implement-ticket bug and feature resources, `SKILL.md` chain-args comment, `ticket-chain.js` comments, and the land role label (`ticket lander`) were aligned, and the shared procedure now names `conflict_paths` only where the task schema carries it. `conflict_paths` stays on `StepPointers` for ticket 7's `repairRequest`. Keep `mergeAbort` and the autostash refresh as implemented; no further code change is needed on rerun.

Correction to the reconciliation note: the land role label is `ticket integrator`, not `ticket lander`, because a stable-layer prompt test forbids the `land` step key anywhere in the phase-and-role layer. The architecture matches `ticket integrator`.

Ticket landing is now one squash commit on the effort branch (`ticket(<slug>): <title>`) with the ticket branch deleted only on success, and the chain checks the ticket branch out at attempt start and refreshes a stale ticket branch from the local effort branch before verification and landing without ever fetching origin. `LoopGit` gained `rebaseOnto` (no-op on `merge-base --is-ancestor`, otherwise `git rebase --autostash`), `rebaseAbort`, `rebaseContinue`, `conflictPaths`, and `mergeAbort` (falling back to `reset --merge` because a conflicted squash merge writes no `MERGE_HEAD`). `LAND_FIELDS_SCHEMA` now requires `conflict_paths`; until ticket 8 integrates the repairer, a refresh or landing conflict aborts cleanly and climbs with `branch refresh conflict: <paths>` or `landing conflict: <paths>`, and the land role label is `ticket integrator`. The harvest folded the remaining stale merge prose in `docs/engineering/implement-ticket.md` (close-out push, close-out end, CI gate) and clarified in `docs/git-workflows.md` that the land task receives the merge flag as a pointer but never applies it; `tests/skills.test.ts` still names its non-loop land test as a merge, and `StepPointers.conflict_paths` has no composer allowlist until ticket 7's `repairRequest`.
