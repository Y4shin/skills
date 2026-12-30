---
type: ticket
subtype: feature
title: "Crit integration module: binary resolver, download consent, session lifecycle, comments"
status: stable
workflow_state: ready
blocked_by: []
size: l
---

## What to build

One reusable module of this codebase that carries every crit interaction, so a later feature can reuse it and the architecture review tool stays a thin layer over it.

The binary resolver: locate a crit binary, verify it is really crit (the machine has an unrelated `crit`, the CRIU image tool, which must be rejected), and check its version against the accepted range. When it is missing, too old or outside the range, resolve a canonical per-platform user directory, download the matching release asset, verify it against the published checksums, and store it there without adding anything to `PATH`. Every download is put to the user in a confirmation dialog first; on refusal the call fails with a message that the user rejected the download, that the run must abort and report it cannot continue without crit, and that the user can install crit or retry and approve.

Session lifecycle: start a session in the background over a given file set, or reconnect to a stored session, detect the round finish and the approved flag, and report approval, round number and unresolved count through the session's asynchronous message seam when the round finishes.

Comments: seed comments anchored on given lines, read the review state (unresolved by default, resolved on request), and post replies by comment id with no way to resolve a thread.

## Acceptance criteria

- [ ] A binary that is not crit is rejected, and a version outside the accepted range is refused.
- [ ] A download verifies against the checksums and lands in the per-platform user directory with nothing added to `PATH`.
- [ ] Declining the download confirmation fails the call with the settled abort message.
- [ ] Starting a session returns at once with the session id, URL and review file; the finish is reported asynchronously with the approved flag, round number and unresolved count, proven against a fake crit process.
- [ ] Reading and replying work against a stored session, and no code path resolves a thread.
- [ ] Reconnecting to a stored session works without the original conversation.

## Blocked by

None (can start immediately)
