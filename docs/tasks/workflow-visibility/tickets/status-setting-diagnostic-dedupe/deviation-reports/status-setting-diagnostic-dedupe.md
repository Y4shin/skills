---
type: deviation report
title: Deviation report for status-setting-diagnostic-dedupe
status: stable
---

## Deviation report: status-setting-diagnostic-dedupe

### API surface changes

- **Planned:** the architecture's `status-setting-diagnostic-dedupe` block
  (architecture.md:588-595) allows the dedupe in `src/core/repo-gate.ts` **or**
  `src/live-line.ts`, sits it "between the read and the `notify` call, or in the
  read through injected state", and pins one hard constraint:
  `readStatusSettings` keeps its return shape, and `StatusSettings` gains no
  field. The ticket's Context also names the diagnostic push in
  `src/core/repo-gate.ts` as a candidate site.
- **Actual:** `src/core/repo-gate.ts` is untouched (`git diff` is empty for it);
  `StatusSettings` still returns `{ live, diagnostics }`. The dedupe lives in
  `src/live-line.ts` as `reportDiagnostics(diagnostics, ui)`, replacing the
  unconditional notify loop inside `refreshLiveLine`. It adds one **new
  exported function**, `resetStatusDiagnosticMemory()`, which is not in the
  architecture's enumeration of live-line's exports (architecture.md:399-404),
  plus module-private `UNKNOWN_VALUE_MARKER`, `reportedDiagnostics` and
  `diagnosticSignature`. `src/pi.ts` calls the reset from its existing
  `session_start` handler, before `liveLine.schedule(ctx)`, so the first read
  of a session is not itself suppressed.
- **Impact:** none on dependent tickets, and one latent contract for any later
  ticket that touches diagnostic wording. The dedupe identifies "the same
  offending value in the same scope" by splitting the diagnostic string at the
  literal phrase ` has an unknown value ` that `pickSetting` writes
  (repo-gate.ts:480-482). That string is now load-bearing: a change to the
  message template in `src/core/repo-gate.ts` silently degrades the dedupe from
  per-value comparison to whole-message comparison. The degradation is safe in
  direction (a changed or reformatted message reports again, never goes
  silent), so it produces extra notifications, not lost ones, and no test
  fails. `shared-status-helpers` is unaffected: it moves whitespace-collapse
  helpers and `ArtifactRef`, neither of which this diff touches.

### Abstraction usage

- Used/was specified: yes, in the sense the ticket allowed but not the one it
  named first. The ticket's Context listed `readStatusSettings`, `statusBlockOf`
  and the diagnostic push in `src/core/repo-gate.ts`, plus the refresh path in
  `src/live-line.ts`; the implementation used the refresh path only, and the
  existing `LiveStatusSurface.notify?` seam, unchanged. The public seams the
  architecture does require are honoured: `readStatusSettings`' return shape,
  the coalesced refresh, the line composition, and the single `session_start`
  handler all stay as they were, and the new reset is called from the existing
  handler rather than a second one.

### Out-of-scope changes

- The dedupe is **wider than the ticket named**. The ticket says "the
  unknown-value diagnostic"; `reportDiagnostics` dedupes every diagnostic
  `readStatusSettings` produces, which also includes
  `failed to read settings <path>: <error>` (bad JSON, unreadable file) and
  `taskWorkflow.status is not an object in <scope> settings, using defaults`
  (repo-gate.ts:552, 502). Those are now reported once per session for an
  identical message too, where before they repeated on every refresh. The
  messages carry the path and the JSON error text, so a genuinely different
  failure still speaks. No test pins this broader behaviour.
- Memory is keyed by setting name alone, not by repository root. Within one
  session the root is `ctx.cwd` and stable, so this is invisible in production;
  a process that primed the map against one root and then refreshed another
  with the same offending value would stay silent for the second. The ticket
  itself specifies exactly three tracked facts (key, value, scope), so this is
  as specified, not a drift.
- No `CHANGELOG.md` or changeset entry, no `workflow_state` flip, and no
  `## Implementation notes` in the ticket doc. Same deferral as the
  `child-goal-bound` precedent.
- `docs/tasks/state.yaml` shows `task: status-setting-diagnostic-dedupe` as an
  uncommitted change. It is phase tracking written by the workflow harness, not
  part of this ticket, and it is not staged.
- The effort's architecture document now contradicts the built behaviour in
  **three** places, all left to the coherence pass:
  `### 4. live-line-derived-segment` ends "An unknown detail level notifies
  once per refresh, not once per session" (architecture.md:434-435) and its
  export list omits `resetStatusDiagnosticMemory` (architecture.md:399-404);
  `## Risks` says "An unknown `taskWorkflow.status.live` notifies on every
  refresh, not once per session" (architecture.md:554-555). All three are false
  as of this ticket. The ticket's own contract block is accurate.

### Ticket doc update needed?

Yes. Append to `## Implementation notes`:

> Dedupe lives in `src/live-line.ts`, not `src/core/repo-gate.ts`;
> `readStatusSettings` and `StatusSettings` are unchanged. `reportDiagnostics`
> replaces the notify loop in `refreshLiveLine`, comparing a per-setting
> signature split out of the diagnostic string at the phrase
> ` has an unknown value ` that `pickSetting` writes, so key, value and scope
> are all compared from the one message. Memory is a module-level `Map`,
> cleared by the newly exported `resetStatusDiagnosticMemory()` from the
> existing `session_start` handler in `src/pi.ts`, before `liveLine.schedule`,
> and never persisted. Because the comparison reads the message text, a change
> to that template in `repo-gate.ts` degrades the dedupe to whole-message
> comparison (more notifications, never silence) rather than breaking it. Every
> status diagnostic is deduped, including the malformed-file and
> non-object-block ones, not only the unknown value. A setting that goes valid
> and then invalid again with the *same* value stays silent for the rest of the
> session, which is the ticket's "keep it simple" choice. Six tests in
> `tests/live-line.test.ts` (`the unknown-value diagnostic`) cover the repeat,
> the changed value, the valid value, nothing written to disk, the scope change
> across project and global settings, and the session-start reset driven
> through the real `session_start` handler twice.

### User attention needed?

No scope changed and no user-visible string changed; the acceptance criteria
are all met and the full suite is green (1773 tests, 36 files) with both
typechecks clean. The one thing worth a decision is the three stale sentences
in the architecture document listed above: they still tell a reader the
diagnostic repeats every refresh. They are documentation, not behaviour, and
belong to the effort's coherence pass.
