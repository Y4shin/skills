---
type: deviation report
title: Deviation report for loop-uncertainty-ask-and-resume
status: stable
---

## Deviation report: loop-uncertainty-ask-and-resume

### API surface changes
- **Planned:** this ticket came from Finding 2 of `docs/tasks/effort-loop/review.md`
  (spec story 15 at `spec.md:95-99` and the writer boundary at
  `spec.md:277-280`), not from a per-ticket contract in `architecture.md`. The
  nearest contract is ticket 4 (`loop-ticket-chain`): `TicketChainDeps` is
  `{ cwd, events, git, ownerRunId?, onPosition?, timeoutMs?, signal? }`;
  `ChainResult`'s optional outcome fields are `uncertainty_path, holds,
  attempts, findings, created, question, diagnosis, merged, branch_deleted,
  deviation`; `ChainOutcomeKind` is `landed | uncertainty | gate-refusal |
  refused | split | escalated | failed`; step 4 only checks the uncertainty
  file and aborts as `uncertainty`. The architecture's `## Seams` section names
  `ctx.ui.confirm` (for the follow-up question) and `ctx.ui.notify` (the
  report) but no text-input seam. The ticket doc asks for the contents to be
  put "to the operator (the confirmation seam the follow-up question already
  uses, or the report channel when the session is not live)" and, on a
  resolution, for `tw_resolve_uncertainty` to be called and the chain
  re-dispatched "with the recorded resolution path in `extra` context".
- **Actual:** new optional surface, nothing removed or renamed:
  - `src/loop/chain.ts:80-96` exports `UncertaintyQuestion` (`{ effort, ticket,
    path, contents }`) and `OperatorResolution` (`(question) => string | null |
    undefined | Promise<...>`); `TicketChainDeps.operatorResolution?` (`:190`);
    `ChainResult.uncertainty_contents?` (`:142`) and
    `ChainResult.resolution_path?` (`:144`). `ChainOutcomeKind` is unchanged: a
    declined, absent, or file-less answer stays `outcome: "uncertainty"` at step
    `tdd`; a `tw_resolve_uncertainty` refusal (or an empty path from it) is
    `outcome: "failed"` at step `"uncertainty"`.
  - `src/loop/drive.ts:94` adds `DriveDeps.operatorResolution?` and threads it
    into `runTicketChain`; `LoopCommandDeps` picks it up through `DriveDeps`.
  - `src/loop/command.ts:256-273` wires `operatorResolution` in
    `registerLoopCommand` only when `ctx.hasUI === true` and `typeof
    ctx.ui?.input === "function"`: `ctx.ui.confirm` shows the contents and asks
    "Record a resolution and resume the chain?", then `ctx.ui.input` collects
    the free-text resolution. A live session whose UI lacks `input` falls back
    to the report channel.
  - `src/loop/report.ts:178-190` adds no names; the `uncertainty` case now
    renders `  chain: uncertainty stop <ticket> (<step>): <reason>` plus an
    `  uncertainty contents (<path>):` block (contents indented four spaces,
    replacing the bare `uncertainty file:` line), and a resumed `landed` chain
    renders `  chain: landed <ticket> (resumed with resolution <path>)`.
  - `ctx.ui.input` is a new extension seam beside the ones the architecture
    lists. It is real Pi surface: `ExtensionUIContext.input(title, placeholder?,
    opts?) => Promise<string | undefined>` (`types.d.ts:78`), and the command
    context's `ui` pick includes `input` (`types.d.ts:548`).
- **Impact:** every new field is optional, so existing construction sites,
  tests, and callers compile and behave unchanged; only the report renderer and
  the new tests read `uncertainty_contents` / `resolution_path`. Four places in
  `architecture.md` are stale and need the parent's `tw_write_architecture`
  correction: ticket 4's `TicketChainDeps` and `ChainResult` contracts, ticket
  4's step 4 (which still says the chain only aborts on the file), and the
  `## Seams` list (`ctx.ui.input`). No consumer switches exhaustively on
  `ChainOutcomeKind`; the deprecated `implement-ticket` chain is untouched and
  its `SKILL.md:397-408` already documents the same ask, record, resume flow,
  so the loop now matches it.

