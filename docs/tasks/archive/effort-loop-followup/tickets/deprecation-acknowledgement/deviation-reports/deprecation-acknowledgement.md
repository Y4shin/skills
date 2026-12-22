---
type: deviation report
title: Deviation report for deprecation-acknowledgement
status: stable
---

## Deviation report: deprecation-acknowledgement

### API surface changes

- **Planned (architecture, per-ticket contract 15, deprecation acknowledgement):**
  `src/tools/deprecation.ts` exports `DEPRECATION_ROUTES` (`wayfinder` to
  `/wayfinder`, `implement-ticket` and `finalize-effort` to `/effort-loop`),
  `deprecationCommandFor(skill)`, `deprecationQuestion(skill)` (returning
  `DeprecationQuestion` `{ skill, command, title, message }` or null),
  `DeprecationOutcome` (`"continued" | "refused" | "unanswered"`),
  `DeprecationFeedbackRow`, `deprecationFeedbackRow(skill, outcome)`, and the
  in-memory answer store `deprecationAnswerFor`, `rememberDeprecationAnswer`,
  `answeredDeprecationSkills` and `resetDeprecationAnswers`. The question title
  is `Continue on the <skill> skill route?`. `src/tools/gates.ts` keeps
  `gateTools` as its only export and adds four private helpers; the question
  runs after the gated-restriction check, `validateOpenArgs`, the duplicate and
  conflict checks, the tree precondition and the branch gate, before toolset
  disclosure. The row is kind `"friction"` with data
  `{ event: "deprecation-acknowledgement", skill, command, outcome }` through
  `sendWorkflowFeedback`, best effort. `src/pi.ts`'s session-start handler calls
  `resetDeprecationAnswers()`.
  - **Actual:** exactly that. The module exports the ten named symbols and no
    others. `deprecationQuestion` returns null for a skill outside the route
    table and otherwise renders the title `Continue on the <skill> skill route?`
    and a message naming the skill as deprecated, the command as the normal
    route, and asking whether to continue on the skill route anyway.
    `deprecationGate`, `recordDeprecationOutcome` and `deprecationRefusal` are
    the three module-private helpers in `src/tools/gates.ts`, and the fourth
    piece is the `deprecationGate(entry, ctx)` call in the `tw_open` handler,
    placed between the `branchGate` refusal block and the toolset disclosure
    (`const next = [...new Set([...active, ...entry.toolset, ...])]`), so the
    gated restriction, `validateOpenArgs`, the duplicate and conflict checks,
    `phaseGate` and `branchGate` all return before the question is asked and
    consume no session answer. The declined open returns a `GateRefusal` with
    `legalNext: [question.command]`, surfaced as `legal_next` in the tool
    result alongside `opened: false` and `reason`. `recordDeprecationOutcome`
    is a no-op without an `executeTool` seam and wraps `sendWorkflowFeedback`
    in a `try/catch` so a failing telemetry store never blocks the open; the
    outcome is remembered before the row is attempted.
  - **Impact:** none on dependent tickets. Ticket 14's `/wayfinder` command
    calls `gateTools(false).tw_open` in process with a `ToolContext` carrying
    only `directory`, `getActiveTools`, `setActiveTools` and `git`, so the
    command-originated open is detected by the absence of all three session
    seams (`hasUI` not true, no `confirm`, no `executeTool`) and skips the
    question, the row and the answer store, exactly as contract 15 specifies.
    Ticket 16's docs sync can describe the question from the module's wording
    without reading further.

### Abstraction usage

- Used/was specified: **yes**. The question rides the existing
  `ctx.confirm` behind `ctx.hasUI === true` (the one interactive confirm the
  opener already uses for `tw_request_tool`), the row rides the existing
  `sendWorkflowFeedback` helper in `src/tools/support.ts` with the sibling
  `submit_feedback` tool inspected rather than assumed, the refusal reuses the
  module's own `GateRefusal` / `refusedOuttext` / `outcome` shape, and the
  session reset joins the existing `resetStatusDiagnosticMemory()` and
  `resetSpendTotals()` pair in `src/pi.ts`. No new settings reader, no
  telemetry client, no second refusal path, and `gateTools` stays the gates
  module's only export.

### Out-of-scope changes

- None in the committed diff from `effort/effort-loop-followup`:
  `src/tools/deprecation.ts` (new), `src/tools/gates.ts` (import, three private
  helpers, one call site, and the `tw_open` description sentence),
  `src/pi.ts` (one import, one `resetDeprecationAnswers()` call),
  `tests/deprecation-acknowledgement.test.ts` (new, 28 tests covering the five
  criteria) and `tests/opener-gate.test.ts` (the recorded fixture adjustments:
  a `beforeEach` reset, the deprecation-aware `confirm` stub, and filtering the
  acknowledgement row out of the request-feedback assertions). Nothing was
  removed or renamed; no skill prose, docs page, agent preset or CHANGELOG entry
  is touched, and the ticket asks for none (docs sync is ticket 16).
- The working tree still carries the loop's unstaged `docs/tasks/state.yaml`
  and the pre-existing untracked `prototypes/` directory (dated before this
  branch's first commit); this ticket committed neither. This report file is
  also left uncommitted.

### Ticket doc update needed?

no. The existing `## Implementation notes` already records the module's
exports, the placement of the question in the open sequence, the feedback row's
kind and data, the command-originated detection and the `opener-gate.test.ts`
fixture adjustments, and the build matches it line for line. One nuance is not
written down and does not need to be: `deprecationFeedbackRow` accepts any skill
name and yields `command: ""` for a skill with no route, but no path reaches it
except a route the table names.

### User attention needed?

no. Scope and the exported API surface are unchanged from the architecture. The
five acceptance criteria are each pinned by tests in
`tests/deprecation-acknowledgement.test.ts`: the question for all three skills
with the right command named (and no question for a skill with no successor),
yes opening and recording `continued` and no refusing with the command as
`legal_next` and recording `refused`, print mode / a `hasUI`-less context / a
`confirm` returning nothing each opening and recording `unanswered`, one
question and one row per skill per session with a reopen silent and a reset
asking again (and a command-route open consuming no answer), and exactly one
`source: "workflow"` row naming the skill for each of the three outcomes.
Verified on this checkout: `tests/deprecation-acknowledgement.test.ts` and
`tests/opener-gate.test.ts` pass (82/82), and `npm run typecheck` and
`npm run typecheck:tests` are clean.
