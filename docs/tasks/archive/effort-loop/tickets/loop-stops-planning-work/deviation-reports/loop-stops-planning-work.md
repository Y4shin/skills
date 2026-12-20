---
type: deviation report
title: Deviation report for loop-stops-planning-work
status: stable
---

## Deviation report: loop-stops-planning-work

### API surface changes
- **Planned:** the ticket doc asks for "a way to say so in its structured
  result (the tdd worker and the deviation reporter are the candidates; the
  architecture names which step carries it)". The architecture names neither
  carrier: its `## Human stops` list (inlined from `spec.md:48-51`) names
  "planning work discovered mid-implementation (the report points the operator
  at Wayfinder)" and story 14 (`spec.md:93-95`) names the stop, but no
  per-ticket contract says which step reports it. The architecture's ticket 3
  contract fixes the tdd fields schema as
  `{ changed_paths, test_files, uncertainty_stop }` (all keys required,
  `additionalProperties: false`), its ticket 4 contract lists
  `ChainOutcomeKind` as `landed | uncertainty | gate-refusal | refused | split |
  escalated | failed` and gives step 4 (tdd) as the dispatch plus the
  uncertainty-file check only, and its modified-files section states
  "`src/loop/steps.ts` was not edited after ticket 3".
- **Actual:** the carrier is the tdd worker, and the signal is a string.
  `TDD_FIELDS_SCHEMA` (`src/loop/steps.ts`) gains a required
  `planning_work: string`, empty when the ticket needs none and the discovered
  planning work otherwise; `agents/loop-tdd-worker.md` was re-synced through
  `npm run agents:sync` (its `outputSchema` matches the step schema key for
  key) and its "Loop differences" and "Structured output" prose now tell the
  worker to report planning work there and stop, writing no plan and creating
  no ticket. `ChainOutcomeKind` and `ChainStepName` (`src/loop/chain.ts`) each
  gain `"planning-work"`. `runTicketChain` checks the field before the
  uncertainty check, on both the first tdd answer and a recovered one, and
  returns `stop("planning-work", "tdd", planningWorkReason(ticket, detail))`
  whose reason is `ticket <slug> needs planning work: <detail>; open the
  planning phase with /skill:wayfinder`. No new `ChainResult` field and no new
  exported function: the reason builder `planningWorkReason` is module-private.
  `src/loop/report.ts` `chainLines` gains an explicit `planning-work` case
  rendering `  chain: planning work <ticket> (<step>): <reason>`, so the stop
  reaches the operator through `report.text` and `report.refusal` (the drive's
  existing non-ok chain path refuses the report with the chain reason). The
  deviation reporter is unchanged.
- **Impact:** every producer of a tdd envelope must now include
  `planning_work`. Because the schema is `additionalProperties: false` with all
  keys required, an older or non-updated `loop-tdd-worker` answer (or any test
  fixture missing the key) is refused by `checkEnvelope` as malformed, which
  stops the chain as `failed` at `tdd` after the toolbelt, not as a
  planning-work stop. `src/agents/loop-agent-sources.ts` maps
  `loop-tdd-worker` to `TDD_FIELDS_SCHEMA`, so `npm run agents:sync` and
  `tests/loop-agents.test.ts` pin the pair; any later field change must re-run
  the sync. Nothing outside `src/loop/chain.ts` and `src/loop/report.ts`
  switches exhaustively on `ChainOutcomeKind` or `ChainStepName` (`report.ts`
  keeps its `default` case, `drive.ts` branches on `chain.ok`), so no consumer
  breaks, and the deprecated `implement-ticket` chain does not read the loop's
  schema. Sibling ticket `loop-uncertainty-ask-and-resume` (still open) must
  keep or restate the ordering: the planning check runs first, so a worker
  that reports both a non-empty `planning_work` and an uncertainty file takes
  the planning stop. Bug tickets get the stop too, since the tdd step is in
  both chains, which is wider than the feature-only deviation reporter and
  consistent with story 14's "implementation discovers planning work". Four
  places in `architecture.md` are stale as a result: ticket 3's tdd fields,
  ticket 4's outcome union (also missing the earlier `scope-stop`), ticket 4's
  step 4, and the "`src/loop/steps.ts` was not edited after ticket 3" note.
  The tdd worker holds no `tw_*` tool, so the corrected contract text is the
  parent's to apply through `tw_write_architecture`.

### Abstraction usage
- Used/was specified: yes. The stop reuses the chain's existing `stop` helper
  and `position` callback, `TddFields` with `TDD_FIELDS_SCHEMA` and
  `tddRequest`, the one envelope validator (`checkEnvelope`, so no second
  validator), `chainLines` in `report.ts`, and the drive's existing non-ok
  chain path. No second stop mechanism, no new module, no new writer call, no
  new agent, no second schema, and no new file written by the loop: the worker
  writes no artifact for this stop and the detail reaches the operator through
  the reason, which is the only channel available because children hold no
  `tw_*` tool and the ticket forbids a plan inside the implementation run. The
  branch step, git module, and git profile are untouched. One semantic
  slippage, inherited rather than introduced: `"planning-work"` joins
  `ChainStepName` (an outcome name in the step-name union), exactly as
  `"uncertainty"` already sits there for the in-memory chain position.

