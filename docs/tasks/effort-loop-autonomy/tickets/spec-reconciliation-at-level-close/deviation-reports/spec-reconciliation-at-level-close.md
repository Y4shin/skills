---
type: deviation report
title: Deviation report for spec-reconciliation-at-level-close
status: stable
---

## Deviation report: spec-reconciliation-at-level-close

### API surface changes
- **Planned:** `tw_write_spec` gains an optional `section` argument mirroring
  the architecture writer's section-scoped write and stays the only
  specification writer. `RECONCILE_FIELDS_SCHEMA` gains optional
  `spec_sections` in the same `{ section, body }` shape as `sections`.
  `writeReconciled` returns `{ sections, wholeBody, specSections }`,
  `LevelReconcileResult.specSections` reports the written specification
  sections, and `reconcileLevel` skips unless the level's tickets hold a
  recorded deviation row.
- **Actual:** Built exactly that. `tw_write_spec` accepts `section`, refuses an
  empty or multi-line section name, and refuses a section write when the effort
  has no spec yet; the tool's description and option text say so. The section
  name validation that `tw_write_architecture` held inline is extracted into
  one shared `normalizedSectionName` helper in `src/tools/effort.ts` so both
  effort-root writers refuse the same malformed names, with no behaviour change
  for the architecture writer. `writeReconciled` writes the architecture whole
  body or its named sections and then the named specification sections through
  `tw_write_spec`, answering `sections`, `wholeBody`, and `specSections`.
  `reconcileRequest`'s allowlist gains the effort-stable `spec` pointer
  (already in `EFFORT_STABLE_POINTERS`), so no new pointer and no volatile
  pointer ordering rule was added.
- **Impact:** None on dependent tickets. The specification writer remains the
  one writer of the spec body, and `RECONCILE_FIELDS_SCHEMA`'s new optional
  field is additive: an answer without `spec_sections` reconciles exactly as
  before, so ticket 9's review-loop reconcile and the end-of-effort pass keep
  working unchanged.

### Specification deviations
- **Planned:** The level-close reconciler is gated on recorded deviations for
  the level, receives the deviations brief, writes architecture and
  specification changes through the two effort-root writers, commits both paths
  together, reports the written specification sections, and keeps its one retry
  and second-failure stop. Ticket 5's contract names the review-loop reconcile
  update; the architecture's file map assigns `src/loop/effort-pass.ts` to
  tickets 4, 5, and 9 and `src/loop/report.ts` to tickets 4 and 8.
- **Actual:** Every gated behaviour is implemented as specified. The gate reads
  `deviationRows(effort, root)` and skips unless a row's ticket is one of the
  level's ticket slugs (the ticket doc's "deviations for the tickets in that
  level"; the row's `level` field is not the gate key). The no-feature-tickets
  gate is gone, so a bug-ticket deviation reconciles. Two additive consequences
  of the shared `writeReconciled` shape landed outside the architecture's
  file-to-ticket wording: `EffortPassReconcile` and `ReviewLoopBase` gained
  `specSections` / `reconcileSpecSections`, the end-of-effort and pre-review
  reconcile requests pass the `spec` pointer, and their commit condition now
  commits a specification-only reconcile. `src/loop/report.ts` renders
  `spec: <sections>` beside the architecture sections in `reconcileLines` and
  `effortPassLines`, and the pre-review reconcile summary names
  `specification: <sections>`, which the ticket's "results report written
  specification sections" acceptance criterion asks for. The reconcile refusal
  and commit-failure details are renamed (`the reconcile writer refused`,
  `the reconciled architecture and specification could not be committed`); no
  architecture, ticket, or test pinned the old strings. `reconcileLevel` now
  passes `deviations: deviationBrief(...)`, a value ticket 4's allowlist
  expected but the level-close dispatch did not yet carry.
- **Impact:** None on dependent tickets. Ticket 8 and ticket 9 read the same
  reconciliation path and its additive fields; the effort-pass and report
  changes keep their behaviour identical when only architecture sections are
  written.

