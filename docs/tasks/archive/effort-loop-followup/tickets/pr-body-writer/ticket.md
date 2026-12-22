---
type: ticket
subtype: feature
title: Pull request body writer agent
status: deprecated
workflow_state: done
blocked_by:
- settings-map-and-delegation-passthrough
- prompt-layers
- provider-aware-landing
size: m
---

## What to build

A new loop agent `loop-pr-writer` the landing tool dispatches with the `pr`
skill attached through the request's `skill` field, given the effort branch's
diff against the trunk and the changeset entries the close wrote. It returns a
title and a body. The landing writes them to `pr-body.md` under the archived
effort's `.work/` directory and passes them to `gh pr create`; a rerun reuses
the written file. When the dispatch fails, the landing falls back to a short
body composed in code from the effort title and the landed ticket list.

## Acceptance criteria

- [ ] The agent preset exists, carries its output schema (title and body), and is dispatched with the `pr` skill attached.
- [ ] Its request carries the effort branch's diff against the trunk and the changeset entries.
- [ ] The landing writes `pr-body.md` under the archived effort's `.work/` and passes the title and the file to `gh pr create`.
- [ ] A rerun reuses the written body file.
- [ ] A failed dispatch falls back to a short body made from the effort title and the landed ticket list.

## Blocked by

- `settings-map-and-delegation-passthrough`
- `prompt-layers`
- `provider-aware-landing`

## Implementation notes

Reviewed against the architecture after this ticket's first scope stop. Settled: `tw_land_effort` keeps `{ effort }` alone (the handler derives the path, dispatches the writer, writes the body file and passes `LandEffortInput.bodyFile`; no body-file parameter is added); `ToolContext.events` is the optional events seam wired from `pi.events`; the writer dispatch runs over it only when the landing will open a pull request; `pr-diff.patch` under `.work/` carries the branch diff the `diff:` pointer names; `effortBaseDir` is the archived effort directory when it exists, else the live `docs/tasks/<effort>`; the writer dispatch defaults to `PR_WRITER_TIMEOUT_MS` (15 minutes) through `timeoutMs`; the prompt-layer role label `pull request writer` is the thirteenth display label and the loop dispatches thirteen agents. Contracts 11 and 12, the module layout and the seams record all of this.

One fix on the next chain run: `pr-body.md` must carry the body alone, with the title in `pr-title.txt` beside it (same `.work/` directory), so `gh pr create --body-file pr-body.md` does not post the title heading as the first line of the pull-request body. Export `PR_TITLE_FILE_NAME = "pr-title.txt"`; write `pr-body.md` as the trimmed body (no leading H1) plus a trailing newline, and `pr-title.txt` as the one-line title; `preparePullRequestBody` reads both files on the reuse path (a missing or empty title file falls back to `fallbackTitle`, and the body still comes from `pr-body.md`) and writes both on the dispatch path; update `renderPullRequestBody`/`pullRequestTitleOf` and the body-file layout comments and `tests/pr-body-writer.test.ts` to assert the posted body file starts with the body, a rerun reuses both files with no dispatch, and the missing-title-file fallback.

Layout fix addendum (settled helper surface): replace the heading-based helpers with `renderPullRequestBody(body: string): string` (trimmed body plus a trailing newline) and `renderPullRequestTitle(title: string): string` (the one-line title plus a trailing newline); remove `pullRequestTitleOf`. `preparePullRequestBody` writes both files on the dispatch path and reads both on the reuse path, where a missing or empty `pr-title.txt` falls back to `fallbackTitle` and the body still comes from `pr-body.md`. Tests assert the posted body file starts with the body, a rerun reuses both files with no dispatch, and the missing-title fallback.

Landed the `loop-pr-writer` preset (title-and-body schema, `pr` skill attached via `StepRequest.skill`) plus `prWriterRequest` and `preparePullRequestBody` in `src/loop/provider.ts`, and `tw_land_effort` now keeps `{ effort }` alone: it derives the path, dispatches the writer over `ToolContext.events` only when the landing will open a pull request, writes the files and passes `LandEffortInput.bodyFile`. The body lives under the effort's `.work/` as `pr-body.md` (body alone), `pr-title.txt` (title) and `pr-diff.patch` (the diff the request's `diff:` pointer names); `gh pr create` gets `--title` and `--body-file`, and `bodyFile` wins over inline `body`. A rerun keys on `pr-body.md` existing and reuses both files with no dispatch (a missing or empty title file falls back to `fallbackTitle`), and a failed dispatch or absent bus falls back to ticket 11's `shortPullRequestBody`. Keep the title-then-body write order so the body file stays the sign both were written.
