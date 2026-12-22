---
type: deviation report
title: Deviation report for bounded-repairer-and-repair-journal
status: stable
---

## Deviation report: bounded-repairer-and-repair-journal

### API surface changes
- **Planned:** `src/loop/repair.ts` exports `RepairTrigger` (`gate`,
  `refresh`, `landing`, `mechanical`, `ci`), `RepairOutcome` (`repaired`,
  `unrepairable`, `contract-change`), `RepairResult`, `RepairRowInput`,
  `RepairRecordInput`, `repairRow`, `appendRepairRow`, `repairRows`, and
  `repairSummaryLines` (one line,
  `repairs: <n> (repaired: <n>, unrepairable: <n>, contract-change: <n>)`).
  `src/loop/journal.ts` gains `"repair"` in `JOURNAL_KINDS` and `RepairRow`
  in `JournalRow`. `LoopGit` gains `changedPaths(): Promise<string[]>`.
  `src/loop/steps.ts` gains `REPAIR_FIELDS_SCHEMA` and `repairRequest` with
  the pointer allowlist `branch`, `effort_branch`, `gate`, `context`,
  `ticket_doc`, `last_failure`, `conflict_paths` and the role label
  `repairer`. `src/loop/chain.ts` gains `"repair"` in `ChainStepName` and
  `repair?` in `ChainRefs`. `LOOP_AGENTS` gains `loop-repairer` as the
  sixteenth role, and `agents/loop-repairer.md` is generated from
  `REPAIR_FIELDS_SCHEMA`.
- **Actual:** Built exactly that list, with no other export added, removed, or
  renamed. `RepairResult` is the exported result shape and the chain mirrors
  it privately as `RepairFields`, as the architecture allows.
  `repairRow` writes kind, timestamp, effort, ticket, rung, trigger, outcome,
  changed paths, reason, and the optional `detail` and `deviation` fields
  (omitted when blank); `appendRepairRow` writes through the one journal
  appender with failure swallowing. `changedPaths()` reads
  `git diff --name-only HEAD` plus
  `git ls-files --others --exclude-standard`, deduplicates and sorts.
  `repairRequest` composes `loop-repairer` with the phase-and-role layer
  `{ phase: "implement-ticket", role: "repairer" }`, and the allowlist is the
  one set the architecture names, so `architecture` and `deviations` do not
  reach the repairer even though `basePointers` carries them.
- **Impact:** None on dependent tickets. Ticket 8 reuses `appendRepairRow`,
  `repairSummaryLines`, `repairGateway`'s `{ conflictPaths }` option, and the
  gateway's `{ kind: "repaired", changed }` return, all of which exist here
  with no caller yet. `JOURNAL_KINDS` carries all five row kinds, and the
  repair row's shape is the architecture's.

### Specification deviations
- **Planned:** The repair gateway consumes one unit of the shared per-rung
  `RecoveryAllowance` after the remaining wall-clock budget check, uses the
  remaining budget as the dispatch timeout, validates reported `changed_paths`
  against the working tree (`docs/tasks/` rejected, the loop's dirty
  `docs/tasks/state.yaml` filtered out, unchanged paths rejected, a working
  tree read failure climbing rather than committing blind), commits accepted
  paths as `fix(repair): repair the <trigger> failure for <ticket>`, re-runs
  the gate and verification, writes one repair row per dispatch, records a
  `contract-change` result as a `spec` deviation with a null report path and
  both boundary flags false without applying it, and appends the
  verifier-findings suffix to every climb it raises. A failing command gate
  dispatches `loop-repairer` in place of the `gateFailureBrief` tdd hand-off,
  so repeated gate failures climb after two repairs per rung.
- **Actual:** Every one of those behaviours is implemented as specified.
  Path validation normalizes to repository-relative form, rejects empty,
  absolute, drive-letter, and `..`-escaping paths, rejects `docs/tasks` and
  anything under it, filters `docs/tasks/state.yaml` out of the working-tree
  set, rejects a reported path the working tree did not change, and climbs on
  a read failure. All eight climb sites in `repairGateway` go through
  `withVerifierFindings`. `gateFailureBrief` is removed and no reference to it
  survives outside the architecture and ticket docs. A blocked or cancelled
  repair dispatch writes an `unrepairable` row and returns the ordinary
  refused stop for step `repair`; an unknown outcome and a rejected path both
  climb as `repair rejected: <why>`; a commit failure climbs as
  `the repair could not be committed: <error>`. Two small additions sit inside
  the specified behaviour rather than across it: a contract-change result with
  an empty `contract_change` falls back to the reason, then to a fixed
  sentence; and the gateway returns whether source changed even though this
  ticket's caller ignores it.