### Abstraction usage
- Used/was specified: yes. Specification sections take the one
  `tw_write_spec` writer with its new `section` argument, so no worker owns the
  spec document and no second specification writer or second reconciler was
  added. The reconcile still runs through the existing `reconcileRequest`,
  `dispatchStep`, `writeReconciled`, and `commitPaths` path, with the existing
  one-retry-then-stop loop untouched. The gate reads the existing deviation
  ledger through `deviationRows` and the request carries the existing
  `deviationBrief`; the section name validation lives once, shared by both
  effort-root writers. No new journal row, pointer kind, or artifact writer was
  introduced.

### Out-of-scope changes
- Documentation accompanies the behaviour: `agents/loop-architecture-reconciler.md`
  has its `outputSchema` block regenerated from the new schema and its
  hand-written brief widened to read the `spec` pointer, answer `spec_sections`
  in the same shape, and correct the specification section by section.
  `docs/engineering/implement-ticket.md` states the level-close gate and the
  combined architecture and specification reconcile,
  `skills/engineering/task-workflow-overview/WORKFLOW-INTERNALS.md` records the
  `section` option on the `tw_write_spec` row, and `docs/testing.md` gains the
  testing-protocol bullet for this behaviour.
- One prompt-level addition sits beyond the architecture: the reconciler brief
  now says the specification's architecture content is archival once
  `architecture.md` exists, so architecture drift belongs in the architecture
  document and a specification section changes only when the settled
  specification decision was reconciled. That matches the architecture's own
  "archival from this point" statement about the inlined specification, and it
  narrows what the reconciler writes rather than widening it.
- No production code outside the ticket's scope was touched beyond the two
  additive reconciliation integrations named above (`src/loop/effort-pass.ts`,
  `src/loop/report.ts`), both required by the shared `writeReconciled` return
  shape and the acceptance criterion on reporting written specification
  sections.
- Existing tests changed only by seeding a deviation row where the old
  feature-ticket gate used to pass (the replaced "a level holding no feature
  tickets" case is rewritten into the skipped-level and bug-ticket cases), plus
  the `specSections: []` field in one `tests/loop-report.test.ts` fixture and
  the new `SPEC` pointer in the reconcile step case. No assertion was weakened.
- `docs/tasks/state.yaml` carries an uncommitted working-tree change setting
  `task: spec-reconciliation-at-level-close`. That is the loop's own run state,
  not part of the ticket's diff.

### Ticket doc update needed?
yes. Append an `## Implementation notes` section recording that the gate keys
on `deviationRows(effort, root)` rows whose ticket is one of the level's
tickets (the row's `level` field is unused by the gate, and an end-to-end drive
fixture already records a row through the chain's deviation step); that
`tw_write_spec`'s `section` argument refuses an empty or multi-line name and a
section write with no existing spec, and that
`writeEffortRootArtifact`'s section-name validation is now shared by both
effort-root writers; that `writeReconciled` writes the architecture whole body
or its sections and then any `spec_sections`, so the architecture whole body
wins over architecture `sections` while `spec_sections` still apply; that
`EffortPassReconcile.specSections`, `ReviewLoopBase.reconcileSpecSections`, the
`spec` pointer on both reconcile requests, the spec-only commit condition, and
the `spec: <sections>` report rendering came with this ticket; and that the
reconcile refusal and commit-failure detail strings were renamed off the
architecture writer's name.

### User attention needed?
no. No scope change and no API surface difference from the architecture: the
`tw_write_spec` section argument, `spec_sections` on the reconcile schema,
`writeReconciled`'s `specSections`, `LevelReconcileResult.specSections`, and the
deviation gate all match the ticket contract, and the additions are internal
result fields and report prose. No spirit divergence: the reconciler stays
read-only, the specification writer stays the only writer of the spec body, and
architecture and specification corrections land in one commit. Verified on this
branch: `npm run typecheck`, `npm run typecheck:tests`, `npm run format:check`,
and the loop, agent-sync, plugin, skills, and repository-guard test files pass.