### Out-of-scope changes
- `src/loop/steps.ts` was edited despite the architecture's "not edited after
  ticket 3" note; that note described past tickets rather than a prohibition,
  and the ticket requires a structured-result field on a step.
- `agents/loop-tdd-worker.md`: regenerated `outputSchema` from
  `npm run agents:sync`, plus two prose edits (a "Loop differences" bullet on
  reporting planning work and stopping with no plan and no ticket, and the
  "Structured output" line naming the field).
- Six foreign test fixture files gained `planning_work: ""` in their tdd
  envelopes because the field is required (`tests/loop-closeout.test.ts`,
  `tests/loop-effort-pass.test.ts`, `tests/loop-handback.test.ts` in two
  places, `tests/loop-review-loop.test.ts`, `tests/loop-chain.test.ts`). No
  foreign assertion was weakened.
- `src/loop/chain.ts` module docstring now names the planning-work stop beside
  the uncertainty stop in its list of what the code performs.
- `README.md`: the stop list in `## The effort loop` now reads "planning work
  discovered mid-implementation (which points you at `/skill:wayfinder`)", as
  the ticket asked. No other README section changed.
- Tests added: `tests/loop-steps.test.ts` (the tdd schema accepts a
  `planning_work` report), `tests/loop-chain.test.ts`
  (`describe("the planning-work stop")`, three tests: the stop at `tdd` as
  `planning-work` with only the tdd worker dispatched and no
  `uncertainty_path`; the command reporting the stop with the
  `chain: planning work one (tdd):` line and the `/skill:wayfinder` pointer in
  `report.text` and `report.refusal`; nothing improvised on a two-criterion
  non-atomic ticket, whose split path is available and not taken, with a
  byte-identical ticket tree and the ticket still `workflow_state: ready`),
  `tests/loop-report.test.ts` (the rendered line names Wayfinder), and
  `tests/deprecation-docs.test.ts` (README stop list pin).
- No removals. The pre-existing unstaged `docs/tasks/state.yaml` task pointer
  and the untracked `prototypes/` directory were left alone and are not in the
  six commits.
- Observation, not a deviation: `skills/engineering/task-workflow-overview/SKILL.md`
  already lists "discovered planning work" among the loop's stops without the
  Wayfinder pointer. The ticket asked only for `README.md`, and no test pins
  that router sentence, so it was left alone; a later docs pass may want the
  pointer there too.

### Ticket doc update needed?
yes: append to `## Implementation notes` that `TDD_FIELDS_SCHEMA`
(`src/loop/steps.ts`) gained a required `planning_work: string` field (empty
when the ticket needs none); that `agents/loop-tdd-worker.md` was re-synced
through `npm run agents:sync` and its `Loop differences` and `Structured
output` prose now tell the worker to report planning work there and stop with
no plan and no ticket; that `ChainOutcomeKind` and `ChainStepName` each gained
`"planning-work"`; that `runTicketChain` checks the field before the
uncertainty check, on the first tdd answer and after a recovered one, and
returns `stop("planning-work", "tdd", ...)` with the module-private
`planningWorkReason` naming the discovered work and `/skill:wayfinder`; that
`src/loop/report.ts` renders it as
`chain: planning work <ticket> (<step>): <reason>` and the drive's existing
non-ok chain path fills `report.refusal`; that `README.md`'s stop list now
carries the Wayfinder pointer; and that `docs/tasks/effort-loop/architecture.md`
still needs the parent's corrections to ticket 3's tdd fields, ticket 4's
outcome union and tdd step, and the "`src/loop/steps.ts` was not edited after
ticket 3" note.

### User attention needed?
yes: two exported unions grew a member and one exported fields schema gained a
required key, none of which the architecture's per-ticket contracts list, so
`architecture.md` needs the parent's `tw_write_architecture` correction. The
ticket doc said the architecture names which step carries the signal; the
architecture names neither candidate, so the implementer chose the tdd worker
(implementation discovery, feature and bug chains, sibling of
`uncertainty_stop`) and that choice should be recorded in the contract rather
than inferred by the next ticket. Two consequences the operator should know:
the required field fails closed on an older worker envelope (refused as
malformed, chain stops as `failed` at `tdd`); and the stop leaves the ticket
branch checked out and the start tag in place, as the uncertainty and scope
stops do, so a re-run of `/effort-loop` stops at the non-idempotent branch step
(a pre-existing design gap this ticket does not introduce). Worth settling in
`loop-uncertainty-ask-and-resume`: the planning stop fires before the
uncertainty stop when a worker reports both.
