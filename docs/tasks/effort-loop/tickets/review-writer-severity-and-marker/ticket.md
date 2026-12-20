---
type: ticket
subtype: feature
title: "Review writer: per-finding severity and the accepted-for-archival marker"
status: stable
workflow_state: ready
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
