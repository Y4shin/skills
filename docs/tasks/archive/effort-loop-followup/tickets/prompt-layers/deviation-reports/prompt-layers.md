---
type: deviation report
title: Deviation report for prompt-layers
status: stable
---

## Deviation report: prompt-layers

Reviewed at `ticket/prompt-layers` against `effort/effort-loop-followup` (7
commits) against the architecture document's prompt-builder seam and per-ticket
contract 2 ("Three-layer prompt layout. Exports the block library and the
sub-agent builder so every step composer renders through it. Later tickets add
values only to the task block.") and the ticket's five acceptance criteria.
`npx vitest run` on this checkout is 54 files, 2206 tests, all passing, of
which `tests/prompt-layers.test.ts` is 10 new tests in 5 describes.

### API surface changes

- **Planned (architecture, "New modules this effort adds" and contract 2):** a
  prompt-layer module holding the block library, exporting the effort block, the
  phase-and-role block (parameterised by phase, role and instruction), the task
  block (parameterised by the ordered pointer list), the block ids, and the
  stateless sub-agent builder.
  - **Actual:** `src/loop/prompt-layers.ts` exports `effortBlock(effort)`,
    `phaseRoleBlock({ phase, role, instruction? })`, `taskBlock(pointers)`
    (each returning `{ id, text }`), `composePrompt(blocks)`,
    `subagentPrompt(input)`, `PHASE_INSTRUCTIONS`, `phaseInstruction(phase)`,
    and the types `PromptBlock`, `TaskPointer`, `PhaseRoleInput`,
    `SubagentPromptInput`. Block ids are `effort:<slug>`,
    `phase:<phase>:<role>`, and `task`. `subagentPrompt` emits all three layers
    every call and is pure.
  - **Impact:** ticket 13 (main-thread prompt builder) has everything it needs:
    the ids for its per-session sent-block set, `composePrompt` for the join,
    and `taskBlock` for its own ordered pointer list. Two things it must know:
    the pointer-ordering helper (`composeTask`) is private to `src/loop/steps.ts`
    and is not exported, so the main-thread builder orders its own pointers; and
    `effortBlock` returns one text per effort slug, so its id is per-effort, not
    one shared `effort` id.

- **Planned (contract):** every step composer renders through the builder, and
  later tickets add values only to the task block.
  - **Actual:** all twelve exported composers in `src/loop/steps.ts` now route
    through `subagentPrompt`, each with a fixed `{ phase, role }` (`StepPrompt`)
    and an allowlist unchanged from before. `StepRequestInput` gained one
    optional field, `phase?: PhaseKind`, so a step that runs in more than one
    phase can name its phase; `input.phase ?? prompt.phase` decides the layer.
    The exported composer signatures are otherwise unchanged.
  - **Impact:** additive and optional, so tickets 5, 9 and 12 add composers
    without touching existing callers. A new composer must supply a
    `StepPrompt`, which is internal to `steps.ts`.

- **Planned (architecture, prompt-builder seam):** the task block is
  "parameterised by the ordered pointer list".
  - **Actual:** `composeTask` now returns `TaskPointer[]` instead of a string,
    and the order is: `effort:` first, then the effort-stable keys
    (`architecture`, `effort_branch`, `map`, `merge_flag`, `spec`,
    `testing_guide`, each group in key order), then `ticket:`, then the volatile
    keys (`base`, `branch`, `budget`, `context`, `deviation_reports`,
    `failing_tests`, `inconsistencies`, `review`, `ticket_doc`). Every composer's
    emitted task text is therefore re-ordered compared with the previous
    release, and now carries the two stable layers above it.
  - **Impact:** ticket 5's brief rendering (the gate record's `line` first, the
    details after) and ticket 9's diagnostic and split composers append their
    new keys to the volatile group; the stable set is a module-level constant,
    so a new key defaults to volatile, which is the safe side.

- **Planned:** the role in the phase-and-role layer is "the role".
  - **Actual:** twelve display labels, one per composer: `implementer`,
    `verifier`, `reporter`, `branch merger`, `ci fixer`, `documenter`,
    `architecture editor`, `advisor`, `refactorer`, `test runner`,
    `effort claim reviewer`, `classifier`. They are not the agent preset names
    (`loop-tdd-worker`, `loop-slice-verifier`, and the rest) that ticket 6's
    `taskWorkflow.models` keys and that the spend record's role column is
    specified to carry.
  - **Impact:** no shared consumer today; `dispatchStep` still passes `agent`
    untouched, so the two naming schemes cannot collide in code. A later ticket
    that wants the layered prompt's `role` to be the role name the spend record
    uses has to map or rename. Nothing in the architecture forces the two to be
    equal.

