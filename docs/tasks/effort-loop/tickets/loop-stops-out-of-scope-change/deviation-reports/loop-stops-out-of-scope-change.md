---
type: deviation report
title: Deviation report for loop-stops-out-of-scope-change
status: stable
---

## Deviation report: loop-stops-out-of-scope-change

### API surface changes
- **Planned:** the architecture's ticket 4 contract (`src/loop/chain.ts`) fixes
  the chain's outcome union as `landed | uncertainty | gate-refusal | refused |
  split | escalated | failed`, and its step 5 sends the feature-only deviation
  step straight on to the land step. Its `## Human stops` list (inlined from
  `spec.md:48-51`, which enumerates "eight places") names only the coherence
  refactor's scope stop. The ticket doc asks instead for the deviation step's
  `out_of_scope` and `api_surface_changed` flags to drive a named stop before
  the land step (spec story 17, `spec.md:103-105`).
- **Actual:** `ChainOutcomeKind` gains a ninth member, `"scope-stop"`.
  `runTicketChain` returns `stop("scope-stop", "deviation", reason, {
  deviation })` when `out_of_scope` or `api_surface_changed` is true, after
  recording `refs.deviation` and advancing the in-memory chain position to
  `deviation`. No new `ChainResult` field and no new exported function: the
  module-private `scopeStopReason` builds the reason, naming the boundary
  crossed (`out-of-scope code` and/or `an API surface the architecture did not
  name`), the divergences the reporter listed (or "the deviation reporter named
  no divergence" when it listed none), where (`ticket <slug>`, plus `on branch
  <branch>` when the profile names one), and the deviation report path
  `docs/tasks/<effort>/tickets/<slug>/deviation-reports/<slug>.md`.
  `src/loop/report.ts` `chainLines` gains an explicit case rendering
  `chain: scope stop <ticket> (<step>): <reason>`, so the stop reaches the
  operator through `report.text` and `report.refusal` (the drive refuses a
  non-ok chain with the chain reason).
- **Impact:** the two sibling tickets still open in this effort
  (`loop-stops-planning-work`, `loop-uncertainty-ask-and-resume`) add stops of
  their own and should follow the same shape: a member on `ChainOutcomeKind`, a
  `chainLines` case, and the detail in `reason`. `loop-stops-planning-work`'s
  ticket doc already asks for "a named outcome for it, distinct from the
  uncertainty stop". Nothing reads `ChainOutcomeKind` exhaustively today
  (`report.ts` keeps its `default` case, `drive.ts` branches on `chain.ok`), so
  no consumer breaks. `architecture.md`'s ticket 4 contract is now stale in two
  places: the outcome union list, and step 5 of the chain, which does not
  mention the stop before landing. The TDD worker held no `tw_*` tool and did
  not write under `docs/tasks/`, so the corrected contract text is the
  parent's to apply through `tw_write_architecture`.
- **Coherence stop unchanged:** `src/loop/effort-pass.ts` and its
  `coherence-stopped` rendering are untouched, so the two stops read alike only
  in shape (`(<step>): <reason>`): the chain line is `chain: scope stop one
  (deviation): ...` and the coherence line `effort-pass: coherence-stopped
  (coherence): ...`. The new chain line departs slightly from its sibling chain
  lines (`chain: landed <ticket>`, `chain: uncertainty <ticket>; ...`), which
  carry no `(<step>)` segment; the ticket's "read alike" was taken to point at
  the coherence stop line.

### Abstraction usage
- Used/was specified: yes. The stop reuses the chain's existing `stop` helper
  and `position` callback, `DeviationFields` and the `deviationRequest` composer
  from `src/loop/steps.ts`, the `ChainResult.deviation` field the chain already
  populated, `refuseReport` and `chainLines` in `report.ts`, and the drive's
  existing non-ok chain path. No second stop mechanism, no new module, no new
  writer call, no new agent, no new schema. The deviation report file is still
  written by the deviation reporter child, as the architecture says; the chain
  only names its path and never reads or writes it. Branch names come from the
  git profile through `brief`, never from a literal.

### Out-of-scope changes
- `README.md`: the stop list in `## The effort loop` now names "an out-of-scope
  code change or an API surface the architecture did not name in a ticket's
  deviation report" beside the existing "out-of-scope or large coherence
  refactor", as the ticket asked. No other README section changed.
- `tests/loop-chain.test.ts`: three tests under `describe("the scope stop")`.
  (1) The out-of-scope stop: `report.ok === false`, `outcome: "scope-stop"`,
  `step: "deviation"`, the carried `deviation` fields, only tdd, verify, and
  deviation dispatched, the ticket branch still checked out with no merge, and
  `worked` and `closeouts` empty. (2) An API-surface change alone, with the
  reason naming the boundary and the divergence. (3) The hand-back: the reason,
  the refusal, and the report text carry the branch and the deviation report
  path; the state stays `open-tickets`; the ticket doc stays `workflow_state:
  ready`.
- `tests/loop-report.test.ts`: one test pinning both stop lines and their shared
  `(<step>): <reason>` shape.
- `tests/deprecation-docs.test.ts`: one prose pin over the README stop list
  (out-of-scope, API surface, coherence refactor).
- No removals. The pre-existing unstaged `docs/tasks/state.yaml` task pointer
  and the untracked `prototypes/` directory were left alone and are not in the
  four commits.

### Ticket doc update needed?
yes: append to `## Implementation notes` that `ChainOutcomeKind` gained
`"scope-stop"`; that the stop fires after the deviation step's ref and chain
position are recorded and before the land dispatch, carrying the `deviation`
fields and a reason built by the module-private `scopeStopReason` (boundaries,
divergences, ticket and branch, deviation report path); that `report.ts`
renders it as `chain: scope stop <ticket> (<step>): <reason>`; that the
coherence scope stop is untouched, so the two read alike in shape only; that bug
tickets have no deviation step and so never take this stop; and that
`architecture.md`'s ticket 4 contract still lists seven outcomes and does not
mention the stop, awaiting the parent's `tw_write_architecture` correction.

### User attention needed?
yes: an exported type's union grew by a member (`ChainOutcomeKind` gains
`"scope-stop"`), which the architecture's ticket 4 contract does not list, so
`architecture.md` needs the correction and only the parent holds the writer. Two
consequences the operator should know: the stop leaves the ticket branch checked
out and the start tag in place, so a re-run of `/effort-loop` stops at the branch
step because branch creation and the start tag are not idempotent (the same as
the existing uncertainty stop, a pre-existing design gap this ticket does not
introduce); and the stop fires on feature tickets only, since the bug chain has
no deviation step, which matches the architecture's feature-only deviation
report. Worth settling separately: `spec.md:48-51` enumerates "eight places" the
loop stops and omits the story 17 stop, so its own enumeration and story 17
disagree.
