---
type: ticket
subtype: feature
title: "Crit integration module: binary resolver, download consent, session lifecycle, comments"
status: stable
workflow_state: done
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

## Implementation notes

The crit integration landed as src/crit/deps.ts, resolver.ts, session.ts, comments.ts and index.ts, with every host access through the injected CritDeps bundle and nodeCritDeps(CritHostSeams) as the production bundle; three vitest suites drive it against an in-memory fake crit (tests/lib/crit-fakes.ts) and touch no real binary, network, home directory or PATH. The accepted range is >=0.25.1 <1.0.0 with downloads pinned to the release floor 0.25.1, checksum-verified into pi-task-workflow/crit under the per-platform user cache, never added to PATH, and a declined confirmation fails with the settled abort message verbatim. Build against the shapes as landed: startOrResumeSession(request, deps) takes a request object and returns a CritSession carrying the background process, the comment functions take a trailing deps, and watchRound resolves in the foreground so the caller starts it without awaiting and the finish message is sent only in a live session. Comment ids are parsed from crit comment stdout and --all is passed for resolved comments; both were measured against the fake only and need re-checking against a real 0.25.1 binary when arch_review lands. Harvested the fake-CLI/blocking-daemon seaming pattern into docs/testing.md and the crit install and consent answer into docs/engineering/architecture.md.
