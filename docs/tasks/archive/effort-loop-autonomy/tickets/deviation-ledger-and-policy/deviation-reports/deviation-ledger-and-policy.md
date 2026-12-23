---
type: deviation report
title: Deviation report for deviation-ledger-and-policy
status: stable
---

## Deviation report: deviation-ledger-and-policy

### API surface changes
- **Planned:** `src/loop/journal.ts` gains `"deviation"` in `JOURNAL_KINDS`
  and `DeviationRow` joins `JournalRow`; `src/loop/deviations.ts` exports
  `DeviationCategory`, `DeviationDisposition`, `DeviationAction`,
  `DeviationJudgment`, `deviationAction`, `DeviationRecordInput`,
  `appendDeviationRow`, `deviationRows`, `deviationBrief`, and
  `deviationSummaryLines`; `VERIFY_FIELDS_SCHEMA` gains the optional
  feasibility fields and `DEVIATION_FIELDS_SCHEMA` gains required feasibility
  fields plus `categories`; `ChainOutcomeKind` drops `"scope-stop"`;
  `ChainResult.deviation` widens to the judgment fields plus optional
  `disposition`; `DEVIATION_SECTIONS` gains `spec`.
- **Actual:** Built exactly that, with one extra export:
  `DEVIATION_CATEGORIES` (the four names as a `readonly` tuple) from
  `src/loop/deviations.ts`, which feeds the `categories` enum in
  `DEVIATION_FIELDS_SCHEMA` so the category vocabulary is not written twice.
  `DeviationRow.categories` types against `DeviationCategory` through a
  type-only import from `deviations.ts`, so `journal.ts` and `deviations.ts`
  carry no runtime cycle. `JOURNAL_KINDS` now has four entries; `"repair"`
  waits for ticket 7. No planned export was renamed, removed, or re-shaped.
- **Impact:** None on dependent tickets. Ticket 4 reads `deviationRows`,
  `deviationBrief`, and `deviationSummaryLines`; ticket 5 calls
  `deviationRows` for the level gate; tickets 7 and 8 write through
  `appendDeviationRow` and read `DeviationRow`; ticket 7 adds `"repair"` and
  `RepairRow` beside the deviation entries without touching them.

### Specification deviations
- **Planned:** A deviation row names the ticket's committed report path, "or
  null for a repair-originated deviation".
- **Actual:** The chain passes `docs/tasks/<effort>/tickets/<ticket>/deviation-reports/<ticket>.md`
  on both paths, including the verifier-refusal path, where the deviation step
  has not run in that attempt and the climb may mean it never runs, so the row
  can name a report file that does not exist. The deviation reporter's own rows
  always name a report it just wrote.
- **Impact:** Cosmetic for ledger readers: `deviationBrief` and
  `deviationSummaryLines` render the path as given, and a later ticket reading
  the ledger could look for a file that is absent. The fix is one argument on
  the verify path (pass `null`); nothing in tickets 4, 5, 7, or 8 depends on
  the value being non-null.

- **Planned:** The reviewing agent returns the structured judgment; the ledger
  row carries the deviation categories.
- **Actual:** The verifier's schema the architecture specifies carries no
  `categories` field, so the chain records a verifier-originated deviation row
  with the fixed category list `["spec"]` and the verifier's findings as the
  divergences. The architecture does not name a category for that path.
- **Impact:** None. Deviation-reporter rows carry the reporter's own
  categories, and the `deviation` row is still complete and well-formed.

- **Planned:** A deviation send-back "appends the guidance to the
  implementation worker's context, clears the current implementation result,
  and re-enters the implementation, gate, and verification sequence".
- **Actual:** The guidance is appended to the attempt's `tddContext` and also
  to a chain-scoped `sendBackContext`, so it survives a rung climb and reaches
  the implementation worker on later attempts, the same way a recorded
  uncertainty resolution does. A send-back consumes one unit through
  `allowance.take("deviation-send-back")` after the remaining wall-clock budget
  is checked, and an unavailable allowance or spent budget climbs with the
  deviation and justification as the failure detail.
- **Impact:** None. The guidance persists slightly further than the letter of
  the seam; no later ticket's contract changes.

- **Planned:** A stated refusal stays a feedback trigger, blocked or cancelled
  verifiers stay refused stops, and the missing-verdict retry stays.
- **Actual:** All three are unchanged; a refusal that carries
  `spirit_divergence: true` goes through the deviation policy before the
  ordinary feedback rule, so an infeasible or unjustified one climbs at the
  verify step with the deviation and justification rather than with the plain
  refusal detail.
