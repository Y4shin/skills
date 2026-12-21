---
type: ticket
subtype: feature
title: Provider-aware landing tool for handoff mode
status: stable
workflow_state: ready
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
