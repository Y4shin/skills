---
type: ticket
subtype: feature
title: "The arch_review tool: working-tree crit rounds over a candidate"
status: stable
workflow_state: done
blocked_by:
- architecture-model-validator
- crit-integration-module
size: m
---

## What to build

`arch_review`, the tool that puts an architecture candidate in front of the operator as a crit review, as a thin layer over the crit integration module.

`request_review` verifies the directory is an actual architecture description and that no candidate unit's `prose_basis` differs from the source architecture's, starts a crit session in working-tree mode over its whole reviewable set (every markdown file plus the report; no file list is accepted, so the model cannot hide a file), seeds one comment per assumption anchored on the line where the assumption landed and on its entry in the report, runs the review in the background, and returns at once with a started state, the session id, the URL and the review file. When the reviewer finishes a round, the extension posts an asynchronous message carrying the approved flag, the round number and the unresolved count. `resume` defaults to true and reuses a stored session; `fresh` discards one only after an explicit user confirmation, and a refusal fails the call explaining the user declined.

`collect` returns the stored state after a finished round and refuses while a review is in progress, with the guidance that the agent will be notified and should not call again. `reply` is refused while a review runs, posts replies to comment ids, and can never resolve a thread. There is no wait or timeout parameter.

The review state is a JSON file inside the repository, in the architecture output directory, committable and not gitignored, so a review survives being committed, pushed and resumed without the original conversation. Review guidance tells the reviewer to switch the diff scope to the uncommitted view for the rendered before-and-after reading of each file.

## Acceptance criteria

- [ ] `request_review` starts in working-tree mode over every markdown file plus the report and returns immediately; a hidden or partial file list is impossible.
- [ ] Seeded comments appear once per assumption, anchored both where the assumption landed and at its entry in the report.
- [ ] A candidate whose `prose_basis` differs from the source architecture's is refused before a session starts.
- [ ] `collect` and `reply` refuse with the in-progress guidance while a review runs, and `reply` has no way to resolve a thread.
- [ ] `fresh` asks once, and a declined confirmation fails the call explaining the user declined.
- [ ] The stored review state sits in the architecture output directory and lets a later session resume the review.

## Blocked by

- `architecture-model-validator`
- `crit-integration-module`

## Implementation notes

`arch_review { action }` landed as planned, thin over `src/crit/index.ts` (`request_review`, `collect`, `reply`), registered in the `architecture` toolset with `src/pi.ts` unchanged; `archTools()` gained an optional `ArchToolsOptions { critDeps? }` so tests inject a fake crit bundle. `request_review` reviews the working-tree set (every markdown file in the description directory plus `report.md` beside it), returns at once, seeds one comment per assumption on its landing line and on its report entry, and posts the finished round through `sendMessage`; stored state is `<architecture_dir>/review-state.json`, which holds `status` of `in_progress` or `finished`.
A later ticket must honour the report contract the tool now enforces: `report.md` beside the description directory with a `## Assumptions` numbered list whose entries name the landing as `path.md:line` (a missing report, missing landing or out-of-range line refuses before a session starts).
Known debt flagged in the deviation report: crit's data directory sits at `<architecture_dir>/.crit` against the model writer's prune invariant (`readArchitecture` skips dot entries, `writeArchitecture`'s `listMarkdown` does not), `resume: false` is treated as `fresh`, the prose-basis guard is skipped silently when `ctx.git` is absent, and the committed source is copied to a temp directory.
