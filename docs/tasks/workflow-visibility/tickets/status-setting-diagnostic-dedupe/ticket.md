---
type: ticket
subtype: feature
title: Report an unknown status detail once per session
status: stable
workflow_state: ready
blocked_by: []
size: s
---

An unknown `taskWorkflow.status.live` produces one diagnostic per refresh. The live line refreshes on every `tw_*` completion and on session start, so a wrong value in `.pi/settings.json` emits an info notification repeatedly for the whole session, and the operator cannot dismiss it.

## What to build

Report the unknown-value diagnostic once per session, and again only when the reported situation changes.

- Track what was last reported (the key, the offending value, and the settings scope it came from) in memory in the live-line module or the settings read, not on disk.
- Notify when the value first resolves to the fallback, and stay silent on later refreshes with the same offending value and scope.
- Notify again if the offending value or its scope changes, and once more if the setting becomes valid and then invalid again? No: keep it simple and notify again only when the offending value changes.
- Session start resets the memory, so each new session reports once.

## Acceptance criteria

- [ ] Two refreshes in one session with the same unknown value produce one diagnostic.
- [ ] A changed unknown value produces a second diagnostic.
- [ ] A valid value produces none.
- [ ] Nothing is written to disk.
- [ ] Tests cover the repeat, the change, and the valid case.

## Context

- `src/core/repo-gate.ts` holds `readStatusSettings`, `statusBlockOf`, and the diagnostic push.
- `src/live-line.ts` holds the refresh path that calls it.
- `src/pi.ts` holds the session-start wiring.
- `tests/live-line.test.ts` holds the settings and diagnostic tests.