- **Impact:** None on dependent tickets. Ticket 8's refresh, landing, and
  closeout work stands on `repairGateway`, the path validator, and the row
  writer unchanged.

### Abstraction usage
- Used/was specified: yes. The repair ledger is a journal row kind written and
  read through `appendJournalRow`, `readJournal`, and the existing
  `src/core/shape.ts` helpers, not a second artifact store; spend totals still
  count only dispatch rows and the unfinished-ticket and starting-rung
  selectors still read only rung rows. The repair step uses the existing
  schema, composer, `dispatchStep`, and generated-agent seam (no hand-written
  agent file: `renderAgentFile` reproduces `agents/loop-repairer.md`), the
  existing per-attempt `RecoveryAllowance`, the existing `remainingMs` budget
  and `spendSince` accounting, the existing `climb` path and `refusedDispatch`,
  the existing `recordDeviation` writer for a contract-change result, and the
  existing `createLoopGit` runner seam for `changedPaths`. No second retry
  counter, timer, journal, or artifact writer was added.

### Out-of-scope changes
- Documentation accompanies the behaviour outside the architecture's module
  list: `README.md` (one paragraph on the bounded repairer), and
  `docs/workflow-settings.md` (the sixteen-role model list plus a behaviour
  bullet on gate repair and repair row exclusion). `docs/testing.md` gains the
  testing-protocol bullet for the repair ledger and gateway and the
  fifteen-to-sixteen role count updates. These follow the repository's docs
  conventions, match what the previous tickets in this effort did, and change
  no code.
- No production code outside the ticket's scope was touched. `src/core/shape.ts`
  changed only its docstring, to name the new `src/loop/repair.ts` importer of
  `oneLine`, which `tests/skills.test.ts` pins.
- Existing tests changed only where the gate-failure behaviour moved from a
  tdd re-dispatch to the repairer (`tests/command-gate.test.ts`: the failing
  gate now expects a `loop-repairer` dispatch, two repairs per rung before the
  climb, and a responder case for `loop-repairer`) and where the role count or
  composer list grew (`tests/loop-agents.test.ts`,
  `tests/loop-delegation.test.ts`, `tests/loop-steps.test.ts`,
  `tests/prompt-layers.test.ts`, `tests/wayfinder-command-docs-sync.test.ts`,
  `tests/loop-git.test.ts`, `tests/skills.test.ts`). No existing assertion was
  weakened; the rewritten gate tests assert the stronger, bounded behaviour.
- `docs/tasks/state.yaml` carries an uncommitted working-tree change setting
  `task: bounded-repairer-and-repair-journal`. That is the loop's own run
  state, not part of the ticket's diff.

### Ticket doc update needed?
no. `## Implementation notes` already carries the reconciliation that blessed
the gate-repair acceptance, the `RepairRowInput`/`RepairRecordInput` and
one-line `repairSummaryLines` shapes, the private `RepairFields` mirror, the
path-validation hardening, the blocked/cancelled `unrepairable` row plus
refused stop, the unknown-outcome rejection, the `<trigger> repair ...` climb
details, the commit message, and the verifier-findings suffix. Nothing beyond
it is needed. Verified on this branch: `npm run typecheck`,
`npm run typecheck:tests`, `npm run format:check`, and the full
`npx vitest run` suite (73 files, 2620 tests) pass.

### User attention needed?
no. No scope change and no API surface difference: the repair module exports,
the journal row and its exclusions, `LoopGit.changedPaths`, the repair schema
and composer, the sixteenth role, the chain's step and refs additions, and the
gate-failure route all match the architecture. No spirit divergence: the
repairer stays mechanical, never commits, writes nothing under `docs/tasks/`,
and a contract-change result is recorded as a deviation and climbed without
being applied.