- **Impact:** None. `verification refused: <findings> (<why>)` and its
  `; verifier findings: <findings>` suffix still apply to the ordinary refusal
  path.

### Abstraction usage
- Used/was specified: yes. The ledger is a journal row kind written through
  the existing `appendJournalRow` and read through `readJournal`; no second
  artifact store, and `appendDeviationRow` swallows a write failure like the
  rung writers. Spend totals still count only dispatch rows and
  `unfinishedTicket` / `startingRung` still read only rung rows. The policy
  runs inside `runAttempt` against the one per-rung `RecoveryAllowance`; no
  timer or second retry counter was added. The specification heading was added
  to `DEVIATION_SECTIONS`, so the end-of-effort parser (`deviationLines`) and
  the shared procedure template in `src/agents/procedures/deviation-procedure.md`
  (rendered into both deviation-reporter agents through
  `DEVIATION_PROCEDURE_TOKENS`) cannot drift. The deviation step runs for both
  ticket subtypes by dropping the `subtype === "feature"` guard, not by adding
  a second branch. The report's `scope-stop` case was deleted, not replaced.

### Out-of-scope changes
- Nothing outside the ticket. The prose rewritten is the scope-stop prose the
  ticket named: the `README.md` loop stop list, the `docs/workflow-settings.md`
  ladder bullets, the `docs/testing.md` escalation-ladder and recovery
  caveats, and the ladder paragraph in
  `skills/engineering/implement-ticket/SKILL.md`, plus the tests that pinned
  the old wording (`tests/deprecation-docs.test.ts`,
  `tests/wayfinder-command-docs-sync.test.ts`), the journal resume test that
  listed `scope-stop` among the non-advancing outcomes, and the old
  chain-scope-stop report test, which now covers only the coherence stop.
- The coherence refactorer's own `scope-stop` verdict in
  `src/loop/effort-pass.ts`, `agents/loop-coherence-refactorer.md`, and the
  coherence schema in `src/loop/steps.ts` is a different surface and was
  deliberately left alone.
- `src/core/shape.ts` now names the deviation ledger's brief and summary lines
  among `oneLine`'s consumers, and `tests/skills.test.ts` pins the new consumer
  beside the existing ones, per the shape-docstring-truth test.
- `agents/deviation-reporter.md` (the non-loop reporter) picked up the shared
  procedure's category step and specification heading because both reporters
  render the same shared block; its toolbelt still has no `structured_output`,
  so the feasibility judgment fields were not added there.
- `docs/engineering/implement-ticket.md` was not re-synced: its ladder FAQ
  never described the scope stop or the recovery allowance, so it carries no
  stale claim.
- `docs/tasks/state.yaml` carries an uncommitted working-tree change setting
  `task: deviation-ledger-and-policy`. That is the loop's own run state, not
  part of the ticket's diff.

### Divergences from the architecture
- None beyond the three specification notes above. Every named export, row
  field, schema field, chain outcome removal, and agent pointer in this
  ticket's contract is present with the stated name and shape.

### Ticket doc update needed?
yes. Append to `## Implementation notes` that `src/loop/journal.ts` carries
the `deviation` row kind and `DeviationRow`, that `src/loop/deviations.ts`
carries the ledger reader, writer, brief, summary renderer, the
`DeviationJudgment` type, `DEVIATION_CATEGORIES`, and `deviationAction`, that
`runAttempt` runs the deviation step for both subtypes and writes one row per
judgment (`recorded`, `sent-back`, `escalated`) before acting, that a feasible
justified spirit contradiction consumes the rung's recovery allowance as a
send-back whose guidance persists in the implementation worker's context
across cycles and rungs, that an infeasible or unjustified one climbs with the
divergence and justification as failure detail, that a verifier refusal
carrying `spirit_divergence: true` goes through the same policy, that a
verifier-originated row records `categories: ["spec"]` and the ticket's report
path even when the deviation step has not written the report, that the hard
scope stop and the `scope-stop` chain outcome are gone while the coherence
refactorer's own scope-stop verdict is untouched, and that `npm run typecheck`,
`npm run typecheck:tests`, `npm run format:check`, `npm run agents:sync`, and
the full suite (72 files, 2573 tests) pass.

### User attention needed?
no. No scope change and no API surface difference: the exports, row fields,
schema fields, and chain result match the architecture, and the one extra
export (`DEVIATION_CATEGORIES`) is the single category vocabulary the schema
enum consumes. The recorded notes are a report path that can name an
unwritten report on the verifier path and a chain-supplied category default,
neither of which changes a later ticket's contract.
