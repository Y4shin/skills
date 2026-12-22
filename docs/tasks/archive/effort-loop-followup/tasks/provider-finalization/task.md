---
type: task
subtype: grilling
title: "Settle the provider-aware close: opening a pull request instead of merging"
status: deprecated
workflow_state: done
blocked_by:
- provider-remote-research
---

## The decision to settle

How the effort close derives the hosting provider from the remote and opens a
pull request on it, and what happens to the merge modes that exist today.

## Parent decisions

Settled by `non-negotiables`: one provider ships end to end with the seam left
open for the rest; a remote with no recognised provider falls back to the local
merge; archival and landing stay the operator's.

## What the answer rests on

`provider-remote-research` reports how the remote is read, what `handoff` does
now, and which hosting CLI is installed and authenticated.

## Choices to put to the operator

- Which provider ships first, given what the operator's repositories name.
- The detection rules: the hostname of the origin remote, and how self-hosted
  instances and multiple remotes are treated.
- How the request is opened: the hosting CLI, the API, or push plus a printed
  link as `handoff` does today.
- What the profile's `trunkMerge` values become: whether `handoff` grows into
  the PR mode, whether a third value is added, and what `local` keeps doing.
- Whether the pull request body is generated and from what (the specification,
  the changesets, the ticket list).
- What the close reports when it stops at an open request rather than a merge,
  and whether approval and merge stay manual.

## Recommended starting answer

`trunkMerge: "handoff"` becomes provider-aware: when the origin remote names a
supported provider and its CLI is installed and authenticated, the close pushes
the effort branch and opens the pull request with a body built from the
effort's changesets and ticket list, then reports the request URL. When the
remote is unrecognised or the CLI is missing, it prints the link as today.
`local` keeps merging locally. Approval and merge stay the operator's.

## What the answer may create

The archive question: `non-negotiables` placed the approval of a changeset at
archive together with the merge or the pull request.

## Notes

## Round 1, the answers in the operator's terms

**Provider and detection (Q1).** GitHub only, keyed on the normalised `origin`
host being exactly `github.com`. Codeberg stays out (eight repositories, no CLI
or token); a self-hosted or any other host is unrecognised and takes the
fallback, which is today's printed pull-request instruction.

**How the request is opened (Q2).** The `gh` CLI through the command runner.
An npm API library was considered and dropped: authentication would come from
the CLI anyway. Fallback to the printed instruction when `gh` is missing,
unauthenticated, or the call fails. The push policy gates it the same way it
gates the push: a pull request needs the branch pushed, so with no push command
configured the close prints the instruction instead.

**`trunkMerge` and the close report (Q3).** `handoff` grows the provider-aware
behaviour and `local` is untouched; no third value. The close reports the pull
request URL when one was opened and the printed instruction when it fell back.
Approval and merge stay the operator's: the close never merges or deletes the
branch in `handoff`.

**Where the body comes from (Q4).** A sub-agent, refined in round 2.

## Round 2, the landing step and the body writer

**Where the landing lives (Q6).** A new tool the finalize-effort phase
discloses, alongside `tw_write_changesets` and `tw_archive_effort`, called by
the skill's step 7 (the landing step, which runs after the archive). Provider
detection, the `gh` call, the push-policy gate, the fallback and the reported
URL all live in code. The phase brief already carries the trunk-merge mode and
the push policy, so the tool needs no new inputs.

**The body writer (Q7).** A new loop agent `loop-pr-writer`, dispatched from the
landing step with the `pr` skill attached through the sub-agent request's
`skill` field, given the effort branch's diff against the trunk and the
changeset entries the close wrote. It returns the title and the body. If the
dispatch fails, the landing falls back to a short body composed in code from
the effort title and the landed ticket list; if `gh` is unavailable the printed
instruction stands.

**Where the body goes (Q8).** The landing runs after the archive step, so the
effort directory is at `docs/tasks/archive/<effort>/` by then. The body is
written to `pr-body.md` under the effort's `.work/` directory (local, write-exempt,
and it travels with the archived effort so a rerun reuses it), then passed to
`gh pr create --body-file`, the title with `--title`.

## The settled decision

- `trunkMerge` keeps its two values. `handoff` in a repository whose `origin`
  host is exactly `github.com` opens a pull request; `local` unchanged.
- The finalize-effort phase gains a landing tool (step 7 of the skill calls it):
  it gates on the push policy, dispatches `loop-pr-writer` (with the `pr` skill)
  for the title and body, writes `pr-body.md` under the archived effort's
  `.work/`, runs `gh pr create` with `--title` and `--body-file`, and reports the
  URL; on any failure it prints today's instruction. It never merges or deletes
  the branch.
- Unrecognised host, `gh` missing or unauthenticated, no push command, or a body
  dispatch failure all end at the printed instruction or the short composed
  body; approval and merge stay the operator's.