### Abstraction usage
- Used/was specified: yes. The resolution is recorded through the named writer
  in process (`ticketTools().tw_resolve_uncertainty.execute({ selector,
  resolution }, { directory: root })` at `src/loop/chain.ts:598-601`), never
  reimplemented: the loop writes no `resolution.md` itself and deletes no
  uncertainty file itself. The resume reuses `tddRequest`,
  `TDD_FIELDS_SCHEMA`, `dispatchStep`, and the existing node-id counter with no
  `steps.ts` edit and no new agent, producing `tdd.one` then `tdd-2.one`. The
  uncertainty file is read directly with `existsSync` / `readFileSync`, which is
  the off-scan direct read the architecture already names in its `## Risks`
  list. The no-partial-state path is enforced by simply not calling the writer
  until a non-blank answer exists, so nothing else can write.

### Out-of-scope changes
- `src/loop/chain.ts`'s internal `recover` helper gained a trailing
  `baseContext` parameter (defaulting to `initialContext`, `:480`, used at
  `:525`) so the tdd retry after a resume keeps the resolution path in its
  context. Module-private, not exported.
- The tdd step was restructured into a `while (tdd === null)` loop (`:640`) so
  a resume can re-enter the dispatch. The planning-work check from sibling
  ticket `loop-stops-planning-work` still runs ahead of the uncertainty check,
  on both the first and the recovered answer, preserving the ordering that
  ticket's deviation report asked for.
- `src/loop/chain.ts` module docstring updated; report wording changed for the
  uncertainty stop and the resumed `landed` line; `README.md`'s stop list
  expanded with the ask-and-resume and the report-channel fallback.
- Tests: `tests/loop-chain.test.ts` (two new describes, `the uncertainty ask`
  and `a declined or absent uncertainty answer`), `tests/loop-report.test.ts`
  (two renderer tests), `tests/deprecation-docs.test.ts` (README pin).
- No removals. Left untouched and uncommitted: `docs/tasks/state.yaml` (the
  chain's state pointer set to this ticket) and the pre-existing untracked
  `prototypes/`.

### Ticket doc update needed?
yes: append to `## Implementation notes` that `src/loop/chain.ts` exports
`UncertaintyQuestion` and `OperatorResolution`, adds
`TicketChainDeps.operatorResolution`, `DriveDeps.operatorResolution`, and
`ChainResult.uncertainty_contents` plus `ChainResult.resolution_path`; that the
ask reads `docs/tasks/<effort>/tickets/<ticket>/.work/uncertainty.md`, declines
without asking when the worker reports `uncertainty_stop` with no file, puts the
contents to the seam when live, and leaves the report channel to carry the
contents (`report.ok = false`, `chain.outcome = "uncertainty"`) when the seam is
absent, the answer is null, undefined, or blank, or the seam throws, with the
`.work` directory untouched; that on a non-blank answer `tw_resolve_uncertainty`
writes `.work/resolution.md` and deletes the uncertainty file and the tdd step
is re-dispatched inside the same `runTicketChain` call with the returned path
appended to its `context` pointer under a fresh node id (`tdd-2.<slug>`), then
verification, deviation, and landing run as usual; that a writer refusal is
`outcome: "failed"` at step `"uncertainty"`; that `registerLoopCommand` wires
`ctx.ui.confirm` then `ctx.ui.input` only when `ctx.hasUI === true` and
`ctx.ui.input` exists; that the report lines changed as quoted above; and that
`architecture.md` still needs ticket 4's deps/result contract, step 4, and the
`ctx.ui.input` seam corrected at the end-of-effort reconcile.

### User attention needed?
yes: the API surface grew (new optional fields, two new exported types, and a
`ctx.ui.input` extension seam) while `architecture.md` names neither the seam
for the answer nor the resume mechanism. Two choices to record rather than
infer: the ask needs `ctx.ui.input` beside the confirmation seam the ticket
named because `ctx.ui.confirm` returns only a boolean and cannot carry the
resolution text; and the resume re-dispatches the tdd step inside the running
`runTicketChain` rather than re-invoking the chain, because the branch step's
`createBranch` and start tag are non-idempotent and a second chain call would
fail at `branch`. Two small behaviours the operator should know: the resume has
no cap on rounds, so a worker that keeps leaving `uncertainty.md` while the
operator keeps answering re-dispatches with a fresh node id each time (`tdd`,
`tdd-2`, `tdd-3`, ...) until the budget or a decline stops it; and a
`tw_resolve_uncertainty` refusal reports `outcome: "failed"` at step
`"uncertainty"` rather than `uncertainty`, so the stop line reads as a failure,
not a decline.
