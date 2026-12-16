---
type: ticket
subtype: feature
title: Report an unknown status detail once per session
status: deprecated
workflow_state: done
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

## Implementation notes

Dedupe lives in `src/live-line.ts`, not `src/core/repo-gate.ts`; `readStatusSettings` and `StatusSettings` are unchanged. `reportDiagnostics` replaces the notify loop in `refreshLiveLine`, comparing a per-setting signature split out of the diagnostic string at the phrase ` has an unknown value ` that `pickSetting` writes, so key, value and scope are all compared from the one message.

Memory is a module-level `Map`, cleared by the newly exported `resetStatusDiagnosticMemory()` from the existing `session_start` handler in `src/pi.ts`, before `liveLine.schedule`, and never persisted. Because the comparison reads the message text, a change to that template in `repo-gate.ts` degrades the dedupe to whole-message comparison (more notifications, never silence) rather than breaking it.

Every status diagnostic is deduped, including the malformed-file and non-object-block ones, not only the unknown value. A setting that goes valid and then invalid again with the same value stays silent for the rest of the session, which is the ticket's "keep it simple" choice. Six tests in `tests/live-line.test.ts` (`the unknown-value diagnostic`) cover the repeat, the changed value, the valid value, nothing written to disk, the scope change across project and global settings, and the session-start reset driven through the real `session_start` handler twice.
