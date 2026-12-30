---
type: task
subtype: grilling
title: Settle how crit carries the review loop for architecture fitting
status: stable
workflow_state: done
blocked_by:
- crit-review-tool
---

## Decision to settle

How the review of an architecture artifact is run through `crit` (https://github.com/tomasz-tomczyk/crit), given what `crit-review-tool` establishes about the tool. The operator settled in `interaction-budget` that a run completes on its own, records its assumptions, and hands the artifact to the operator, who reviews and asks for revisions until satisfied. This task fixes how that loop actually works when the review surface is `crit`.

## Parent decisions it depends on

`interaction-budget` set the shape: one behaviour, no profiles; complete the run, record assumptions in a numbered list with inline notes where they landed, correct self-evident mismatches without ceremony, and treat intent-dependent decisions as assumptions to be corrected at review. `crit-review-tool` establishes what `crit` can do and how a review comes back out. `skill-surface` settled the skill shape (one user-invoked `architecture` skill with fit, diff and update modes plus a model-invoked `architecture-core`) and its remaining contract items wait on this one.

## What this session must pin down

- What the operator does in `crit` (comments, threads, resolutions) and what the agent does with the result: how comments attach to specific units, lines, assumptions, and open items, and how the agent turns them into changes.
- How a revise-and-re-review round is opened and closed: who declares the loop finished, and what state in `crit` (unresolved comments, a status) marks a round as still open.
- What survives the loop into the clean architecture: whether review comments and inline notes are stripped, and where a corrected assumption's decision persists so the next diff sees it.
- Whether `crit` is the required review surface for the architecture skill, an option, or the only supported one.
- What this means for the skill prose, the core skill's contract, and the tool surface.

Out of scope: using `crit` for other workflow parts (tickets, reviews of code changes and so on).

## Recommended starting answer

Deferred until `crit-review-tool` reports. The shape to fill in: the architecture skill writes the artifact plus a numbered assumption list, the operator reviews in `crit`, the agent reads the comments back, revises, and repeats, and the review layer is stripped on the final pass into the clean architecture.

## Downstream work this may create

It completes the review side of `skill-surface`, after which the planning frontier is empty and the map can be reconciled for the specification.

## Notes

### Settled, 2026-12-30

#### How assumptions appear in crit

The agent pre-seeds one comment per assumption, anchored on the line where the assumption landed and on its entry in the report's assumption list, so each assumption is a thread the reviewer either resolves (agreed) or replies to (corrected). Resolving them all and clicking Approve ends the round; the resolved threads are the record the agent acts on.

Operator addition: those seeded comments must survive with the repository so a review can be resumed later by someone without the conversation that produced it. The review state therefore has to be stored committable, inside the repository (see location below), not only in crit's user-level state directory. Walk-away scenario: the agent finishes a run and commits or pushes a branch, the operator returns later and can run the same review against the stored comments.

#### The loop is a tool, not prose

The operator asked to go further than writing the crit loop into the skill instructions: the review loop should be carried by dedicated tools of this extension, activated when the architecture skill is opened (`tw_open`). The reason is operational: agents regularly get multi-step CLI choreography wrong (start a blocking daemon, relay the URL, wait for the finish, read the JSON, reply, reopen), and a tool call makes the loop deterministic and testable.

#### Where the review state lives

Inside the repository, in the output directory of the newly created or updated architecture description: a JSON review file next to the architecture files (relative to the architecture description directory), committable and not gitignored. Default behaviour is not to commit it: an ordinary review happens inside one session and needs no commit. The point is that it can be committed when the operator wants to suspend and resume.

#### What closes the loop and hands over authority

The reviewer's Approve click (crit reports `approved: true`) is the authoritative handoff. The agent never resolves its own threads. While any comment is unresolved the round continues. After approval the run reads the resolved and replied threads, persists the resulting decisions into the artifact (assumption resolved: keep; corrected: apply the correction), strips the review layer and proceeds to update in the same run.

#### Crit binary management (new requirement)

The extension owns the crit binary as a managed dependency, through one central resolver every crit-backed tool goes through:

- Locate: if a crit binary is available, verify it is actually crit (the machine has an unrelated `/usr/bin/crit`, the CRIU image tool, which must be rejected) and that its version falls within the range the extension accepts.
- Fetch: when crit is missing, older than required, or outside the accepted range, resolve a canonical per-platform user directory (XDG on Linux, the platform equivalents on macOS and Windows; a library such as `env-paths` may be used, none is in the repository dependencies today), download the matching release asset from the project's GitHub releases (`crit-linux-amd64`, `crit-linux-arm64`, `crit-darwin-amd64`, `crit-darwin-arm64`, `crit-windows-amd64.exe`, `crit-windows-arm64.exe`), verify it against the published `checksums.txt`, and store it there. The managed copy is not added to the PATH.
- Update: a download also triggers when the extension starts requiring a newer crit version than the managed copy.
- Consent: every download, explicit or implicit, is put to the user in a confirmation dialog first ("the task workflow is trying to download crit for review workflows; allow?").
- Refusal: on rejection the tool call fails with an error telling the agent the user rejected the download of crit, that it must abort what it was doing and report that it cannot continue without crit, and that the user can either install crit or tell the agent to try again and approve.

Details left for the specification: the exact accepted version range and its floor, the cache directory name, checksum mismatch handling, and the fallback when a platform has no published binary.

#### Rejected

Instructions-only wiring (the operator wants a tool); keeping the review JSON only in crit's user-level state directory (must be committable next to the architecture); requiring `crit install pi` (adds unrelated skills to a project or user tree); the agent resolving its own comment threads.
