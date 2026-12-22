---
type: ticket
subtype: bug
title: Move the dispatch-seam doc comment onto dispatchStep and document recordDispatchRow
status: stable
workflow_state: ready
blocked_by: []
size: s
review_created: true
---

In src/loop/delegation.ts the doc comment describing the loop's central dispatch wrapper (build the node id, resolve the role's model, delegate the composed request, check the answer's envelope, never throws) sits directly above the private `recordDispatchRow` function, while the exported `dispatchStep` has no comment of its own. Every other export in the effort's new loop modules carries its own doc comment.

Move that comment onto `export async function dispatchStep`, keeping its wording accurate for the wrapper itself. Give `recordDispatchRow` its own short doc comment saying what it does: compose one journal row for a finished dispatch and append it, swallowing any write failure because the journal is a local record that never breaks the dispatch it records.

Documentation only: no behaviour change, and no new test beyond the existing suite and `tsc --noEmit` staying clean.
