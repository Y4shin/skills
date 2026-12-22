---
type: ticket
subtype: feature
title: Deprecation acknowledgement at open time
status: deprecated
workflow_state: done
blocked_by:
- wayfinder-slash-command
size: s
---

## What to build

`tw_open` asks a yes/no question when the phase being opened is `wayfinder`,
`implement-ticket` or `finalize-effort`: it names `/wayfinder` or `/effort-loop`
as the normal route and asks whether to continue on the skill route anyway. Yes
opens the phase and records the choice; no refuses the open and names the
command as the legal next call; when nobody can answer (print mode, no UI, a
sub-agent) the open proceeds and the record says it went through without an
answer. The question is asked once per session per skill, held in memory, and
each outcome is one workflow feedback row naming the skill. The skill text is
unchanged.

## Acceptance criteria

- [ ] The question is asked for the three skills and names the right command for each.
- [ ] Yes opens and records; no refuses and names the command as the legal next call.
- [ ] With no operator able to answer, the open proceeds and the outcome is recorded as unanswered.
- [ ] A reopened skill in the same session is not asked again; a fresh session asks.
- [ ] Each outcome writes one workflow feedback row naming the skill.

## Blocked by

- `wayfinder-slash-command`

## Implementation notes

Reviewed against the updated architecture after the first scope stop: all reported deviations are blessed and recorded, so no code change is needed on the next run; keep the implementation and tests, verify, and let the deviation step re-check against the updated architecture. Recorded: the question, route table, per-session answer memory and feedback row live in `src/tools/deprecation.ts` (exports `DEPRECATION_ROUTES`, `deprecationCommandFor`, `deprecationQuestion`, `deprecationFeedbackRow`, `deprecationAnswerFor`, `rememberDeprecationAnswer`, `answeredDeprecationSkills`, `resetDeprecationAnswers` and the types `DeprecationQuestion`, `DeprecationOutcome`, `DeprecationFeedbackRow`), while `src/tools/gates.ts` keeps `gateTools` as its only export and calls the question from `tw_open` through four private helpers; `src/pi.ts`'s session-start handler calls `resetDeprecationAnswers()` beside `resetSpendTotals()` and `resetStatusDiagnosticMemory()`; the feedback row uses kind `"friction"` with data `{ event: "deprecation-acknowledgement", skill, command, outcome }` (`continued`, `refused` or `unanswered`) through `sendWorkflowFeedback`, best effort, with the outcome remembered even when no `executeTool` seam exists and no row then, and one row per skill per session where the feedback route is reachable; the question runs after the gated restriction, `validateOpenArgs`, duplicate/conflict checks, tree precondition and branch gate, before toolset disclosure, so earlier refusals ask nothing and consume no answer; a remembered refusal refuses again without re-asking or a second row; a command-originated open is detected by the in-process context having no `hasUI`, no `confirm` and no `executeTool`, so it skips the question, writes no row and consumes no session answer; the question title is `Continue on the <skill> skill route?` and the declined open is a `GateRefusal` with `legal_next: [question.command]`. The `tests/opener-gate.test.ts` fixture adjustments are recorded in the harvest note.

Landed the open-time deprecation acknowledgement: `src/tools/deprecation.ts` holds the route table, question, per-session answer memory and feedback row, and `src/tools/gates.ts` asks it from `tw_open` after the branch gate and before toolset disclosure, keeping `gateTools` as its only export. The decision that mattered is the in-process detection: a context with no `hasUI`, no `confirm` and no `executeTool` is the `/wayfinder` command's route, so it skips the question, writes no row and consumes no session answer, while a print-mode context with `executeTool` records `unanswered`. Any fixture that opens wayfinder, implement-ticket or finalize-effort now needs `resetDeprecationAnswers()` in `beforeEach`, a title-aware `confirm` stub and feedback assertions filtered past the `deprecation-acknowledgement` row, which docs/testing.md records beside the opener-gate adjustments. Docs pages for the affected skills stay with the documentation sync ticket.
