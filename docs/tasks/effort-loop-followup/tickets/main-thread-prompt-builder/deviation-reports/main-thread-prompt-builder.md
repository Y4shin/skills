---
type: deviation report
title: Deviation report for main-thread-prompt-builder
status: stable
---

## Deviation report: main-thread-prompt-builder

Reviewed at `ticket/main-thread-prompt-builder` against `effort/effort-loop-followup`
(5 commits, 4 files, +555 / -1; 2 source files, +224 / -1) against the
architecture document's per-ticket contract 13 ("Context-aware main-thread
prompt builder"), the "Prompt builder seam" entry of "Seams and their
contracts", the "Prompt layout" section of the inlined specification, the
module layout's "the main-thread prompt builder" entry in the new-module list,
and the ticket's five acceptance criteria. `npx vitest run
tests/main-thread-prompt.test.ts` is 15 tests passing, and `npx tsc --noEmit`
plus `npx tsc -p tsconfig.test.json --noEmit` are both clean.

### API surface changes

- **Planned (contract 13):** "Exports the builder with its per-session
  sent-block set and the effort injection into loaded instruction files. It
  reads the landed block library's `effortBlock`, `phaseRoleBlock`, `taskBlock`
  and `composePrompt`, and orders its own task pointers `effort:` first, then
  the effort-stable keys, then `ticket:`, then the volatile ones."
  - **Actual:** `src/loop/main-thread-prompt.ts`, with no barrel to update (the
    loop modules are imported by path). It exports
    `createMainThreadPromptBuilder()` returning a `MainThreadPromptBuilder`
    (`compose`, `sentBlocks`, `reset`), `injectEffort(text, values)` and
    `loadInstructionFile(path, values)`, plus the types `MainThreadPromptInput`,
    `MainThreadPointers`, `MainThreadPointerValue`, `InstructionValues` and
    `MainThreadPromptBuilder`. It imports `effortBlock`, `phaseRoleBlock`,
    `taskBlock`, `composePrompt`, `phaseInstruction`, `PromptBlock` and
    `TaskPointer` from `src/loop/prompt-layers.ts`, so the block text has one
    home. The architecture named no file path and no export names for this
    module.
  - **Impact:** ticket 14 composes every wayfinder injection through
    `createMainThreadPromptBuilder().compose(input)`, holding one builder per Pi
    session so the sent-block set is the session's; a fresh builder is a fresh
    session. `instructionFile` wins over `instruction` when both are given.

- **Planned (seam, prompt builder):** "the main-thread builder orders its own
  pointers through `taskBlock` (the ordered pointer list is built by
  `composeTask`, private to `src/loop/steps.ts`) and keeps a per-session set of
  the block ids it has already sent."
  - **Actual:** the module carries its own private `EFFORT_STABLE_POINTERS`
    (the same six keys as `src/loop/steps.ts`: `architecture`,
    `effort_branch`, `map`, `merge_flag`, `spec`, `testing_guide`) and its own
    private `renderPointer`, both a second copy of the set and helper that live
    privately in `steps.ts`. Ordering mirrors `composeTask` exactly: keys sorted
    within each group, `effort:` from the identity, the stable group, `ticket:`
    skipped when empty, then the volatile group. The `MainThreadPointers`
    interface declares the six stable keys as optional fields and keeps an
    index signature for the rest, so the stable list is written twice inside
    the new module alone.
  - **Impact:** the architecture sanctions this ("the main-thread builder
    orders its own pointers through `taskBlock`", because `composeTask` stays
    private), so the duplication is expected, and no other module needs to
    import it. The two copies of the stable set can still drift if a later
    ticket adds a stable key to `steps.ts` only. `renderPointer` matching
    `steps.ts` byte for byte is what makes a main-thread `context` list render
    as the same comma-joined line a dispatch sends.

- **Planned (architecture, prompt layout):** the builder "injects the concrete
  effort into the markdown instruction files it loads". The architecture names
  no placeholder vocabulary.
  - **Actual:** `injectEffort` substitutes three tokens: `<effort>` and
    `<effort-slug>` become the effort slug, `<task-slug>` becomes the task
    slug, and each token stays as written when its value is absent (so a
    missing `task` leaves `<task-slug>` visible). Replacement is literal
    (`replaceAll` with a function argument), so regex metacharacters in a slug
    are safe. The three tokens match what the wayfinder resources already
    carry (`skills/engineering/wayfinder/resources/*.md`: six `<effort>`, five
    `<task-slug>`, two `<effort-slug>`). The other placeholders in those files
    (`<task-path>`, `<question>`, `<title>`, `<prerequisite>`, `<decision>`)
    are prose placeholders for the model and are deliberately left alone.
  - **Impact:** the token set is now a contract between the resources and this
    builder that the architecture never recorded. Ticket 14 must pass the
    matching `instructionFile` and slug for each injection; ticket 16's docs
    sync, and any later edit to a resource, should keep to those three tokens.

- **Planned (contract 2):** "a block's `role` is one of twelve display labels
  (`implementer`, `verifier`, and the rest), not an agent preset name, and
  nothing keys on it."
  - **Actual:** `phaseRoleBlock` itself is label-agnostic, and the builder
    passes its `role` straight through. The tests use `grilling` and
    `reconcile`, which are wayfinder task-type names rather than any of the
    loop's dispatch labels, giving block ids `phase:wayfinder:grilling` and
    `phase:wayfinder:reconcile`.
  - **Impact:** the twelve-label list is the loop's dispatch vocabulary, not a
    constraint the library enforces. Ticket 14 should use the resource file
    stems (`grilling`, `manual`, `research`, `prototype`, `reconcile`) as the
    role label so the id stays stable per task type, which is what makes the
    "skip a block already sent" rule meaningful across two turns of the same
    task type.

- **Divergence not covered by the architecture:** the sent-block set is an
  ordered array exposed as `sentBlocks(): readonly string[]` with an added
  `reset()`, rather than an unexposed set. `reset()` is what the tests use to
  stand a fresh session up on the same instance; a fresh builder is the
  production path.
  - **Impact:** none on ticket 14, which only reads `compose`. `sentBlocks()`
    is diagnostic surface (a test asserts the send order). A caller that reused
    one builder across sessions by calling `reset()` would be inventing a
    second notion of session beside the builder's own lifetime.

- **A note on the instruction fallback:** when neither `instructionFile` nor
  `instruction` is given, the builder falls back to
  `phaseInstruction(input.phase)`, the library's own accessor. For a
  `wayfinder` phase that answers `""` and `phaseRoleBlock` renders no
  instruction line, which is the right shape for the wayfinder path. A caller
  that named one of the two loop phases on the main thread would pull that
  phase's dispatch instruction into the block; nothing does today.

### Abstraction usage

- Used/was specified: **yes**. Every word of the prompt comes from
  `src/loop/prompt-layers.ts` through `effortBlock`, `phaseRoleBlock`,
  `taskBlock` and `composePrompt`; the new module holds no block text of its
  own (a test greps the source for the library's phrases and finds none). All
  pointer values and identity strings pass through `oneLine` from
  `src/core/shape.ts`, matching the dispatch composers, and the shape module's
  docstring plus the `shape-docstring-truth` pin in `tests/skills.test.ts`
  gained the new consumer. The module reads the instruction file with
  `readFileSync` only (it is the one place in the loop that loads a resource
  file); it writes nothing, opens no process input and touches no settings
  seam. It adds no second prompt composition path beyond the three library
  blocks, and no second id format: the ids it stores are the library's own
  `effort:<slug>` and `phase:<phase>:<role>`, with the task block never
  recorded as sent so it is always re-emitted.
- The ticket is a leaf with no dependents in this effort except ticket 14, and
  nothing in the tree imports the module yet, so the wiring and the session
  lifetime of the builder are genuinely ticket 14's.
- `orderTaskPointers` skips an `effort` or `ticket` key handed in through the
  pointer bag, so the identity fields are the only source of those two lines
  and a caller cannot accidentally emit two `effort:` lines.

### Out-of-scope changes

- `src/core/shape.ts`: the docstring's list of `oneLine` consumers gains "the
  main-thread prompt builder's pointer lines". Forced by the new import; the
  `shape-docstring-truth` pin fails without it.
- `tests/skills.test.ts`: the same pin's importer list and consumer phrase
  list gain `src/loop/main-thread-prompt.ts` and its phrase. Forced by the
  same test.
- Tests: new `tests/main-thread-prompt.test.ts` (15 tests in 5 describes), one
  describe per acceptance criterion plus the shared-library check. One of them
  loads the real
  `skills/engineering/wayfinder/resources/grilling.md` from the repo, so a
  resource that drops its `<effort>` or `<task-slug>` token breaks this ticket's
  suite.
- No shipped skill, docs page, `README.md` or `CHANGELOG.md` changed: the
  module has no user-facing behaviour yet, and the wayfinder docs page is
  ticket 16's. Nothing removed.
- The working tree carries the loop's unstaged `docs/tasks/state.yaml`
  (`task: main-thread-prompt-builder`) and the pre-existing untracked
  `prototypes/` directory; this ticket committed neither. This report file is
  also left uncommitted.

### Ticket doc update needed?

yes. `## Implementation notes` should record: the module is
`src/loop/main-thread-prompt.ts` with `createMainThreadPromptBuilder`,
`injectEffort` and `loadInstructionFile`; `compose` takes `{ effort, phase,
role, instruction?, instructionFile?, ticket?, pointers? }` and
`instructionFile` wins over `instruction`; the task pointer groups are
`effort:` then the six effort-stable keys (`architecture`, `effort_branch`,
`map`, `merge_flag`, `spec`, `testing_guide`, sorted) then `ticket:` then the
volatile keys sorted, and an `effort`/`ticket` key in the pointer bag is
ignored; the injected tokens are `<effort>`, `<effort-slug>` and
`<task-slug>`, with an absent value left as written; the sent-block set records
only the two stable layer ids (`effort:<slug>`, `phase:<phase>:<role>`) and the
task block is never recorded; `sentBlocks()` and `reset()` exist for tests and
session handling; and the stable-key set and `renderPointer` are copies of the
private ones in `src/loop/steps.ts`, kept in step by hand.

### User attention needed?

no. Scope is unchanged and all five acceptance criteria hold on this checkout:
the first injection in a session renders the effort, phase-and-role and task
blocks in layer order and is byte-equal to the library composed by hand (two
tests); a later injection drops the blocks already sent while still sending the
task layer, a new role sends only its own phase-and-role block, and the sent
list after both is `effort:<slug>`, `phase:wayfinder:grilling`,
`phase:wayfinder:reconcile` (two tests); a fresh builder, and a reset one,
sends all three layers again (two tests); the concrete effort and task slugs
appear in a loaded resource file, a missing task leaves `<task-slug>` alone,
prose placeholders are untouched, and the real `grilling.md` loads through both
`loadInstructionFile` and `compose` (five tests); and the composed output is
identical to the three library calls with no block text copied into the module
source (three tests).

One forward note, not blocking. Ticket 14 should decide where the builder lives
for the session (a module-level instance or one closed over in the command
registration) and pass the resource file as `instructionFile` with the task
slug as `ticket`, using the resource stem as `role`. Ticket 16 should record
the three placeholder tokens and the fact that the main-thread builder is the
only consumer of the wayfinder resources.
