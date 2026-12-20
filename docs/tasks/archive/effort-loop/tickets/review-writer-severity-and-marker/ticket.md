---
type: ticket
subtype: feature
title: "Review writer: per-finding severity and the accepted-for-archival marker"
status: deprecated
workflow_state: done
blocked_by: []
size: s
---

## What to build

The review writer gains the two fields the loop reads and writes, without
breaking its current callers.

- Every finding passed to the review writer may carry a severity: `major`,
  `minor`, or `nitpick`. Any other value is refused with a named error. An
  absent severity stays legal, so the deprecated finalize path and existing
  reviews keep working.
- The severity is rendered in the dispositions section beside its finding, so a
  reader of the artifact sees which finding is which.
- The finalize pass accepts the accepted-for-archival flag and writes it as a
  frontmatter field on the review artifact. It is refused on the advisory
  end-of-effort pass, which never carries the marker.
- The `dispositioned` flag and the archive gate keep their current meaning.

The architecture document holds the writer's parameter names and the field
name.

## Acceptance criteria

- [ ] A finding with each of the three valid severities writes and reads back, and the dispositions section shows the severity.
- [ ] A finding with an unknown severity is refused with a named error and the artifact is unchanged.
- [ ] A finding without a severity still writes, as the deprecated finalize path expects.
- [ ] The accepted-for-archival flag writes to the frontmatter on the finalize pass and is refused on the advisory pass.
- [ ] `dispositioned` and the archive gate behave as before; the writer's existing tests still pass.

## Blocked by

- None (can start immediately)

## Implementation notes

Landed the review writer's two new fields in `src/tools/effort.ts` with six new tests in `tests/plugin.test.ts`; `dispositioned` and the archive gate are unchanged.

Contracts later tickets must honour:

- Findings accept an optional `severity: "major" | "minor" | "nitpick"` (`REVIEW_SEVERITIES` beside `REVIEW_DISPOSITIONS`), validated in `parseReviewFindings` before target checks and before any write. Absent severity stays legal and renders byte-identically to before.
- An unknown severity is refused with `invalid severity '<value>' for '<finding>': use major, minor, nitpick, or omit it`, and the artifact is left untouched.
- Severity renders as a trailing suffix on the disposition line: ``- <finding>: ticket `<slug>` (severity: major)``, `- <finding>: informational (accepted) (severity: nitpick)`, `- <finding>: not yet triaged (severity: minor)`. The loop-state budget parser's ``ticket `<slug>` `` substring match is preserved because the suffix follows the target.
- The `end-of-effort` advisory pass shares `reviewDispositionLine`, so it renders severities the same way.
- `tw_write_review` accepts `accepted_for_archival: boolean` on the finalize pass only and writes it to the review frontmatter as `accepted_for_archival`. Supplying it, even `false`, on the `end-of-effort` pass is refused with `the accepted_for_archival marker belongs to the finalize review, not the advisory pass`.
- The marker persists across a later finalize rewrite that omits the argument; an explicit `false` clears it. `loopStateOf` reads it with `=== true`.
- Ticket 7 supplies `severity` for every finding and writes the marker with `accepted_for_archival: true` on a triage finalize write; the marker does not bypass `dispositioned` or the undispositioned archive refusal (pinned by test).
- Minor text change: the non-list `findings` refusal now names severity too (`findings must be a list of { finding, severity, disposition, target } entries`).
