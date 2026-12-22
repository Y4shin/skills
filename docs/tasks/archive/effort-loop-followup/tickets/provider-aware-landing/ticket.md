---
type: ticket
subtype: feature
title: Provider-aware landing tool for handoff mode
status: deprecated
workflow_state: done
blocked_by: []
size: m
---

## What to build

A landing tool the finalize-effort phase discloses, called from the skill's
landing step. In `handoff` mode it reads the normalised `origin` remote: when
the host is exactly `github.com`, `gh` is installed and authenticated, and the
push policy names a push command, it opens a pull request from the effort branch
into the trunk with `gh pr create` and reports the URL. In every other case (an
unrecognised host, a missing or unauthenticated `gh`, a failed call, no push
command configured) it prints today's pull-request instruction. `local` mode is
untouched, and the tool never merges or deletes the effort branch.

## Acceptance criteria

- [ ] `handoff` with a `github.com` origin, authenticated `gh` and a push command opens a pull request and reports its URL.
- [ ] An unrecognised host, a missing or unauthenticated `gh`, a failed call, and a push policy with no push command each end at the printed instruction.
- [ ] `local` mode behaves exactly as today.
- [ ] The effort branch is never merged or deleted in `handoff`.
- [ ] The finalize-effort phase discloses the tool and the skill's landing step calls it.
- [ ] Approval and merge remain the operator's acts.

## Blocked by

- None (can start immediately)

## Implementation notes

- The landing tool runs `gh` through the tool context's argv seam (`ToolContext.exec`, `ToolExec`, wired to `pi.exec`), not the chain's `runCommand`: the tool is called from the main-thread finalize-effort phase, and `command-gate` has not landed on this base. The architecture seam and contract 11 now name this seam, and the chain's `runCommand` stays the gate and CI gate seam.
- In `handoff`, `landEffort` pushes the effort branch first when the push policy is `always`, then checks host and `gh` and opens the pull request; every other case (unrecognised host, missing or unauthenticated `gh`, failed call, absent exec or git seam, a push that names no command, a failed push) ends at the printed instruction. It never merges or deletes the effort branch.
- `shortPullRequestBody` and `LandedTicket` ship in `src/loop/provider.ts`; ticket 12 reuses this composer, writes `pr-body.md`, and passes it through `LandEffortInput.bodyFile` (the input and `ghPullRequestArgs` already prefer a body file).
- `tw_land_effort` is disclosed by the finalize-effort phase and named in `HAND_BACK_CLOSE_TOOLS`, and returns an additive structured envelope (`opened`, `url`, `provider`, `reason`, `instruction`, `merged: false`, `deleted: false`, `diagnostics`).
- `pushNamesCommand` compares the policy literal `always`, matching the profile schema's `always` / `never` values.

Landed the provider-aware landing (`src/loop/provider.ts`, `tw_land_effort` disclosed by finalize-effort and `HAND_BACK_CLOSE_TOOLS`): in `handoff` it pushes the effort branch when the push policy is `always`, then opens a pull request via `gh pr create` only when the origin host is exactly `github.com` and `gh` is installed and authenticated; every other case ends at today's printed instruction, `local` is untouched, and nothing merges or deletes the branch.
The decision that mattered: `gh` runs through the new `ToolContext.exec` argv seam (wired to `pi.exec`) rather than the chain's `runCommand`, because the tool is called from the main-thread phase; the handler in `src/tools/release.ts` adapts `ProviderCommandRun`'s positional cwd to `ToolExec`'s options bag.
Later tickets: ticket 12 reuses `shortPullRequestBody`/`LandedTicket`, writes `pr-body.md`, and passes it through `LandEffortInput.bodyFile` (the tool handler accepts only `effort` today); a handoff profile with no effort branch answers `branch: null`, `instruction: ""`.
Still stale outside this harvest: `skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md` omits `tw_land_effort` from its finalize-effort row and tool table.