### Abstraction usage

- Used/was specified: **yes**. `oneLine` from `src/core/shape.ts` (its docstring
  gained "the layered prompt blocks" and the shape-docstring-truth test's module
  list and phrase table gained `src/loop/prompt-layers.ts`), `PhaseKind` from
  `src/core/phase-state.ts`, and the existing `envelopeSchema` and step
  composers. No second prompt builder, no second copy of the block text (a test
  asserts five phrases live in `src/loop/prompt-layers.ts` and nowhere else
  under `src/`), nothing in pi-subagents, and no agent preset touched: the
  presets keep the static role block.
- `src/loop/delegation.ts` is unchanged: `dispatchStep` still forwards
  `composed.task` verbatim, so the layered text travels as the task and no
  run-specific value sits above the task layer inside the wire request.
- Two notes on coverage. `PHASE_INSTRUCTIONS` has entries for two of the seven
  `PhaseKind` values, `implement-ticket` and `finalize-effort` (the two phases
  the loop dispatches sub-agents in today), and `phaseInstruction` answers `""`
  for the rest, in which case the phase-and-role block carries no instruction.
  The seam takes an explicit `instruction`, so ticket 13 and 14 can pass
  wayfinder text, but if the library is to own that text (its docstring says the
  block text lives here once), a `wayfinder` entry belongs in
  `PHASE_INSTRUCTIONS`. Also, the instruction is one string per phase rather
  than per role, which matches "the agent presets own the static role block":
  the method stays in `agents/*.md`, the phase task type lives here.

### Out-of-scope changes

- `src/loop/closeout.ts`: one added argument at the level-close reconcile call,
  `phase: "implement-ticket"`, plus a comment. The ticket doc does not name that
  file, but the reconcile composer defaults to `finalize-effort` while
  `reconcileLevel` runs inside the ticket chain, so without the override the
  layered prompt would have named the wrong phase. The other two
  `reconcileRequest` call sites (`effort-pass.ts`, `review-loop.ts`) keep the
  default. Prompt text only; no behaviour change.
- `src/core/shape.ts`: docstring only (required by the shape-docstring-truth
  test once `prompt-layers.ts` calls `oneLine`).
- Tests: new `tests/prompt-layers.test.ts`; `tests/loop-steps.test.ts`
  re-ordered per-composer task-layer expectations, added a `taskLayerOf` helper
  and asserted the effort block prefix; one added `phase:` assertion each in
  `tests/loop-closeout.test.ts` and `tests/loop-effort-pass.test.ts`;
  `tests/skills.test.ts` gained the new file and phrase.
- Nothing removed. No docs page, README, skill prose, agent preset, or CHANGELOG
  entry touched.
- The working tree carries the loop's unstaged `docs/tasks/state.yaml`
  (`task: prompt-layers`) and the pre-existing untracked `prototypes/` directory;
  this ticket committed neither. This report file is also left uncommitted.

### Ticket doc update needed?

yes. The ticket doc has no `## Implementation notes` section. Append one
recording: the module and its exports (`effortBlock`, `phaseRoleBlock`,
`taskBlock`, `composePrompt`, `subagentPrompt`, `phaseInstruction`,
`PHASE_INSTRUCTIONS`, and the block id forms); the stable-pointer set
(`architecture`, `effort_branch`, `map`, `merge_flag`, `spec`, `testing_guide`)
with everything else volatile; the twelve role labels; `StepRequestInput.phase`
and the single `reconcileLevel` override; and that `PHASE_INSTRUCTIONS` covers
only `implement-ticket` and `finalize-effort` so far.

### User attention needed?

no. Scope is unchanged and all five acceptance criteria hold on this checkout:
the three layers render in order for all twelve composers (three tests), the
task layer orders `effort:` then stable pointers then `ticket:` then volatile
(two tests, checked per composer), two tickets of one effort share every byte
above `ticket:` across every ticket-scoped composer (one test), no timestamp,
request or node id, step key, budget number, retry count, failing output,
deviation report or gate output appears in the first two layers (one test, run
against deliberately volatile pointer fixtures), and both the block ids and the
single-owner phrase check cover the shared-library criterion (three tests).

Two forward-looking items for whoever takes tickets 13 and 14, neither blocking:
the role labels are display phrases rather than agent preset names, and the
library has no wayfinder phase instruction yet.
