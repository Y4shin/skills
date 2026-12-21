---
type: ticket
subtype: feature
title: Create the effort branch when the loop finds it missing
status: stable
workflow_state: ready
blocked_by: []
size: s
---

## What to build

The git profile resolves an effort branch and the trunk it is created off.
Under `/skill:implement-ticket` the phase open required that branch to exist
already, and `/effort-loop` opens no phase: its chain's branch step only runs
`git branch ticket/<ticket> effort/<effort>`. A fresh effort whose effort
branch does not exist therefore fails at the branch step with git's raw
`fatal: not a valid object name: 'effort/<effort>'`, printed as the chain
reason and again as the report refusal, and nothing in the loop can create the
branch.

The loop ensures the effort branch exists before the first ticket chain runs.
Resolve the effort branch and its base (the profile's trunk) from the same
phase brief that answers the branch, in the drive rather than the ticket
chain, so the end-of-effort pass and the review loop see the branch too. When
the effort branch is missing locally, create it off that base without switching
the checkout; the chain's branch step checks out the ticket branch right after.
An existing effort branch is left untouched, and a profile that names no branch
(flat) does nothing. Thread the base through `ChainBrief`, which today carries
the effort branch name only.

When creation fails, the run stops with a reason naming the effort branch and
the base it was created off, not raw git stderr.

## Acceptance criteria

- [ ] A missing effort branch is created off the profile's trunk before the first ticket chain runs.
- [ ] An existing effort branch is left untouched.
- [ ] A profile that names no branch creates nothing.
- [ ] A failed creation stops the run with a reason naming the branch and its base.
- [ ] Tests cover the missing, existing, flat, and failure cases.

## Blocked by

- None (can start immediately)

## Implementation notes

- `effortBranchFor(root, effort, settingsDeps, ticket?)` in `src/loop/drive.ts` is the one effort-branch resolution: the implement-ticket phase's branch, else the profile's effort-level template the ticket brief resolves as its base. `chainBriefFor` and `ensureEffortBranch` both read it, so the branch ensured and the branch the chain uses cannot drift for a custom profile.
- `ensureEffortBranch(root, effort, settingsDeps, git, ticket?)` leaves an existing branch untouched, does nothing when the profile names no branch, creates a missing branch off `PhaseBrief.trunk` with `git branch` (no checkout), and on failure returns `the effort branch '<branch>' could not be created off '<base>'`, which stops the drive through `refuseReport`.
- `LoopGit.branchExists(branch)` in `src/loop/git.ts` answers with `git rev-parse --verify --quiet refs/heads/<branch>`, a runner failure answering false.
- The ensure runs once per drive run, before the first ticket chain, the end-of-effort pass, or the review loop; it is not repeated per round.
- `ChainBrief` is unchanged: the `What to build` sentence asking to thread the base through it is superseded, because the field had no consumer inside the chain and the architecture contract says the brief gains none.
